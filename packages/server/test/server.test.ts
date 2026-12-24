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

  constructor(headers: Record<string, string> = {}, options: { autoPong?: boolean } = {}) {
    this.ws = new WebSocket(url, { headers, ...options });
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
});
