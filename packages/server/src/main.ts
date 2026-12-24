/// <reference types="node" />
// Starts the game server.
//
//   --dev    serve the web app from its source, with live reloading
//   --wifi   let phones and computers on the same Wi-Fi connect (otherwise this computer only)
//   --port N the port (default 3000)
//   --no-limits  no limits per device address (for the browser tests, which all come from this computer)
//
// Behind a hosting service, set WEIRDY_TRUST_PROXY=1 so each device's address is read from the
// X-Forwarded-For header the service adds (see clientAddress in limits.ts).
//
// Setting WEIRDY_FAST=1 makes the games quick, for testing: short delays and a 3-second turn limit.

import { networkInterfaces } from "node:os";
import { DEFAULT_LIMITS } from "./limits";
import { type RoomSettings } from "./rooms";
import { startServer } from "./server";

const args = process.argv.slice(2);
const dev = args.includes("--dev");
const wifi = args.includes("--wifi");
const portArg = args.indexOf("--port");
const port = portArg >= 0 ? Number(args[portArg + 1]) : 3000;
const limits = args.includes("--no-limits") ? null : DEFAULT_LIMITS;
const trustProxy = process.env.WEIRDY_TRUST_PROXY === "1";

/** The timing of online games (see "Online play" in DESIGN.md). */
const settings: RoomSettings =
  process.env.WEIRDY_FAST === "1"
    ? { moveDelay: 30, trickDelay: 30, turnLimit: 3000, nextHandDelay: 3000 }
    : { moveDelay: 2000, trickDelay: 2000, turnLimit: 60_000, nextHandDelay: 30_000 };

const server = await startServer({ port, host: wifi ? "0.0.0.0" : "127.0.0.1", dev, settings, limits, trustProxy });

console.log(`Weirdy is running${dev ? " (development)" : ""}.`);
console.log(`  On this computer:  http://localhost:${server.port}/`);
if (wifi) {
  for (const addresses of Object.values(networkInterfaces())) {
    for (const a of addresses ?? []) {
      if (a.family === "IPv4" && !a.internal) console.log(`  On your Wi-Fi:     http://${a.address}:${server.port}/`);
    }
  }
} else {
  console.log("  (Add --wifi to let phones on your Wi-Fi join.)");
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    void server.close().then(() => process.exit(0));
  });
}
