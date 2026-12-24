/// <reference types="node" />
// The game server: serves the web app and runs games over WebSockets at /ws.

import { createReadStream, existsSync, statSync } from "node:fs";
import { type IncomingMessage, type Server, type ServerResponse, createServer } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { type WebSocket, WebSocketServer } from "ws";
import { MAX_MESSAGE_BYTES, type ServerMessage, parseClientMessage } from "@weirdy/protocol";
import { type Connection, type Room, type RoomSettings, Rooms } from "./rooms";

export const WEB_DIR = fileURLToPath(new URL("../../web", import.meta.url));

export interface ServerOptions {
  port: number;
  /** "127.0.0.1" for this computer only, "0.0.0.0" for the Wi-Fi too. */
  host: string;
  /** Serve the web app from its source with live reloading, rather than the built files. */
  dev: boolean;
  settings: RoomSettings;
  /** How often to check that each device is still there, in milliseconds. */
  heartbeat?: number;
}

/** A device may send this many messages a second, with short bursts of up to twice that. */
const MESSAGES_PER_SECOND = 10;

export interface RunningServer {
  port: number;
  rooms: Rooms;
  close(): Promise<void>;
}

export async function startServer(options: ServerOptions): Promise<RunningServer> {
  const rooms = new Rooms(options.settings);
  const server = createServer();
  const handlePage = options.dev ? await devPages(server) : builtPages();
  server.on("request", handlePage);

  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
  server.on("upgrade", (request, socket, head) => {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    if (path !== "/ws") {
      // In development, the page's live reloading has its own WebSocket, handled elsewhere.
      if (!options.dev) socket.destroy();
      return;
    }
    // Only pages served by this server may connect, not other websites open in the same browser.
    const origin = request.headers.origin;
    if (origin && new URL(origin).host !== request.headers.host) {
      socket.destroy();
      return;
    }
    sockets.handleUpgrade(request, socket, head, (ws) => {
      sockets.emit("connection", ws, request);
      connect(ws, rooms);
    });
  });

  // Checks each device every 15 seconds: one that hasn't answered the last check is gone.
  const alive = new WeakMap<WebSocket, boolean>();
  sockets.on("connection", (ws) => {
    alive.set(ws, true);
    ws.on("pong", () => alive.set(ws, true));
  });
  const heartbeat = setInterval(() => {
    for (const ws of sockets.clients) {
      if (!alive.get(ws)) {
        ws.terminate();
        continue;
      }
      alive.set(ws, false);
      ws.ping();
    }
  }, options.heartbeat ?? 15_000);
  const sweep = setInterval(() => rooms.sweep(), 60_000);

  await new Promise<void>((done) => server.listen(options.port, options.host, done));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : options.port;

  return {
    port,
    rooms,
    async close() {
      clearInterval(heartbeat);
      clearInterval(sweep);
      for (const ws of sockets.clients) ws.terminate();
      rooms.closeAll();
      await new Promise<void>((done) => server.close(() => done()));
    },
  };
}

/** One device: its messages go to its room, after checks. */
function connect(ws: WebSocket, rooms: Rooms): void {
  let room: Room | null = null;
  const connection: Connection = {
    send(message: ServerMessage) {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message));
    },
  };

  // A token bucket: each message uses a token; tokens come back at a steady rate.
  let tokens = MESSAGES_PER_SECOND * 2;
  let lastRefill = Date.now();

  ws.on("message", (data, isBinary) => {
    const now = Date.now();
    tokens = Math.min(MESSAGES_PER_SECOND * 2, tokens + ((now - lastRefill) / 1000) * MESSAGES_PER_SECOND);
    lastRefill = now;
    if (tokens < 1) {
      connection.send({ t: "error", message: "Too many messages.", fatal: true });
      ws.close(1008, "Too many messages");
      return;
    }
    tokens--;

    const message = isBinary ? null : parseClientMessage(data.toString());
    if (!message) {
      connection.send({ t: "error", message: "That message wasn't understood." });
      return;
    }

    if (room) {
      room.handle(connection, message);
      if (message.t === "leave") room = null;
      return;
    }
    switch (message.t) {
      case "create": {
        const created = rooms.create(message.name, connection);
        if (typeof created === "string") connection.send({ t: "error", message: created, fatal: true });
        else room = created;
        return;
      }
      case "join":
      case "rejoin": {
        const found = rooms.get(message.code);
        const error = !found
          ? "There's no game with that code."
          : message.t === "join"
            ? found.join(message.name, connection)
            : found.rejoin(message.key, connection);
        if (error) connection.send({ t: "error", message: error, fatal: true });
        else room = found!;
        return;
      }
      default:
        connection.send({ t: "error", message: "Join a game first." });
    }
  });

  ws.on("close", () => room?.disconnect(connection));
}

/** Serves the web app with live reloading, straight from its source (for development). */
async function devPages(server: Server) {
  const { createServer: createVite } = await import("vite");
  const vite = await createVite({
    root: WEB_DIR,
    configFile: join(WEB_DIR, "vite.config.ts"),
    server: { middlewareMode: true, ws: { server } },
    appType: "spa",
  });
  return (request: IncomingMessage, response: ServerResponse) => vite.middlewares(request, response);
}

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
};

/** Serves the built web app (`npm run build`). */
function builtPages() {
  const root = resolve(WEB_DIR, "dist");
  if (!existsSync(join(root, "index.html"))) {
    throw new Error("The web app hasn't been built. Run `npm run build` first.");
  }
  return (request: IncomingMessage, response: ServerResponse) => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405).end();
      return;
    }
    let path: string;
    try {
      path = decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname);
    } catch {
      response.writeHead(400).end();
      return;
    }
    // Never serve anything outside the built app.
    let file = normalize(join(root, path));
    if (file !== root && !file.startsWith(root + sep)) {
      response.writeHead(404).end();
      return;
    }
    // Any address that isn't a file is the app itself (for example /?room=WX7K).
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(root, "index.html");
    const isAsset = file.includes(`${sep}assets${sep}`);
    response.writeHead(200, {
      "Content-Type": TYPES[extname(file)] ?? "application/octet-stream",
      "Cache-Control": isAsset ? "public, max-age=31536000, immutable" : "no-cache",
      "X-Content-Type-Options": "nosniff",
    });
    if (request.method === "HEAD") response.end();
    else createReadStream(file).pipe(response);
  };
}
