import { describe, expect, it } from "vitest";
import { isLocalRequest } from "../src/lib/local_only.js";

describe("local requests only", () => {
  it("lets in the app, scripts, and Dota", () => {
    expect(isLocalRequest({ host: "localhost:5173", origin: "http://localhost:5173" })).toBe(true);
    expect(isLocalRequest({ host: "localhost:3001", origin: "http://127.0.0.1:5173" })).toBe(true);
    expect(isLocalRequest({ host: "127.0.0.1:3001" })).toBe(true);
    expect(isLocalRequest({ host: "[::1]:3001" })).toBe(true);
    expect(isLocalRequest({ host: "192.168.1.5:3001", origin: "http://192.168.1.5:3001" })).toBe(true);
  });

  it("keeps out other websites", () => {
    expect(isLocalRequest({ host: "127.0.0.1:3001", origin: "https://evil.example" })).toBe(false);
    expect(isLocalRequest({ host: "127.0.0.1:3001", origin: "http://localhost.evil.example" })).toBe(false);
    expect(isLocalRequest({ host: "127.0.0.1:3001", origin: "null" })).toBe(false);
  });

  it("keeps out a domain pointed at this machine", () => {
    expect(isLocalRequest({ host: "evil.example:3001" })).toBe(false);
    expect(isLocalRequest({ host: "evil.example:3001", origin: "http://evil.example:3001" })).toBe(false);
    expect(isLocalRequest({})).toBe(false);
  });
});
