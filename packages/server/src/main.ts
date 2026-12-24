/// <reference types="node" />
// Starts the game server.
//
//   --dev    serve the web app from its source, with live reloading
//   --wifi   let phones and computers on the same Wi-Fi connect (otherwise this computer only)
//   --public accept connections from anywhere, on a hosting service (like --wifi, without listing
//            Wi-Fi addresses)
//   --port N the port (default: the PORT environment variable a hosting service sets, or 3000)
//   --no-limits  no limits per device address (for the browser tests, which all come from this computer)
//
// Behind a hosting service, set WEIRDY_TRUST_PROXY=1 so each device's address is read from the
// X-Forwarded-For header the service adds (see clientAddress in limits.ts). WEIRDY_LOG_ADDRESSES=1
// logs the address headers of each connection, to check how a new host passes them on.
//
// Setting WEIRDY_FAST=1 makes the games quick, for testing: short delays and a 3-second turn limit.

import { networkInterfaces } from "node:os";
import { DEFAULT_LIMITS } from "./limits";
import { type RoomSettings } from "./rooms";
import { startServer } from "./server";

const args = process.argv.slice(2);
const dev = args.includes("--dev");
const wifi = args.includes("--wifi");
const publicServer = args.includes("--public");
const portArg = args.indexOf("--port");
const port = portArg >= 0 ? Number(args[portArg + 1]) : Number(process.env.PORT ?? 3000);
const logAddresses = process.env.WEIRDY_LOG_ADDRESSES === "1";
const limits = args.includes("--no-limits") ? null : DEFAULT_LIMITS;
const trustProxy = process.env.WEIRDY_TRUST_PROXY === "1";

/** The timing of online games (see "Online play" in DESIGN.md). */
const settings: RoomSettings =
  process.env.WEIRDY_FAST === "1"
    ? { moveDelay: 30, trickDelay: 30, turnLimit: 3000, nextHandDelay: 3000 }
    : { moveDelay: 2000, trickDelay: 2000, turnLimit: 60_000, nextHandDelay: 30_000 };

const host = wifi || publicServer ? "0.0.0.0" : "127.0.0.1";
const server = await startServer({ port, host, dev, settings, limits, trustProxy, logAddresses });

console.log(`Weirdy is running${dev ? " (development)" : ""}.`);
if (publicServer) {
  // On a hosting service there are no addresses to list: the service gives the game its own.
  console.log(`  Listening on port ${server.port}${trustProxy ? ", reading addresses from X-Forwarded-For" : ""}.`);
  if (!trustProxy) console.log("  Warning: without WEIRDY_TRUST_PROXY=1, every player may count as the host's own address.");
  if (logAddresses) console.log("  Logging each connection's address headers (WEIRDY_LOG_ADDRESSES=1).");
} else {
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
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    void server.close().then(() => process.exit(0));
  });
}
