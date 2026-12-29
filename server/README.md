# Kartz Rumble Private Rooms Relay

Zero-dependency Node.js WebSocket relay server for **Web** and **Standalone** private rooms.

## Run Locally
```bash
node server/relay_server.js
```
Listens on `ws://0.0.0.0:9080` (override with `PORT=8080`).

## WebGL / Production Hosting
Browsers require `wss://` when your WebGL build is served over `https://`.
Deploy `server/relay_server.js` to any Node host (Render, Railway, Fly.io, VPS behind Caddy/Nginx TLS) and paste the `wss://your-app.example.com` URL into the **Relay Server URL** box in **Private Room**.

## Standalone Direct LAN
On Standalone builds, you can also click **Host LAN (Port 9080)** without running the relay server, and friends can join via `ws://<host-ip>:9080`.
