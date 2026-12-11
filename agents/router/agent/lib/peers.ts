// Builds the definition for one workspace peer in agent/subagents/<name>.ts.
// Returns a plain object; the subagent file passes it to defineWorkspaceAgent.
// No eve imports here, so tests/peers.test.ts can run under plain Node.

import { routeDescription } from "./routes.ts";
import type { AgentName } from "./types.ts";

export interface PeerDefinition {
  name: AgentName;
  description: string;
  /** false: the model cannot call the peer directly, only through hand_off. */
  tool: false;
  /** Present only when the peer's URL is set in the environment. */
  transport?: { url: () => string };
}

/** ROUTER_PEER_URL_LEAD_QUALIFIER for "lead-qualifier". */
export function peerUrlEnvVar(name: string): string {
  return `ROUTER_PEER_URL_${name.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`;
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** An http(s) URL whose host is this machine, with no user name or password in it. */
export function isLocalUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (url.username !== "" || url.password !== "") return false;
  return LOCAL_HOSTS.has(url.hostname.toLowerCase());
}

/**
 * With no environment variable set, the definition has no transport and eve's
 * built-in workspace routing applies (`vercel dev --local`, or Vercel itself).
 * With ROUTER_PEER_URL_<NAME> set when the agent starts, calls go to that URL
 * instead. This is for a peer run separately with `eve dev` on this machine. The
 * transport sends no credentials, so any host other than localhost is refused.
 */
export function peerDefinition(
  name: AgentName,
  env: Record<string, string | undefined> = process.env,
): PeerDefinition {
  const base: PeerDefinition = { name, description: routeDescription(name), tool: false };
  const variable = peerUrlEnvVar(name);
  const configured = env[variable]?.trim();
  if (configured === undefined || configured.length === 0) return base;
  if (!isLocalUrl(configured)) {
    throw new Error(
      `${variable} must be an http(s) URL on localhost, 127.0.0.1 or [::1]; got "${configured}". ` +
        "The override sends hand-offs without credentials. For a deployed peer, leave it unset.",
    );
  }
  return { ...base, transport: { url: () => configured } };
}
