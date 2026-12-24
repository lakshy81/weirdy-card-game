/// <reference types="node" />
// Limits per device address, so that one device (or one script) can't take up the whole server.

import type { IncomingMessage } from "node:http";
import { isIPv6 } from "node:net";

export interface AddressLimits {
  /** Rooms created from one address that exist at once. Not 1: people on one Wi-Fi share an address. */
  rooms: number;
  /** New rooms from one address in a minute. */
  roomsPerMinute: number;
  /** Connections from one address at once (each open page is one). */
  connections: number;
  /** Codes that match no game, from one address in a minute: so no one can find games by guessing. */
  wrongCodesPerMinute: number;
}

export const DEFAULT_LIMITS: AddressLimits = { rooms: 5, roomsPerMinute: 3, connections: 30, wrongCodesPerMinute: 10 };

/** Counts things each address did in the last minute. */
export class LastMinute {
  private readonly times = new Map<string, number[]>();

  count(address: string, now = Date.now()): number {
    return (this.times.get(address) ?? []).filter((at) => now - at < 60_000).length;
  }

  add(address: string, now = Date.now()): void {
    const recent = (this.times.get(address) ?? []).filter((at) => now - at < 60_000);
    recent.push(now);
    this.times.set(address, recent);
  }

  /** Forgets what's more than a minute old. */
  prune(now = Date.now()): void {
    for (const [address, times] of this.times) {
      const recent = times.filter((at) => now - at < 60_000);
      if (recent.length) this.times.set(address, recent);
      else this.times.delete(address);
    }
  }
}

/**
 * The address a connection comes from. Behind a hosting service, every connection comes from the
 * service's own computers, which pass on the device's address in the X-Forwarded-For header; the
 * service adds the address it saw at the end of that list, and anything before it was sent by the
 * device and can't be trusted. So with `trustProxy`, the last address in the list is used. Without
 * it, the header is ignored, since anyone could send one.
 */
export function clientAddress(request: IncomingMessage, trustProxy: boolean): string {
  let address = request.socket.remoteAddress ?? "unknown";
  if (trustProxy) {
    const header = request.headers["x-forwarded-for"];
    const list = (Array.isArray(header) ? header.join(",") : (header ?? ""))
      .split(",")
      .map((a) => a.trim())
      .filter(Boolean);
    const last = list.at(-1);
    if (last) address = last;
  }
  return addressGroup(address);
}

/**
 * What counts as one address. An IPv4 address is itself. An IPv6 address counts by its first 64
 * bits, since one home or phone is given a whole block of addresses that size and could use a new
 * one for every connection.
 */
export function addressGroup(address: string): string {
  const plain = address.replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i, "");
  if (!isIPv6(plain)) return plain;
  const [head = "", tail] = plain.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array<string>(8 - left.length - right.length).fill("0"), ...right];
  return `${groups
    .slice(0, 4)
    .map((g) => parseInt(g, 16).toString(16))
    .join(":")}::/64`;
}
