import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { CrmError } from "@gtm/crm";
import { REPLIES } from "../agent/lib/fixtures.ts";
import { fileLeadWriter, readJsonLines } from "../agent/lib/lead-writer.ts";
import type { LeadWriter } from "../agent/lib/lead-writer.ts";
import { getReplyDataProvider } from "../agent/lib/providers.ts";
import type { ReplyDataProvider } from "../agent/lib/providers.ts";
import { POLICY } from "../agent/lib/rules.ts";
import { applyLeadUpdate, labelReply, refusalBeforeApproval } from "../agent/lib/triage.ts";
import type { Reply } from "../agent/lib/types.ts";

const provider = getReplyDataProvider();
const fixedNow = () => new Date("2026-12-11T12:00:00.000Z");
const reasons = ["Quoted from the sender."];

async function withWriter(run: (writer: LeadWriter, dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "reply-triage-triage-"));
  try {
    await run(fileLeadWriter(dir, fixedNow), dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** A provider that serves one reply and fails, or not, on the lead lookup. */
function oneReply(reply: Reply, leadLookup: () => Promise<null>): ReplyDataProvider {
  return {
    async getReply(id) {
      return id === reply.id ? reply : null;
    },
    getLeadByEmail: leadLookup,
  };
}

const optOut: Reply = { ...REPLIES["rpl_010"]!, id: "rpl_x", body: "unsubscribe" };

function problemOf(result: object): string {
  return "problem" in result ? String(result.problem) : "";
}

describe("labelReply: an unsubscribe is never blocked", () => {
  it("suppresses even when the received time is not a date", async () => {
    await withWriter(async (writer) => {
      const result = await labelReply(
        { replyId: "rpl_x", reasons, label: "unsubscribe" },
        oneReply({ ...optOut, receivedAt: "" }, async () => null),
        writer,
      );
      assert.equal(result.suppressed, true);
      assert.equal(await writer.isSuppressed(optOut.from), true);
    });
  });
  it("suppresses even when the lead lookup fails, and says so", async () => {
    await withWriter(async (writer) => {
      const failing = oneReply(optOut, async () => {
        throw new CrmError("unavailable", "CRM timed out", { provider: "hubspot" });
      });
      const result = await labelReply({ replyId: "rpl_x", reasons, label: "not_interested" }, failing, writer);
      assert.equal(result.suppressed, true);
      assert.equal(await writer.isSuppressed(optOut.from), true);
      const unsubscribed = await labelReply({ replyId: "rpl_x", reasons, label: "unsubscribe" }, failing, writer);
      assert.equal(unsubscribed.accepted, false);
      assert.equal(unsubscribed.suppressed, true);
      // describeError turns a CrmError into a fixed sentence; it never passes the raw message on.
      assert.match(problemOf(unsubscribed), /The CRM \(hubspot\) did not answer.*do-not-contact/s);
    });
  });
  it("does not pass a non-CRM error's own message to the model", async () => {
    await withWriter(async (writer) => {
      const failing = oneReply(optOut, async () => {
        throw new Error("secret stack detail");
      });
      const result = await labelReply({ replyId: "rpl_x", reasons, label: "unsubscribe" }, failing, writer);
      assert.equal(result.suppressed, true);
      assert.doesNotMatch(problemOf(result), /secret stack detail/);
      assert.match(problemOf(result), /internal error.*do-not-contact/s);
    });
  });
  it("accepts an opt-out from a sender with no lead record and asks for no update", async () => {
    await withWriter(async (writer) => {
      const result = await labelReply({ replyId: "rpl_013", reasons, label: "unsubscribe" }, provider, writer);
      assert.equal(result.accepted, true);
      assert.equal(result.suppressed, true);
      assert.equal(result.accepted && result.leadFound, false);
      assert.match(String(result.accepted && result.nextStep), /Do not call apply_lead_update/);
    });
  });
});

describe("applyLeadUpdate: only the change label_reply accepted", () => {
  it("refuses when label_reply has not accepted a label for the reply", async () => {
    await withWriter(async (writer) => {
      const result = await applyLeadUpdate({ replyId: "rpl_010", label: "unsubscribe" }, provider, writer);
      assert.equal(result.applied, false);
      assert.match(problemOf(result), /call label_reply first/i);
      assert.equal(await writer.isSuppressed(REPLIES["rpl_010"]!.from), false);
    });
  });
  it("refuses a label other than the one label_reply accepted", async () => {
    await withWriter(async (writer) => {
      await labelReply({ replyId: "rpl_004", reasons, label: "not_interested" }, provider, writer);
      const result = await applyLeadUpdate({ replyId: "rpl_004", label: "interested" }, provider, writer);
      assert.equal(result.applied, false);
      assert.match(problemOf(result), /accepted "not_interested"/);
    });
  });
  it("refuses when the change would differ from the one label_reply showed", async () => {
    await withWriter(async (writer) => {
      await labelReply({ replyId: "rpl_004", reasons, label: "not_interested" }, provider, writer);
      // Another reply put the address on the list in between.
      await writer.suppress(REPLIES["rpl_004"]!.from, "rpl_other", "test");
      const result = await applyLeadUpdate({ replyId: "rpl_004", label: "not_interested" }, provider, writer);
      assert.equal(result.applied, false);
      assert.match(problemOf(result), /call label_reply again/i);
    });
  });
  it("applies the accepted change once, and a person's relabel supersedes it", async () => {
    await withWriter(async (writer, dir) => {
      await labelReply({ replyId: "rpl_004", reasons, label: "not_interested" }, provider, writer);
      const first = await applyLeadUpdate({ replyId: "rpl_004", label: "not_interested" }, provider, writer);
      assert.equal(first.applied, true);
      const replay = await applyLeadUpdate({ replyId: "rpl_004", label: "not_interested" }, provider, writer);
      assert.equal(replay.applied && replay.alreadyApplied, true);

      await labelReply({ replyId: "rpl_004", reasons, label: "interested" }, provider, writer);
      const corrected = await applyLeadUpdate({ replyId: "rpl_004", label: "interested" }, provider, writer);
      assert.equal(corrected.applied, true);
      assert.equal(corrected.applied && corrected.supersedes, "not_interested");
      assert.equal(corrected.applied && corrected.change.set.status, "engaged");
      assert.equal((await readJsonLines(join(dir, "reply-triage-lead-updates.jsonl"))).length, 2);
    });
  });
  it("refuses before approval what execute would refuse after it", async () => {
    await withWriter(async (writer) => {
      // No label_reply yet.
      assert.match(String(await refusalBeforeApproval({ replyId: "rpl_004", label: "not_interested" }, writer)), /call label_reply first/i);
      // A different label from the one label_reply accepted.
      await labelReply({ replyId: "rpl_004", reasons, label: "not_interested" }, provider, writer);
      assert.match(String(await refusalBeforeApproval({ replyId: "rpl_004", label: "interested" }, writer)), /accepted "not_interested"/);
      // The accepted label: a person is asked.
      assert.equal(await refusalBeforeApproval({ replyId: "rpl_004", label: "not_interested" }, writer), null);
      // No lead record: label_reply recorded no change.
      await labelReply({ replyId: "rpl_013", reasons, label: "unsubscribe" }, provider, writer);
      assert.match(String(await refusalBeforeApproval({ replyId: "rpl_013", label: "unsubscribe" }, writer)), /No lead record/);
    });
  });
  it("caps label_reply calls per reply within one session only", async () => {
    await withWriter(async (writer) => {
      for (let i = 0; i < POLICY.maxLabelCallsPerReply; i += 1) {
        const ok = await labelReply({ replyId: "rpl_004", reasons, label: "not_interested" }, provider, writer, null, "s1");
        assert.equal(ok.accepted, true);
      }
      const capped = await labelReply({ replyId: "rpl_004", reasons, label: "not_interested" }, provider, writer, null, "s1");
      assert.equal(capped.accepted, false);
      assert.match(problemOf(capped), /labelled 6 times already in this conversation/);
      // Another session (a repeated eval run, a later conversation) starts fresh.
      const fresh = await labelReply({ replyId: "rpl_004", reasons, label: "not_interested" }, provider, writer, null, "s2");
      assert.equal(fresh.accepted, true);
    });
  });
  it("applies only a label accepted in the same session", async () => {
    await withWriter(async (writer) => {
      await labelReply({ replyId: "rpl_004", reasons, label: "not_interested" }, provider, writer, null, "s1");
      await labelReply({ replyId: "rpl_004", reasons, label: "interested" }, provider, writer, null, "s2");
      assert.equal(await refusalBeforeApproval({ replyId: "rpl_004", label: "not_interested" }, writer, "s1"), null);
      assert.match(String(await refusalBeforeApproval({ replyId: "rpl_004", label: "not_interested" }, writer, "s2")), /accepted "interested"/);
      assert.match(String(await refusalBeforeApproval({ replyId: "rpl_004", label: "interested" }, writer, "s3")), /call label_reply first/i);
      const applied = await applyLeadUpdate({ replyId: "rpl_004", label: "not_interested" }, provider, writer, null, "s1");
      assert.equal(applied.applied, true);
      const other = await applyLeadUpdate({ replyId: "rpl_004", label: "not_interested" }, provider, writer, null, "s2");
      assert.equal(other.applied, false);
    });
  });
  it("does not record a refused label", async () => {
    await withWriter(async (writer) => {
      const refused = await labelReply({ replyId: "rpl_014", reasons, label: "not_interested" }, provider, writer);
      assert.equal(refused.accepted, false);
      assert.equal(await writer.latestLabel("rpl_014"), null);
    });
  });
});
