import http from 'node:http';
import crypto from 'node:crypto';

const WS_MAGIC_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function encodeServerFrame(opcode, payloadBuf) {
  const payload = Buffer.isBuffer(payloadBuf) ? payloadBuf : Buffer.from(payloadBuf, 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function sendWsText(socket, text) {
  if (socket.destroyed || !socket.writable) return;
  socket.write(encodeServerFrame(0x1, Buffer.from(text, 'utf8')));
}

function tryConsumeFrame(buffer) {
  if (buffer.length < 2) return null;
  const byte0 = buffer[0];
  const byte1 = buffer[1];
  const opcode = byte0 & 0x0f;
  const masked = (byte1 & 0x80) !== 0;
  let payloadLen = byte1 & 0x7f;
  let offset = 2;

  if (payloadLen === 126) {
    if (buffer.length < 4) return null;
    payloadLen = buffer.readUInt16BE(2);
    offset = 4;
  } else if (payloadLen === 127) {
    if (buffer.length < 10) return null;
    const bigLen = buffer.readBigUInt64BE(2);
    if (bigLen > BigInt(16 * 1024 * 1024)) {
      throw new Error(`WS frame exceeds 16 MiB mock limit (${bigLen})`);
    }
    payloadLen = Number(bigLen);
    offset = 10;
  }

  const maskLen = masked ? 4 : 0;
  const totalLen = offset + maskLen + payloadLen;
  if (buffer.length < totalLen) return null;

  let payload;
  if (masked) {
    const maskKey = buffer.subarray(offset, offset + 4);
    payload = Buffer.allocUnsafe(payloadLen);
    const dataStart = offset + 4;
    for (let i = 0; i < payloadLen; i++) {
      payload[i] = buffer[dataStart + i] ^ maskKey[i & 3];
    }
  } else {
    payload = Buffer.from(buffer.subarray(offset, offset + payloadLen));
  }

  return {
    opcode,
    payload,
    remaining: buffer.subarray(totalLen),
  };
}

/**
 * Starts a zero-dependency local RFC 6455 mock WebSocket Co-op relay on 127.0.0.1:0.
 * Handles `/api/room?room=<CODE>` upgrades, PING/PONG heartbeats, room-scoped JSON fan-out
 * (`HELLO`, `WELCOME_STATE`, `PAINT_EVENT`, `UNFILL_EVENT`, `LEAVE`), and relay seed caching.
 */
export async function startMockCoopWsRelay() {
  const rooms = new Map();
  const roomSeeds = new Map();
  const allSockets = new Set();
  const stats = {
    upgrades: 0,
    messageTypes: [],
    messagesByRoom: {},
  };

  const recordRoomMessage = (roomCode, msgType) => {
    stats.messageTypes.push(msgType);
    if (!stats.messagesByRoom[roomCode]) {
      stats.messagesByRoom[roomCode] = [];
    }
    stats.messagesByRoom[roomCode].push(msgType);
  };

  const server = http.createServer((_req, res) => {
    res.writeHead(426, { 'Content-Type': 'text/plain' });
    res.end('Upgrade Required');
  });

  server.on('upgrade', (req, socket, head) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const wsKey = req.headers['sec-websocket-key'];
    const roomCode = (reqUrl.searchParams.get('room') || '').trim().toUpperCase();
    if (reqUrl.pathname !== '/api/room' || !wsKey || !roomCode) {
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const acceptKey = crypto
      .createHash('sha1')
      .update(`${wsKey}${WS_MAGIC_GUID}`)
      .digest('base64');

    socket.write(
      [
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${acceptKey}`,
        '',
        '',
      ].join('\r\n')
    );

    stats.upgrades += 1;
    allSockets.add(socket);
    if (!rooms.has(roomCode)) {
      rooms.set(roomCode, new Set());
    }
    const roomSockets = rooms.get(roomCode);
    roomSockets.add(socket);

    let acc = head && head.length > 0 ? Buffer.from(head) : Buffer.alloc(0);

    const handleTextMessage = (rawText) => {
      if (rawText === 'PING') {
        sendWsText(socket, 'PONG');
        return;
      }

      let parsed;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        return;
      }
      if (!parsed || typeof parsed !== 'object' || typeof parsed.type !== 'string') return;

      const msgType = parsed.type;
      recordRoomMessage(roomCode, msgType);

      if (typeof parsed.seedToken === 'string' && parsed.seedToken.trim().length > 0) {
        roomSeeds.set(roomCode, parsed.seedToken.trim());
      }

      if (msgType === 'HELLO') {
        const storedSeed = roomSeeds.get(roomCode);
        const incomingSeed = typeof parsed.seedToken === 'string' ? parsed.seedToken.trim() : '';
        if (storedSeed && storedSeed !== incomingSeed) {
          const relayWelcome = JSON.stringify({
            type: 'WELCOME_STATE',
            roomCode,
            sender: {
              playerId: '__capy_room_relay__',
              displayName: 'Room Relay',
              avatarColorHex: '#38bdf8',
              isHost: true,
              lastSeenAt: Date.now(),
            },
            seedToken: storedSeed,
            sentAt: Date.now(),
          });
          sendWsText(socket, relayWelcome);
        }
      }

      for (const peer of roomSockets) {
        if (peer !== socket && !peer.destroyed && peer.writable) {
          sendWsText(peer, rawText);
        }
      }
    };

    const drainBuffer = () => {
      while (acc.length > 0) {
        let frame;
        try {
          frame = tryConsumeFrame(acc);
        } catch {
          socket.destroy();
          return;
        }
        if (!frame) break;
        acc = frame.remaining;

        if (frame.opcode === 0x1) {
          handleTextMessage(frame.payload.toString('utf8'));
        } else if (frame.opcode === 0x8) {
          if (!socket.destroyed && socket.writable) {
            socket.write(encodeServerFrame(0x8, Buffer.alloc(0)));
          }
          socket.end();
          return;
        } else if (frame.opcode === 0x9) {
          if (!socket.destroyed && socket.writable) {
            socket.write(encodeServerFrame(0x0a, frame.payload));
          }
        }
      }
    };

    if (acc.length > 0) {
      drainBuffer();
    }

    socket.on('data', (chunk) => {
      acc = acc.length > 0 ? Buffer.concat([acc, chunk]) : Buffer.from(chunk);
      drainBuffer();
    });

    const cleanupSocket = () => {
      allSockets.delete(socket);
      const set = rooms.get(roomCode);
      if (set) {
        set.delete(socket);
        if (set.size === 0) {
          rooms.delete(roomCode);
        }
      }
    };

    socket.on('close', cleanupSocket);
    socket.on('error', cleanupSocket);
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });

  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const url = `ws://127.0.0.1:${port}/api/room`;

  return {
    url,
    port,
    getStats: () => ({
      upgrades: stats.upgrades,
      messageTypes: [...stats.messageTypes],
      messagesByRoom: Object.fromEntries(
        Object.entries(stats.messagesByRoom).map(([k, v]) => [k, [...v]])
      ),
    }),
    close: async () => {
      for (const sock of [...allSockets]) {
        try {
          sock.destroy();
        } catch {
          // ignore close errors
        }
      }
      allSockets.clear();
      rooms.clear();
      await new Promise((resolve) => server.close(() => resolve()));
    },
  };
}
