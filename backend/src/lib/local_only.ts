import { isIP } from "node:net";
import type { IncomingHttpHeaders } from "node:http";

const LOOPBACK = new Set(["localhost", "127.0.0.1", "::1"]);

function hostname(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^\[|\]$/g, "").toLowerCase();
  } catch {
    return null;
  }
}

// Any website can send requests to this port from your browser. A page of its own is
// told apart by Origin. A domain pointed at 127.0.0.1 is told apart by Host, which
// then carries that domain, while a real local address is localhost or an IP.
// Scripts and Dota itself send no Origin.
export function isLocalRequest(headers: IncomingHttpHeaders): boolean {
  const host = hostname(`http://${headers.host ?? ""}`);
  if (!host || !(LOOPBACK.has(host) || isIP(host))) return false;
  if (headers.origin === undefined) return true;
  const origin = hostname(headers.origin);
  return origin !== null && (LOOPBACK.has(origin) || origin === host);
}
