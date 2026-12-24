/// <reference types="node" />
// The real server, over real WebSockets, on a spare port.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import type { RoomState, ServerMessage } from "@weirdy/protocol";
import { type RunningServer, startServer } from "../src/server";

let server: RunningServer;
let url: string;

beforeAll(async () => {
  server = await startServer({
    port: 0,
    host: "127.0.0.1",
    dev: false,
    settings: { moveDelay: 5, trickDelay: 5, turnLimit: 50, nextHandDelay: 20 },
    heartbeat: 200,
    limits: null, // These tests all connect from this computer; the limits have their own tests.
  });
  url = `ws://127.0.0.1:${server.port}/ws`;
}, 30_000);

afterAll(async () => {
  await server.close();
});

/** A device connected to the server, keeping what it's sent. */
class Device {
  readonly ws: WebSocket;
  readonly messages: ServerMessage[] = [];
  private waiters: (() => void)[] = [];
  readonly opened: Promise<void>;
  closed = false;

  constructor(headers: Record<string, string> = {}, options: { autoPong?: boolean } = {}, address = url) {
    this.ws = new WebSocket(address, { headers, ...options });
    this.opened = new Promise((done, fail) => {
      this.ws.on("open", () => done());
      this.ws.on("error", fail);
    });
    this.ws.on("message", (data) => {
      this.messages.push(JSON.parse(data.toString()) as ServerMessage);
      for (const wake of this.waiters.splice(0)) wake();
    });
    this.ws.on("close", () => {
      this.closed = true;
      for (const wake of this.waiters.splice(0)) wake();
    });
  }

  send(message: unknown) {
    this.ws.send(typeof message === "string" ? message : JSON.stringify(message));
  }

  /** Waits until a message passes the test, and returns it. */
  async waitFor(test: (m: ServerMessage) => boolean, timeout = 5000): Promise<ServerMessage> {
    const deadline = Date.now() + timeout;
    for (;;) {
      const found = this.messages.find(test);
      if (found) return found;
      if (this.closed || Date.now() > deadline) throw new Error(`Not received; last got ${JSON.stringify(this.messages.at(-1)).slice(0, 300)}`);
      await new Promise<void>((wake) => {
        this.waiters.push(wake);
        setTimeout(wake, 50);
      });
    }
  }

  async room(test: (room: RoomState) => boolean = () => true, timeout = 5000): Promise<RoomState> {
    const m = await this.waitFor((m) => m.t === "room" && test(m.room), timeout);
    return (m as { room: RoomState }).room;
  }

  close() {
    this.ws.close();
  }
}

