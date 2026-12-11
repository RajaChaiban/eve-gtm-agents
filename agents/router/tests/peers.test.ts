import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isLocalUrl, peerDefinition, peerUrlEnvVar } from "../agent/lib/peers.ts";
import { routeDescription } from "../agent/lib/routes.ts";
import { AGENT_NAMES } from "../agent/lib/types.ts";

describe("peerUrlEnvVar", () => {
  it("builds one variable name per peer", () => {
    assert.equal(peerUrlEnvVar("lead-qualifier"), "ROUTER_PEER_URL_LEAD_QUALIFIER");
    assert.equal(new Set(AGENT_NAMES.map(peerUrlEnvVar)).size, AGENT_NAMES.length);
  });
});

describe("isLocalUrl", () => {
  it("accepts only http(s) URLs on this machine", () => {
    for (const url of ["http://localhost:3007", "http://127.0.0.1:3007/eve", "http://[::1]:3007", "https://LOCALHOST"]) {
      assert.equal(isLocalUrl(url), true, url);
    }
    for (const url of [
      "https://router-peers.vercel.example",
      "http://localhost.evil.example:3007",
      "http://10.0.0.5:3007",
      "http://user@evil.example",
      "file:///etc/hosts",
      "localhost:3007",
      "not a url",
    ]) {
      assert.equal(isLocalUrl(url), false, url);
    }
  });
});

describe("peerDefinition", () => {
  it("hides the peer from the model and describes it from the table", () => {
    for (const name of AGENT_NAMES) {
      const peer = peerDefinition(name, {});
      assert.equal(peer.name, name);
      assert.equal(peer.tool, false);
      assert.equal(peer.description, routeDescription(name));
    }
  });

  it("sets no transport by default, so eve's workspace routing applies", () => {
    assert.equal("transport" in peerDefinition("call-grader", {}), false);
    assert.equal("transport" in peerDefinition("call-grader", { ROUTER_PEER_URL_CALL_GRADER: "  " }), false);
    assert.equal(
      "transport" in peerDefinition("call-grader", { ROUTER_PEER_URL_CRM_HYGIENE: "http://localhost:3008" }),
      false,
    );
  });

  it("uses a localhost URL from the environment when one is set", () => {
    const peer = peerDefinition("call-grader", { ROUTER_PEER_URL_CALL_GRADER: " http://localhost:3007 " });
    assert.equal(peer.transport?.url(), "http://localhost:3007");
  });

  it("refuses a URL that is not on this machine, because the transport sends no credentials", () => {
    assert.throws(
      () => peerDefinition("call-grader", { ROUTER_PEER_URL_CALL_GRADER: "https://call-grader.vercel.example" }),
      /ROUTER_PEER_URL_CALL_GRADER.*localhost/,
    );
    assert.throws(() => peerDefinition("call-grader", { ROUTER_PEER_URL_CALL_GRADER: "http://x" }));
  });
});
