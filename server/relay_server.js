// Zero-dependency WebSocket Room Relay Server for Kartz Rumble (Standalone + Web)
// Run: node server/relay_server.js
const http = require("http");
const crypto = require("crypto");

const PORT = Number(process.env.PORT || 9080);
const rooms = new Map(); // code -> { hostId, clients: Map<id, { socket, name, isHost }> }

function makeCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  do {
    code = Array.from({ length: 5 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
  } while (rooms.has(code));
  return code;
}

function sendFrame(socket, text) {
  if (!socket || socket.destroyed) return;
  const payload = Buffer.from(text, "utf8");
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x81, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  socket.write(Buffer.concat([header, payload]));
}

function broadcastRoomState(code) {
  const room = rooms.get(code);
  if (!room) return;
  const players = {};
  for (const [id, c] of room.clients.entries()) {
    players[id] = { name: c.name, is_host: id === room.hostId, equipped: c.equipped || {} };
  }
  const msg = JSON.stringify({ type: "room_state", code, players });
  for (const c of room.clients.values()) sendFrame(c.socket, msg);
}

function removeClient(client) {
  if (!client.roomCode) return;
  const room = rooms.get(client.roomCode);
  if (!room) return;
  room.clients.delete(client.id);
  if (room.clients.size === 0) {
    rooms.delete(client.roomCode);
    return;
  }
  if (room.hostId === client.id) {
    room.hostId = room.clients.keys().next().value;
  }
  broadcastRoomState(client.roomCode);
}

const server = http.createServer((_req, res) => {
  res.writeHead(200, { "Content-Type": "text/plain" });
  res.end("Kartz Rumble WebSocket Relay OK\n");
});

server.on("upgrade", (req, socket) => {
  const key = req.headers["sec-websocket-key"];
  if (!key) return socket.destroy();
  const accept = crypto
    .createHash("sha1")
    .update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")
    .digest("base64");

  socket.write(
    "HTTP/1.1 101 Switching Protocols\r\n" +
      "Upgrade: websocket\r\n" +
      "Connection: Upgrade\r\n" +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
  );

  const client = { id: null, name: "Player", roomCode: null, socket };
  let buffer = Buffer.alloc(0);

  socket.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 2) {
      const b0 = buffer[0];
      const b1 = buffer[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (buffer.length < 4) return;
        len = buffer.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (buffer.length < 10) return;
        len = Number(buffer.readBigUInt64BE(2));
        offset = 10;
      }
      const maskOffset = offset;
      if (masked) offset += 4;
      if (buffer.length < offset + len) return;

      const payload = Buffer.from(buffer.subarray(offset, offset + len));
      if (masked) {
        const mask = buffer.subarray(maskOffset, maskOffset + 4);
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
      }
      buffer = buffer.subarray(offset + len);

      if (opcode === 0x8) {
        socket.end();
        return;
      }
      if (opcode === 0x9) {
        // Ping -> Pong
        socket.write(Buffer.from([0x8a, 0x00]));
        continue;
      }
      if (opcode !== 0x1) continue;

      let data;
      try {
        data = JSON.parse(payload.toString("utf8"));
      } catch {
        continue;
      }
      handlePacket(client, data);
    }
  });

  socket.on("close", () => removeClient(client));
  socket.on("error", () => removeClient(client));
});

function handlePacket(client, data) {
  const t = data.type;
  if (t === "create_room") {
    removeClient(client);
    const code = makeCode();
    client.id = String(data.id || crypto.randomBytes(4).toString("hex"));
    client.name = String(data.name || "Player");
    client.equipped = data.equipped || {};
    client.roomCode = code;
    rooms.set(code, { hostId: client.id, clients: new Map([[client.id, client]]) });
    sendFrame(client.socket, JSON.stringify({ type: "welcome", id: client.id, code }));
    broadcastRoomState(code);
  } else if (t === "join_room") {
    removeClient(client);
    const code = String(data.code || "").toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      sendFrame(client.socket, JSON.stringify({ type: "error", message: `Room "${code}" not found.` }));
      return;
    }
    client.id = String(data.id || crypto.randomBytes(4).toString("hex"));
    client.name = String(data.name || "Player");
    client.equipped = data.equipped || {};
    client.roomCode = code;
    room.clients.set(client.id, client);
    sendFrame(client.socket, JSON.stringify({ type: "welcome", id: client.id, code }));
    broadcastRoomState(code);
  } else if (client.roomCode) {
    const room = rooms.get(client.roomCode);
    if (!room) return;
    const raw = JSON.stringify(data);
    for (const [id, c] of room.clients.entries()) {
      if (id !== client.id) sendFrame(c.socket, raw);
    }
  }
}

server.listen(PORT, () => {
  console.log(`Kartz Rumble relay listening on ws://0.0.0.0:${PORT}`);
});