describe("the game server", () => {
  it("plays a whole game between two people and a computer player over WebSockets", async () => {
    const host = new Device();
    await host.opened;
    host.send({ t: "create", name: "Lee" });
    const joined = await host.waitFor((m) => m.t === "joined");
    const code = (joined as { code: string }).code;

    const guest = new Device();
    await guest.opened;
    guest.send({ t: "join", code: code.toLowerCase(), name: "Sam" });
    await host.room((r) => r.seats.length === 2);
    host.send({ t: "addComputer" });
    host.send({ t: "start" });
    await guest.room((r) => r.game !== null);

    // Neither person moves: their turns run out and computer players move for them.
    const end = await host.room((r) => r.game?.view.phase === "gameOver", 50_000);
    expect(end.game!.view.winner).not.toBeNull();
    host.close();
    guest.close();
  }, 60_000);

  it("gives a seat back after the connection drops", async () => {
    const host = new Device();
    await host.opened;
    host.send({ t: "create", name: "Lee" });
    const joined = (await host.waitFor((m) => m.t === "joined")) as { code: string; key: string };
    host.close();

    const again = new Device();
    await again.opened;
    again.send({ t: "rejoin", code: joined.code, key: joined.key });
    expect(await again.waitFor((m) => m.t === "joined")).toMatchObject({ seat: 0 });
    again.close();
  });

  it("answers a wrong code with an error, and messages it doesn't understand", async () => {
    const device = new Device();
    await device.opened;
    device.send({ t: "join", code: "ZZZZ", name: "Sam" });
    expect(await device.waitFor((m) => m.t === "error")).toEqual({
      t: "error",
      message: "There's no game with that code.",
      fatal: true,
      gone: true,
    });
    device.send("not json");
    device.send({ t: "move", action: { type: "cheat" } });
    await device.waitFor((m) => m.t === "error" && m.message === "That message wasn't understood.");
    device.close();
  });

  it("closes the connection of a device that sends too many messages", async () => {
    const device = new Device();
    await device.opened;
    for (let i = 0; i < 40; i++) device.send({ t: "pause" });
    await device.waitFor((m) => m.t === "error" && m.message === "Too many messages.");
    await expect.poll(() => device.closed).toBe(true);
  });

  it("refuses connections from other websites' pages", async () => {
    const device = new Device({ Origin: "https://example.com" });
    await expect(device.opened).rejects.toThrow();
  });

  it("drops a device that stops answering, and marks its person away", async () => {
    const host = new Device();
    await host.opened;
    host.send({ t: "create", name: "Lee" });
    await host.waitFor((m) => m.t === "joined");
    // A device that doesn't answer the server's checks, as a phone that lost its signal wouldn't.
    const quiet = new Device({}, { autoPong: false });
    await quiet.opened;
    const code = ((await host.room()) as RoomState).code;
    quiet.send({ t: "join", code, name: "Sam" });
    await host.room((r) => r.seats.length === 2);
    await host.room((r) => r.seats[1]?.connected === false);
    host.close();
  }, 10_000);

  it("serves the web app, and nothing outside it", async () => {
    const base = `http://127.0.0.1:${server.port}`;
    const page = await fetch(`${base}/?room=WX7K`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('<div id="root">');
    const sneaky = await fetch(`${base}/..%2f..%2fpackage.json`);
    expect(await sneaky.text()).not.toContain('"workspaces"');
  });

  it("serves what phones need to install the game", async () => {
    const base = `http://127.0.0.1:${server.port}`;
    const manifest = await fetch(`${base}/manifest.webmanifest`);
    expect(manifest.headers.get("content-type")).toBe("application/manifest+json");
    const app = (await manifest.json()) as { name: string; display: string; icons: { src: string }[] };
    expect(app).toMatchObject({ name: "Weirdy", display: "standalone" });
    for (const path of [...app.icons.map((i) => i.src), "/apple-touch-icon.png", "/icon.svg", "/offline.html"]) {
      const file = await fetch(`${base}${path}`);
      expect(file.status, path).toBe(200);
    }
    expect((await fetch(`${base}/icon-192.png`)).headers.get("content-type")).toBe("image/png");
    const worker = await fetch(`${base}/sw.js`);
    expect(worker.headers.get("content-type")).toContain("text/javascript");
    // Never kept stale, so a new version of the game is picked up at once.
    expect(worker.headers.get("cache-control")).toBe("no-cache");
    expect(await (await fetch(`${base}/`)).text()).toContain('rel="manifest"');
  });

  it("answers the host's health check", async () => {
    const health = await fetch(`http://127.0.0.1:${server.port}/health`);
    expect(health.status).toBe(200);
    expect(await health.text()).toBe("ok");
  });

  it("takes pings quietly, before and after joining a game", async () => {
    const device = new Device();
    await device.opened;
    device.send({ t: "ping" });
    device.send({ t: "create", name: "Lee" });
    await device.waitFor((m) => m.t === "joined");
    device.send({ t: "ping" });
    device.send({ t: "addComputer" });
    await device.room((r) => r.seats.length === 2);
    expect(device.messages.filter((m) => m.t === "error")).toEqual([]);
    device.close();
  });
});

describe("the game server's limits per address", () => {
  let limited: RunningServer;
  let limitedUrl: string;
  beforeAll(async () => {
    limited = await startServer({
      port: 0,
      host: "127.0.0.1",
      dev: false,
      settings: { moveDelay: 5, trickDelay: 5, turnLimit: 50, nextHandDelay: 20 },
      limits: { rooms: 1, roomsPerMinute: 10, connections: 2, wrongCodesPerMinute: 3 },
      trustProxy: true, // So each test device can say which address it's from.
    });
    limitedUrl = `ws://127.0.0.1:${limited.port}/ws`;
  }, 30_000);
  afterAll(async () => {
    await limited.close();
  });

  /** A device that says it's from `address`, as a hosting service would. */
  function from(address: string): Device {
    return new Device({ "x-forwarded-for": address }, {}, limitedUrl);
  }

  it("refuses more connections at once from one address", async () => {
    const a = from("203.0.113.1");
    const b = from("203.0.113.1");
    await Promise.all([a.opened, b.opened]);
    const c = from("203.0.113.1");
    expect(await c.waitFor((m) => m.t === "error")).toMatchObject({ message: "Too many connections from your network.", fatal: true });
    // Another address is fine, and a closed connection makes room for a new one.
    const other = from("203.0.113.2");
    await other.opened;
    a.close();
    await new Promise((done) => setTimeout(done, 100));
    const d = from("203.0.113.1");
    await d.opened;
    d.send({ t: "create", name: "Lee" });
    await d.waitFor((m) => m.t === "joined");
    for (const device of [b, other, d]) device.close();
  });

  it("refuses more rooms at once from one address, until one is abandoned", async () => {
    const a = from("203.0.113.3");
    await a.opened;
    a.send({ t: "create", name: "Lee" });
    await a.waitFor((m) => m.t === "joined");
    const b = from("203.0.113.3");
    await b.opened;
    b.send({ t: "create", name: "Sam" });
    expect(await b.waitFor((m) => m.t === "error")).toMatchObject({ message: expect.stringMatching(/Too many games are open/) });
    b.close(); // As the app does after an error that sends it back to the start.
    a.send({ t: "leave" });
    await new Promise((done) => setTimeout(done, 100));
    const c = from("203.0.113.3");
    await c.opened;
    c.send({ t: "create", name: "Kai" });
    await c.waitFor((m) => m.t === "joined");
    for (const device of [a, b, c]) device.close();
  });

  it("refuses more wrong codes from one address, so no one can find games by guessing", async () => {
    const host = from("203.0.113.5");
    await host.opened;
    host.send({ t: "create", name: "Lee" });
    const joined = await host.waitFor((m) => m.t === "joined");
    const code = (joined as { code: string }).code;
    const guesser = from("203.0.113.6");
    await guesser.opened;
    const wrong = code === "ZZZZ" ? "YYYY" : "ZZZZ";
    for (let i = 0; i < 3; i++) guesser.send({ t: "join", code: wrong, name: "Sam" });
    await new Promise((done) => setTimeout(done, 100));
    // Even the right code is refused now, for a minute.
    guesser.send({ t: "join", code, name: "Sam" });
    await guesser.waitFor((m) => m.t === "error" && /Too many codes/.test(m.message));
    expect(guesser.messages.some((m) => m.t === "joined")).toBe(false);
    for (const device of [host, guesser]) device.close();
  });
});
