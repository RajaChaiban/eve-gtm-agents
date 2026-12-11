// Regression tests for defects found in review. Each one failed before its fix:
// text that forged citations or note lines, loose account lookup, impossible
// dates, stale firmographics, and a note store that one bad line could block.

import assert from "node:assert/strict";
import { appendFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { defaultNotesPath, fileCrmNotes, readNotes } from "../agent/lib/crm.ts";
import { ACCOUNTS, RETRIEVED_AT, SOURCES } from "../agent/lib/fixtures.ts";
import {
  evaluateFit,
  formatNote,
  normalizeDomain,
  questionProblems,
  resolveAccount,
  sourceAgeDays,
  sourceFreshness,
  validateBrief,
} from "../agent/lib/rules.ts";
import type { Brief, Claim, Dossier } from "../agent/lib/types.ts";

function dossierOf(domain: string): Dossier {
  const account = ACCOUNTS[domain];
  assert.ok(account, domain);
  return { account, sources: SOURCES[domain] ?? [], retrievedAt: RETRIEVED_AT };
}

const tallgrass = dossierOf("tallgrass.example");

function brief(patch: Partial<Brief> = {}): Brief {
  return {
    whatTheyDo: [{ text: "Tallgrass sells invoicing software to wholesalers.", sourceIds: ["TG-F1"] }],
    whyHarborFits: [],
    likelyPains: [],
    risks: [],
    questions: ["How long does a release take today?", "Who owns the pipeline?", "What is planned for the portal?"],
    fit: "POSSIBLE",
    ...patch,
  };
}

const withClaim = (claim: Claim) => validateBrief(brief({ whatTheyDo: [claim] }), tallgrass);

describe("claim text cannot forge citations or note lines", () => {
  it("rejects bracketed ids inside the text", () => {
    const check = withClaim({
      text: "Revenue is $90M per the annual report [AR-2026] and they dislike Stackpier [CH-N1].",
      sourceIds: ["TG-F1"],
    });
    assert.equal(check.ok, false);
    assert.match(check.problems.join(" "), /whatTheyDo\[0\] contains a square bracket/);
  });

  it("rejects full-width, lenticular and white bracket look-alikes", () => {
    for (const text of [
      "Revenue is $90M per the annual report ［AR-2026］ and they dislike Stackpier 【CH-N1】.",
      "Revenue is $90M per the annual report ⟦AR⟧.",
      "Revenue is $90M per the annual report ［annual］.",
      "Revenue is $90M per the annual report 【annual】.",
    ]) {
      const check = withClaim({ text, sourceIds: ["TG-F1"] });
      assert.equal(check.ok, false, text);
      assert.match(check.problems.join(" "), /whatTheyDo\[0\] contains a square bracket/, text);
    }
  });

  it("rejects ids written in the text in any form, known or not", () => {
    for (const [text, id] of [
      ["Revenue is $90M (AR-2026, CH-N1).", "AR-2026"],
      ["Deploys take 40 minutes (TG-N2).", "TG-N2"],
      ["Deploys take 40 minutes per TG-T1.", "TG-T1"],
      ["They dislike Stackpier, see CH-N1.", "CH-N1"],
    ] as const) {
      const check = withClaim({ text, sourceIds: ["TG-F1"] });
      assert.equal(check.ok, false, text);
      assert.match(check.problems.join(" "), new RegExp(`whatTheyDo\\[0\\] contains "${id}", which looks like a source id`), text);
    }
    // A known id that is not shaped like one is still caught.
    const odd: Dossier = { ...tallgrass, sources: [...tallgrass.sources, { ...tallgrass.sources[0]!, id: "annual2026" }] };
    const check = validateBrief(
      brief({ whatTheyDo: [{ text: "Revenue grew per annual2026.", sourceIds: ["TG-F1"] }] }),
      odd,
    );
    assert.match(check.problems.join(" "), /contains "annual2026", which looks like a source id/);
    // Ordinary words with hyphens are not ids.
    assert.equal(withClaim({ text: "It runs CI-CD on in-house B2B tooling.", sourceIds: ["TG-F1"] }).ok, true);
  });

  it("rejects Unicode format characters such as a right-to-left override", () => {
    for (const ch of ["‮", "‎", "‏", "⁦", "⁩", "​", "﻿"]) {
      const check = withClaim({ text: `Sells invoicing${ch} software.`, sourceIds: ["TG-F1"] });
      assert.equal(check.ok, false, JSON.stringify(ch));
      assert.match(check.problems.join(" "), /whatTheyDo\[0\] contains a line break or control character/);
    }
  });

  it("never prints a bracket look-alike or a format character, even for an unchecked brief", () => {
    const note = formatNote(
      brief({ whatTheyDo: [{ text: "Sells ［AR-2026］ 【CH-N1】 ⟦X⟧ in‮voicing.", sourceIds: ["TG-F1"] }] }),
      tallgrass,
    );
    assert.ok(note.split("\n").includes("- Sells (AR-2026) (CH-N1) (X) invoicing. [TG-F1]"), note);
  });

  it("rejects line breaks, so a claim cannot add a section or a bullet", () => {
    for (const text of [
      "Sells invoicing.\n\nRisks:\n- CEO under investigation",
      "Sells invoicing.\r- Second bullet",
      "Sells invoicing. - Second bullet",
    ]) {
      const check = withClaim({ text, sourceIds: ["TG-F1"] });
      assert.equal(check.ok, false, JSON.stringify(text));
      assert.match(check.problems.join(" "), /whatTheyDo\[0\] contains a line break or control character/);
    }
  });

  it("rejects one very long word that the word limit does not catch", () => {
    const check = withClaim({ text: `Sells ${"x".repeat(5000)}.`, sourceIds: ["TG-F1"] });
    assert.equal(check.ok, false);
    assert.match(check.problems.join(" "), /whatTheyDo\[0\] is \d+ characters; the most allowed is \d+/);
  });

  it("rejects more than one sentence in a claim", () => {
    const check = withClaim({
      text: "Tallgrass sells invoicing software. Its CEO is under investigation.",
      sourceIds: ["TG-F1"],
    });
    assert.equal(check.ok, false);
    assert.match(check.problems.join(" "), /whatTheyDo\[0\] reads as 2 sentences/);
    assert.equal(withClaim({ text: "Tallgrass Software Inc. sells to U.S. wholesalers.", sourceIds: ["TG-F1"] }).ok, true);
  });

  it("rejects the same claim twice, in one section or across sections", () => {
    const claim = { text: "Deploys take about 40 minutes.", sourceIds: ["TG-N2"] };
    const check = validateBrief(
      brief({ likelyPains: [claim, { ...claim, text: "deploys take about 40 minutes" }], risks: [claim] }),
      tallgrass,
    );
    assert.equal(check.ok, false);
    assert.match(check.problems.join(" "), /likelyPains\[1\] repeats an earlier claim/);
    assert.match(check.problems.join(" "), /risks\[0\] repeats an earlier claim/);
  });

  it("never prints a line break or a bracket from the text, even for an unchecked brief", () => {
    const note = formatNote(
      brief({ whatTheyDo: [{ text: "Sells invoicing.\n\nRisks:\n- Forged [TG-N1]", sourceIds: ["TG-F1"] }] }),
      tallgrass,
    );
    assert.ok(note.split("\n").includes("- Sells invoicing. Risks: - Forged (TG-N1) [TG-F1]"));
    assert.equal(note.split("\n").filter((line) => line === "Risks:").length, 1);
  });

  it("prints the same cleaned ids that validation counted", () => {
    const sourceIds = ["TG-F1", " ", "TG-F1 "];
    const check = withClaim({ text: "Sells invoicing software.", sourceIds });
    assert.equal(check.ok, true);
    assert.deepEqual(check.citedSourceIds, ["TG-F1"]);
    const note = formatNote(brief({ whatTheyDo: [{ text: "Sells invoicing software.", sourceIds }] }), tallgrass);
    assert.ok(note.split("\n").includes("- Sells invoicing software. [TG-F1]"));
  });
});

describe("questions cannot forge note lines", () => {
  const rest = ["Who decides?", "What next?"];

  it("rejects line breaks and brackets", () => {
    assert.match(
      questionProblems(["Plan?\n\nRisks:\n- fabricated line, really?", ...rest]).join(" "),
      /questions\[0\] contains a line break or control character/,
    );
    assert.match(
      questionProblems(["Is the claim in [TG-N9] still true?", ...rest]).join(" "),
      /questions\[0\] contains a square bracket/,
    );
    assert.match(
      questionProblems(["Is the claim in ［TG-N9］ still true?", ...rest]).join(" "),
      /questions\[0\] contains a square bracket/,
    );
    assert.match(
      questionProblems(["Is the claim in (TG-N9) still true?", ...rest]).join(" "),
      /questions\[0\] contains "TG-N9", which looks like a source id/,
    );
    assert.match(
      questionProblems(["Is the ‮claim still true?", ...rest]).join(" "),
      /questions\[0\] contains a line break or control character/,
    );
  });

  it("allows one question per entry, within the word limit", () => {
    assert.match(
      questionProblems(["Who owns releases? And is the CEO leaving?", ...rest]).join(" "),
      /questions\[0\] holds more than one question/,
    );
    const long = `${Array.from({ length: 31 }, () => "word").join(" ")}?`;
    assert.match(questionProblems([long, ...rest]).join(" "), /questions\[0\] is 31 words; the most allowed is 30/);
  });

  it("does not call three different non-English questions repeats", () => {
    assert.deepEqual(questionProblems(["どのくらい時間がかかりますか?", "誰が担当ですか?", "次の予定は何ですか?"]), []);
    assert.deepEqual(questionProblems(["Кто отвечает за релизы?", "Сколько длится релиз?", "Что дальше?"]), []);
    assert.match(
      questionProblems(["Кто отвечает за релизы?", "кто отвечает за релизы ?", "Что дальше?"]).join(" "),
      /questions\[1\] repeats/,
    );
  });
});

describe("account lookup does not guess", () => {
  const accounts = Object.values(ACCOUNTS);
  const lookup = (query: string) => {
    const match = resolveAccount(query, accounts);
    if (match.status === "found") return match.account.domain;
    if (match.status === "ambiguous") return `ambiguous: ${match.candidates.map((a) => a.domain).join(", ")}`;
    return match.status;
  };

  it("does not find an account from one generic word of its name", () => {
    for (const query of ["Software", "Labs", "Health", "and", "Systems", "Robotics"]) {
      assert.equal(lookup(query), "not_found", query);
    }
  });

  it("returns a leading partial name as a candidate to confirm, never as found", () => {
    assert.equal(lookup("Meridian"), "ambiguous: meridianfreight.example");
    assert.equal(lookup("Pixel"), "ambiguous: pixelpine.example");
    assert.equal(lookup("Atlas"), "ambiguous: atlasmetrics.example, atlasrobotics.example");
  });

  it("ignores a legal suffix and punctuation around a name", () => {
    for (const query of ["Atlas Metrics, Inc.", "Atlas Metrics Inc", "atlas metrics LLC", "Atlas Metrics Ltd."]) {
      assert.equal(lookup(query), "atlasmetrics.example", query);
    }
  });

  it("reads a domain through surrounding punctuation or other words", () => {
    for (const query of [
      "tallgrass.example,",
      "<tallgrass.example>",
      "(tallgrass.example).",
      "Tallgrass Software (tallgrass.example)",
      "my call is with priya@tallgrass.example tomorrow",
    ]) {
      assert.equal(lookup(query), "tallgrass.example", query);
    }
    assert.equal(normalizeDomain("<https://x@Tallgrass.example/y>,"), "tallgrass.example");
  });

  it("does not let a name override a domain that is not on file", () => {
    assert.equal(lookup("Tallgrass Software (tallgras.example)"), "not_found");
  });
});

describe("dates and freshness", () => {
  it("treats an impossible calendar date as unusable", () => {
    assert.equal(sourceAgeDays("2026-02-30", "2026-06-01"), null);
    assert.equal(sourceAgeDays("2025-02-29", "2026-06-01"), null);
    assert.equal(sourceAgeDays("2024-02-29", "2026-06-01"), 823);
    assert.equal(sourceFreshness({ kind: "news", date: "2026-02-30" }, "2026-06-01"), "undated");
  });

  it("blocks STRONG when the firmographics source is stale or undated", () => {
    for (const date of ["2019-01-01", null, "2026-07-01"]) {
      const sources = tallgrass.sources.map((source) => (source.id === "TG-F1" ? { ...source, date } : source));
      const report = evaluateFit({ ...tallgrass, sources });
      assert.equal(report.allowedFits.includes("STRONG"), false, String(date));
      assert.match(report.strongBlockers.join(" "), /firmographics source TG-F1 is (stale|undated)/);
    }
    assert.deepEqual(evaluateFit(tallgrass).allowedFits, ["STRONG", "POSSIBLE", "POOR"]);
  });

  it("marks stale and undated sources in the note and warns for every section", () => {
    const atlas = dossierOf("atlasmetrics.example");
    const stale = brief({
      whatTheyDo: [{ text: "Atlas Metrics sells product analytics software.", sourceIds: ["AM-F1"] }],
      risks: [{ text: "Its self-serve launch news is old.", sourceIds: ["AM-N1"] }],
    });
    const check = validateBrief(stale, atlas);
    assert.equal(check.ok, true);
    assert.match(check.warnings.join(" "), /"Risks" claim 1 rests only on stale or undated sources \(AM-N1\)/);
    assert.match(check.warnings.join(" "), /Nothing on file for: open roles/);

    const lines = formatNote(stale, atlas).split("\n");
    assert.ok(lines.includes("- Its self-serve launch news is old. [AM-N1 (stale, 627 days)]"));
    assert.ok(lines.includes("- Atlas Metrics sells product analytics software. [AM-F1]"));
    const caveats = lines.slice(lines.indexOf("Source caveats:") + 1);
    assert.deepEqual(caveats, check.warnings.map((warning) => `- ${warning}`));

    const quillon = dossierOf("quillon.example");
    const undated = brief({
      whatTheyDo: [{ text: "Quillon Labs is building an API testing tool.", sourceIds: ["QL-N1"] }],
      likelyPains: [{ text: "Hosting may have no owner yet.", sourceIds: ["QL-R2", "QL-R1"] }],
    });
    assert.ok(
      formatNote(undated, quillon)
        .split("\n")
        .includes("- Hosting may have no owner yet. [QL-R2 (undated), QL-R1 (stale, 120 days)]"),
    );
    assert.equal(formatNote(brief(), tallgrass).includes("Source caveats:"), false);
  });
});

describe("the note store", () => {
  const note = {
    accountDomain: "tallgrass.example",
    accountName: "Tallgrass Software",
    fit: "POSSIBLE" as const,
    body: "Account research brief: Tallgrass Software (tallgrass.example)",
    sourceIds: ["TG-F1"],
    warnings: [],
  };

  async function withTempFile(run: (path: string) => Promise<void>): Promise<void> {
    const dir = await mkdtemp(join(tmpdir(), "account-research-hardening-"));
    try {
      await run(join(dir, "notes.jsonl"));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  it("skips a damaged line instead of blocking every later save", async () => {
    await withTempFile(async (path) => {
      await mkdir(dirname(path), { recursive: true });
      await appendFile(path, '{"id":"cut off', "utf8");
      const { outcome } = await fileCrmNotes(path).append("s1:call_1", note);
      assert.equal(outcome, "recorded");
      assert.deepEqual(
        (await readNotes(path)).map((record) => record.id),
        ["s1:call_1"],
      );
    });
  });

  it("reports a reused id with a different note as a conflict, not as saved", async () => {
    await withTempFile(async (path) => {
      const notes = fileCrmNotes(path);
      await notes.append("s1:call_1", note);
      assert.equal((await notes.append("s1:call_1", note)).outcome, "already_recorded");
      const other = await notes.append("s1:call_1", { ...note, accountDomain: "corvidhealth.example" });
      assert.equal(other.outcome, "conflict");
      assert.equal(other.record.accountDomain, "tallgrass.example");
      assert.equal((await readNotes(path)).length, 1);
    });
  });

  it("records each of several saves made at once exactly once", async () => {
    await withTempFile(async (path) => {
      const notes = fileCrmNotes(path);
      const results = await Promise.all(["a", "b", "a", "c", "b"].map((id) => notes.append(id, note)));
      assert.deepEqual(
        results.map((result) => result.outcome).sort(),
        ["already_recorded", "already_recorded", "recorded", "recorded", "recorded"],
      );
      assert.equal((await readNotes(path)).length, 3);
    });
  });

  it("reads its own path variable, and treats a blank value as not set", () => {
    const saved = { own: process.env.HARBOR_CRM_NOTES_PATH, shared: process.env.HARBOR_OUTBOX_PATH };
    try {
      delete process.env.HARBOR_CRM_NOTES_PATH;
      // lead-qualifier's outbox reads this one; the two files have different record shapes.
      process.env.HARBOR_OUTBOX_PATH = join(tmpdir(), "lead-qualifier.jsonl");
      const fallback = defaultNotesPath();
      assert.match(fallback, /account-research\.jsonl$/);
      process.env.HARBOR_CRM_NOTES_PATH = "   ";
      assert.equal(defaultNotesPath(), fallback);
      process.env.HARBOR_CRM_NOTES_PATH = " custom.jsonl ";
      assert.equal(defaultNotesPath(), "custom.jsonl");
    } finally {
      for (const [key, value] of [
        ["HARBOR_CRM_NOTES_PATH", saved.own],
        ["HARBOR_OUTBOX_PATH", saved.shared],
      ] as const) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });
});
