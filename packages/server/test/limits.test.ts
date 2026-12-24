/// <reference types="node" />
import type { IncomingMessage } from "node:http";
import { describe, expect, it } from "vitest";
import { addressGroup, clientAddress } from "../src/limits";

const request = (remoteAddress: string, forwarded?: string) =>
  ({ socket: { remoteAddress }, headers: forwarded ? { "x-forwarded-for": forwarded } : {} }) as unknown as IncomingMessage;

describe("a device's address", () => {
  it("is the connection's address, ignoring X-Forwarded-For unless behind a hosting service", () => {
    expect(clientAddress(request("203.0.113.5", "1.1.1.1"), false)).toBe("203.0.113.5");
  });

  it("behind a hosting service, is the last address in X-Forwarded-For (the one the service added)", () => {
    expect(clientAddress(request("10.0.0.1", "1.1.1.1, 203.0.113.9"), true)).toBe("203.0.113.9");
    expect(clientAddress(request("10.0.0.1"), true)).toBe("10.0.0.1");
  });

  it("treats IPv4 written as IPv6 as IPv4", () => {
    expect(addressGroup("::ffff:192.168.1.20")).toBe("192.168.1.20");
  });

  it("counts IPv6 addresses by their first 64 bits", () => {
    expect(addressGroup("2001:db8:aa:bb:1:2:3:4")).toBe("2001:db8:aa:bb::/64");
    expect(addressGroup("2001:db8:aa:bb:ffff::9")).toBe("2001:db8:aa:bb::/64");
    expect(addressGroup("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(addressGroup("::1")).toBe("0:0:0:0::/64");
  });
});
