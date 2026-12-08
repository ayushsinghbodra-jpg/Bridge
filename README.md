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

**Stop both Bridge dev servers before installing dependencies. Run `npm ci` once, then leave dependencies alone while the servers run.** It removes and recreates `node_modules`; running it in a second terminal can break an active dev server.

From the repository root, install dependencies once:

```bash
npm ci
```

Start the backend in one terminal. Its startup hook generates/verifies Prisma Client and builds the shared packages; PostgreSQL must be available:

```bash
npm run dev --workspace=@bridge/server
```

After the backend reports `Bridge API running`, start the frontend in another terminal (without running `npm ci` again):

```bash
npm run dev --workspace=@bridge/web
```

After the frontend reports it is ready, open http://localhost:3101/register to create an account, or http://localhost:3101/login to sign in. `FRONTEND_URL` in the server environment must be `http://localhost:3101`.

The Docker frontend mapping is also `3101:3000`; its internal port stays 3000.

If login reports that it cannot connect, check the backend terminal first. If it reports missing Prisma models, run `npx prisma generate --schema apps/server/prisma/schema.prisma` from the repository root and confirm generation succeeds before restarting. `npm run test:workspace` checks that Next and Socket.IO dependencies resolve from the configured workspace.
