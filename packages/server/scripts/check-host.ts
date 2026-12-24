/// <reference types="node" />
// Checks that a hosting service tells the game server each device's real address, so that the
// limits per address count players correctly. See "Checking a new host" in DESIGN.md.
//
//   npm run check:host -- https://weirdy.onrender.com
//
// It makes a few connections, each claiming a fake address (from 198.51.100.0/24, a range kept
// for examples) in one of the headers a device could send itself. Run it while the server has
// WEIRDY_LOG_ADDRESSES=1, then read the "connection:" lines in the server's log: every one must be
// "counted as" this computer's real address, never a 198.51.100.x one.

import { WebSocket } from "ws";

const site = process.argv[2];
if (!site || !/^https?:\/\//.test(site)) {
  console.error("Give the game's address, for example: npm run check:host -- https://weirdy.onrender.com");
  process.exit(1);
}
const url = new URL(site);
const socketUrl = `${url.protocol === "https:" ? "wss" : "ws"}://${url.host}/ws`;

/** The fake headers to try, one connection each. */
const tries: [string, Record<string, string>][] = [
  ["no fake header (for comparison)", {}],
  ["X-Forwarded-For: 198.51.100.7", { "x-forwarded-for": "198.51.100.7" }],
  ["X-Real-IP: 198.51.100.8", { "x-real-ip": "198.51.100.8" }],
  ["True-Client-IP: 198.51.100.9", { "true-client-ip": "198.51.100.9" }],
  ["CF-Connecting-IP: 198.51.100.10", { "cf-connecting-ip": "198.51.100.10" }],
];

function connect(headers: Record<string, string>): Promise<string> {
  return new Promise((done) => {
    const ws = new WebSocket(socketUrl, { headers: { origin: url.origin, ...headers } });
    ws.on("open", () => {
      setTimeout(() => ws.close(), 500);
      done("connected");
    });
    // A host that refuses a fake header outright is fine too.
    ws.on("error", (error) => done(`refused (${error.message})`));
  });
}

console.log(`Connecting to ${socketUrl}:`);
for (const [label, headers] of tries) {
  const result = await connect(headers);
  console.log(`  ${new Date().toLocaleTimeString()}  ${label}: ${result}`);
  await new Promise((wait) => setTimeout(wait, 1000));
}
console.log(
  "\nNow read the server's log: each \"connection:\" line from these times must be counted as this computer's\n" +
    "real address (the same as the first one), never 198.51.100.x.",
);
process.exit(0);
