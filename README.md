# Bridge


Real-Time Chat Application (WhatsApp/Discord style)

Tech:

Node.js
Express
MongoDB
Socket.IO
Redis
Docker

Features:

Real-time messaging
Online/offline status
Read receipts
Typing indicators
Group chats
File sharing
Notifications

I'll learn:

WebSockets
Event-driven systems
Redis pub/sub
Horizontal scaling
Real-time architectures

## Run locally

Bridge uses frontend port **3101** to avoid the Grafana instance on port 3001.
The API remains on port 3000. Dependencies and PostgreSQL must be available first.

From the repository root, install dependencies:

```bash
npm ci
```

Start the backend in one terminal:

```bash
npm run dev --workspace=@bridge/server
```

Start the frontend in another terminal:

```bash
npm run dev --workspace=@bridge/web
```

After the frontend reports it is ready, open http://localhost:3101/register to create an account, or http://localhost:3101/login to sign in. `FRONTEND_URL` in the server environment must be `http://localhost:3101`.

The Docker frontend mapping is also `3101:3000`; its internal port stays 3000.
