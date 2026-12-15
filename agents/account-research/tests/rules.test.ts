import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  annotateSources,
  BRIEF_LIMITS,
  briefWordCount,
  employeeFit,
  evaluateFit,
  formatNote,
  looksLikeDomain,
  missingKinds,
  normalizeDomain,
  normalizeName,
  approvalPrompt,
  citableAccount,
  cleanIds,
  prepareNote,
  questionProblems,
  sentenceCount,
  textKey,
  resolveAccount,
  sourceAgeDays,
  sourceFreshness,
  validateBrief,
  validateFit,
  wordCount,
} from "../agent/lib/rules.ts";
import type { Account, Brief, Dossier, Source } from "../agent/lib/types.ts";

const RETRIEVED_AT = "2026-06-01";

const icpAccount: Account = {
  name: "Tallgrass Software",
  domain: "tallgrass.example",
  aliases: ["Tallgrass"],
  employees: 420,
  industry: "Invoicing software",
  businessModel: "B2B",
  sellsSoftware: true,
  hasWebProduct: true,
  isHarborCustomer: false,
};

function src(id: string, kind: Source["kind"], date: string | null): Source {
  return { id, kind, title: id, text: `Text of ${id}.`, date, url: `https://sources.example/${id}` };
}

const fullSources: Source[] = [
  src("TG-F1", "firmographics", "2026-04-12"),
  src("TG-N1", "news", "2026-05-06"),
  src("TG-T1", "tech_stack", "2026-04-30"),
  src("TG-R1", "open_role", "2026-05-20"),
];

function dossier(account: Partial<Account> = {}, sources: Source[] = fullSources): Dossier {
  return { account: { ...icpAccount, ...account }, sources, retrievedAt: RETRIEVED_AT };
}

function brief(patch: Partial<Brief> = {}): Brief {
  return {
    whatTheyDo: [{ text: "Tallgrass sells invoicing software to wholesalers.", sourceIds: ["TG-F1"] }],
    whyHarborFits: [{ text: "It releases with in-house scripts on its own machines.", sourceIds: ["TG-T1"] }],
    likelyPains: [{ text: "A second product may strain the release process.", sourceIds: ["TG-N1", "TG-T1"] }],
    risks: [{ text: "It is hiring to fix releases in-house.", sourceIds: ["TG-R1"] }],
    questions: ["How long does a release take today?", "Who owns the pipeline?", "What is planned for the portal?"],
    fit: "STRONG",
    ...patch,
  };
}

describe("normalizeDomain", () => {
  it("strips protocol, www, path, port, case and an email's local part", () => {
    for (const input of [
      "tallgrass.example",
      "  Tallgrass.Example ",
      "https://www.tallgrass.example/about?x=1",
      "http://tallgrass.example:8080",
      "priya.raman@tallgrass.example",
      "tallgrass.example.",
    ]) {
      assert.equal(normalizeDomain(input), "tallgrass.example", input);
    }
  });
});

describe("normalizeName", () => {
  it("lower-cases, turns & into and, and drops punctuation and a trailing legal suffix", () => {
    assert.equal(normalizeName("  Pixel & Pine  Studio, Inc. "), "pixel and pine studio");
    assert.equal(normalizeName("Atlas Metrics Co., Ltd."), "atlas metrics");
    assert.equal(normalizeName("Müller GmbH"), "müller");
  });
  it("keeps a name that is only a suffix word, and a suffix word that is not last", () => {
    assert.equal(normalizeName("Co"), "co");
    assert.equal(normalizeName("Limited Brands"), "limited brands");
  });
});

describe("looksLikeDomain", () => {
  it("is true for domains, URLs and emails", () => {
    for (const input of ["tallgrass.example", "https://tallgrass.example/x", "a@tallgrass.example", "<tallgrass.example>,"]) {
      assert.equal(looksLikeDomain(input), true, input);
    }
  });
  it("is false for names, blanks and stray dots", () => {
    for (const input of ["Tallgrass", "Tallgrass Software Inc.", "", "  ", "Inc.", ".example"]) {
      assert.equal(looksLikeDomain(input), false, input);
    }
  });
});

describe("resolveAccount", () => {
  const accounts: Account[] = [
    icpAccount,
    { ...icpAccount, name: "Atlas Metrics", domain: "atlasmetrics.example", aliases: [] },
    { ...icpAccount, name: "Atlas Robotics", domain: "atlasrobotics.example", aliases: [] },
    { ...icpAccount, name: "Pixel & Pine Studio", domain: "pixelpine.example", aliases: ["Pixel and Pine"] },
  ];
  const found = (query: string) => {
    const match = resolveAccount(query, accounts);
    return match.status === "found" ? match.account.domain : match.status;
  };

  it("matches a domain, URL or email exactly", () => {
    assert.equal(found("tallgrass.example"), "tallgrass.example");
    assert.equal(found("https://www.Tallgrass.example/pricing"), "tallgrass.example");
    assert.equal(found("someone@atlasmetrics.example"), "atlasmetrics.example");
  });
  it("does not fuzzy-match a domain", () => {
    assert.equal(found("tallgras.example"), "not_found");
    assert.equal(found("atlas.example"), "not_found");
  });
  it("matches a full name or an alias, ignoring case and punctuation", () => {
    assert.equal(found("tallgrass software"), "tallgrass.example");
    assert.equal(found("TALLGRASS"), "tallgrass.example");
    assert.equal(found("Pixel & Pine"), "pixelpine.example");
  });
  it("reports two accounts with the same alias as ambiguous", () => {
    const twins = [...accounts, { ...icpAccount, name: "Tallgrass Farms", domain: "tallgrassfarms.example" }];
    assert.equal(resolveAccount("Tallgrass", twins).status, "ambiguous");
  });
  it("matches whole words only", () => {
    assert.equal(found("Atla"), "not_found");
  });
  it("reports every candidate when a name is ambiguous", () => {
    const match = resolveAccount("Atlas", accounts);
    assert.equal(match.status, "ambiguous");
    assert.deepEqual(
      match.status === "ambiguous" ? match.candidates.map((account) => account.domain) : [],
      ["atlasmetrics.example", "atlasrobotics.example"],
    );
  });
  it("prefers an exact name over a partial one", () => {
    const withShort = [...accounts, { ...icpAccount, name: "Atlas", domain: "atlas.example", aliases: [] }];
    const match = resolveAccount("atlas", withShort);
    assert.equal(match.status === "found" ? match.account.domain : match.status, "atlas.example");
  });
  it("returns not_found for unknown or blank input", () => {
    assert.equal(found("Nobody Corp"), "not_found");
    assert.equal(found("   "), "not_found");
    assert.equal(found("&&&"), "not_found");
  });
});

describe("sourceAgeDays", () => {
  it("counts whole days up to the fetch date", () => {
    assert.equal(sourceAgeDays("2026-06-01", RETRIEVED_AT), 0);
    assert.equal(sourceAgeDays("2026-05-02", RETRIEVED_AT), 30);
    assert.equal(sourceAgeDays("2025-06-01", RETRIEVED_AT), 365);
    assert.equal(sourceAgeDays("2026-06-03", RETRIEVED_AT), -2);
  });
  it("is null without a usable date", () => {
    assert.equal(sourceAgeDays(null, RETRIEVED_AT), null);
    assert.equal(sourceAgeDays("last spring", RETRIEVED_AT), null);
    assert.equal(sourceAgeDays("2026-13-40", RETRIEVED_AT), null);
    assert.equal(sourceAgeDays("2026-05-02", "today"), null);
  });
});

describe("sourceFreshness", () => {
  it("uses a different limit per kind, inclusive", () => {
    // 2026-03-03 is exactly 90 days before the fetch date; 2026-03-02 is 91.
    assert.equal(sourceFreshness({ kind: "open_role", date: "2026-03-03" }, RETRIEVED_AT), "fresh");
    assert.equal(sourceFreshness({ kind: "open_role", date: "2026-03-02" }, RETRIEVED_AT), "stale");
    assert.equal(sourceFreshness({ kind: "news", date: "2026-03-02" }, RETRIEVED_AT), "fresh");
    assert.equal(sourceFreshness({ kind: "news", date: "2025-11-03" }, RETRIEVED_AT), "stale");
    assert.equal(sourceFreshness({ kind: "tech_stack", date: "2025-06-01" }, RETRIEVED_AT), "fresh");
    assert.equal(sourceFreshness({ kind: "firmographics", date: "2025-05-31" }, RETRIEVED_AT), "stale");
  });
  it("is undated for a missing, unreadable or future date", () => {
    assert.equal(sourceFreshness({ kind: "news", date: null }, RETRIEVED_AT), "undated");
    assert.equal(sourceFreshness({ kind: "news", date: "soon" }, RETRIEVED_AT), "undated");
    assert.equal(sourceFreshness({ kind: "news", date: "2026-07-01" }, RETRIEVED_AT), "undated");
  });
});

describe("annotateSources", () => {
  it("adds age and freshness and keeps the source fields", () => {
    const [first, second] = annotateSources(
      [src("A", "news", "2026-05-02"), src("B", "open_role", null)],
      RETRIEVED_AT,
    );
    assert.equal(first!.id, "A");
    assert.equal(first!.ageDays, 30);
    assert.equal(first!.freshness, "fresh");
    assert.equal(second!.ageDays, null);
    assert.equal(second!.freshness, "undated");
  });
});

describe("missingKinds", () => {
  it("lists the kinds with no source, in fixed order", () => {
    assert.deepEqual(missingKinds(fullSources), []);
    assert.deepEqual(missingKinds([src("A", "news", null)]), ["firmographics", "tech_stack", "open_role"]);
    assert.deepEqual(missingKinds([]), ["firmographics", "news", "tech_stack", "open_role"]);
  });
});

describe("employeeFit", () => {
  it("includes both ends of the 50-2000 range", () => {
    assert.equal(employeeFit(49), "too_small");
    assert.equal(employeeFit(50), "in_range");
    assert.equal(employeeFit(2000), "in_range");
    assert.equal(employeeFit(2001), "too_large");
  });
  it("is unknown without a usable number", () => {
    assert.equal(employeeFit(null), "unknown");
    assert.equal(employeeFit(undefined), "unknown");
    assert.equal(employeeFit(Number.NaN), "unknown");
  });
});

describe("evaluateFit", () => {
  it("allows STRONG for an in-range B2B software company with full, fresh coverage", () => {
    const report = evaluateFit(dossier());
    assert.deepEqual(report.strongBlockers, []);
    assert.deepEqual(report.allowedFits, ["STRONG", "POSSIBLE", "POOR"]);
    assert.equal(report.firmographicsSourceId, "TG-F1");
    assert.equal(report.freshSignalCount, 3);
    assert.equal(report.canWriteBrief, true);
    assert.deepEqual(report.missingKinds, []);
  });
  it("blocks STRONG on size, business model or web product, and says why", () => {
    const small = evaluateFit(dossier({ employees: 6, businessModel: "AGENCY", sellsSoftware: false }));
    assert.deepEqual(small.allowedFits, ["POSSIBLE", "POOR"]);
    assert.equal(small.strongBlockers.length, 2);
    assert.match(small.strongBlockers[0]!, /too small \(6; target 50-2000\)/);
    const patches: Partial<Account>[] = [
      { employees: 14000 },
      { employees: null },
      { hasWebProduct: false },
      { sellsSoftware: false },
    ];
    for (const patch of patches) {
      assert.equal(evaluateFit(dossier(patch)).allowedFits.includes("STRONG"), false, JSON.stringify(patch));
    }
  });
  it("blocks STRONG without a firmographics source", () => {
    const report = evaluateFit(dossier({}, fullSources.slice(1)));
    assert.equal(report.firmographicsSourceId, null);
    assert.match(report.strongBlockers.join(" "), /no firmographics source/);
  });
  it("blocks STRONG when every signal is stale or undated", () => {
    const report = evaluateFit(
      dossier({}, [
        src("F", "firmographics", "2026-01-10"),
        src("N", "news", "2024-09-12"),
        src("R", "open_role", null),
      ]),
    );
    assert.equal(report.freshSignalCount, 0);
    assert.match(report.strongBlockers.join(" "), /every signal is stale or undated/);
  });
  it("allows only EXISTING_CUSTOMER for a Harbor customer", () => {
    const report = evaluateFit(dossier({ isHarborCustomer: true }));
    assert.equal(report.existingCustomer, true);
    assert.deepEqual(report.allowedFits, ["EXISTING_CUSTOMER"]);
  });
  it("says no brief can be written without sources", () => {
    const report = evaluateFit(dossier({}, []));
    assert.equal(report.canWriteBrief, false);
    assert.equal(report.allowedFits.includes("STRONG"), false);
  });
});

describe("validateFit", () => {
  it("accepts an allowed fit", () => {
    assert.deepEqual(validateFit("STRONG", evaluateFit(dossier())), { ok: true });
    assert.deepEqual(validateFit("POOR", evaluateFit(dossier({ employees: 6 }))), { ok: true });
  });
  it("refuses STRONG with the blockers in the message", () => {
    const check = validateFit("STRONG", evaluateFit(dossier({ employees: 14000 })));
    assert.match(check.ok ? "" : check.problem, /Fit STRONG is not allowed.*too large/);
  });
  it("refuses EXISTING_CUSTOMER for a non-customer and anything else for a customer", () => {
    const notCustomer = validateFit("EXISTING_CUSTOMER", evaluateFit(dossier()));
    assert.match(notCustomer.ok ? "" : notCustomer.problem, /not flagged as an existing Harbor customer/);
    const customer = validateFit("STRONG", evaluateFit(dossier({ isHarborCustomer: true })));
    assert.match(customer.ok ? "" : customer.problem, /only fit is EXISTING_CUSTOMER/);
  });
});

describe("wordCount and briefWordCount", () => {
  it("counts words separated by any whitespace", () => {
    assert.equal(wordCount(""), 0);
    assert.equal(wordCount("   "), 0);
    assert.equal(wordCount(" one  two\nthree "), 3);
  });
  it("adds up claims and questions", () => {
    const tiny = brief({
      whatTheyDo: [{ text: "one two", sourceIds: ["TG-F1"] }],
      whyHarborFits: [],
      likelyPains: [{ text: "three", sourceIds: ["TG-N1"] }],
      risks: [],
      questions: ["four five?", "six?", "seven eight nine?"],
    });
    assert.equal(briefWordCount(tiny), 9);
  });
});

describe("questionProblems", () => {
  it("accepts three distinct questions", () => {
    assert.deepEqual(questionProblems(brief().questions), []);
  });
  it("needs exactly three", () => {
    assert.match(questionProblems(["Why now?", "Who decides?"]).join(" "), /exactly 3 questions; it has 2/);
    assert.match(
      questionProblems(["Why now?", "Who decides?", "What next?", "And then?"]).join(" "),
      /it has 4/,
    );
  });
  it("rejects statements, bare question marks and repeats", () => {
    assert.match(
      questionProblems(["Tell me more.", "Who decides?", "What next?"]).join(" "),
      /questions\[0\] is not a question/,
    );
    assert.match(questionProblems(["?", "Who decides?", "What next?"]).join(" "), /questions\[0\] is not a question/);
    assert.match(
      questionProblems(["Who decides?", "who decides ?", "What next?"]).join(" "),
      /questions\[1\] repeats/,
    );
  });
});

describe("validateBrief", () => {
  it("accepts a brief whose every claim cites a source of the account", () => {
    const check = validateBrief(brief(), dossier());
    assert.equal(check.ok, true);
    assert.deepEqual(check.problems, []);
    assert.deepEqual(check.unknownSourceIds, []);
    assert.deepEqual(check.citedSourceIds, ["TG-F1", "TG-T1", "TG-N1", "TG-R1"]);
    assert.deepEqual(check.warnings, []);
  });

  it("rejects an id that does not exist and names it", () => {
    const check = validateBrief(
      brief({ risks: [{ text: "It raised a large round.", sourceIds: ["TG-N9"] }] }),
      dossier(),
    );
    assert.equal(check.ok, false);
    assert.deepEqual(check.unknownSourceIds, ["TG-N9"]);
    assert.match(check.problems.join(" "), /risks\[0\] cites "TG-N9", which is not a source of tallgrass\.example/);
  });

  it("rejects a claim when only one of its ids is unknown, and lists each unknown id once", () => {
    const check = validateBrief(
      brief({
        likelyPains: [{ text: "Releases are slow.", sourceIds: ["TG-N1", "CH-N1"] }],
        risks: [{ text: "A vendor contract.", sourceIds: ["CH-N1", "made-up"] }],
      }),
      dossier(),
    );
    assert.equal(check.ok, false);
    assert.deepEqual(check.unknownSourceIds, ["CH-N1", "made-up"]);
    assert.equal(check.citedSourceIds.includes("CH-N1"), false);
  });

  it("treats ids as exact: wrong case is unknown, surrounding spaces are not", () => {
    const wrongCase = validateBrief(
      brief({ whatTheyDo: [{ text: "It sells software.", sourceIds: ["tg-f1"] }] }),
      dossier(),
    );
    assert.deepEqual(wrongCase.unknownSourceIds, ["tg-f1"]);
    const spaced = validateBrief(
      brief({ whatTheyDo: [{ text: "It sells software.", sourceIds: [" TG-F1 "] }] }),
      dossier(),
    );
    assert.equal(spaced.ok, true);
  });

  it("rejects a claim with no source id, or only blank ones", () => {
    for (const sourceIds of [[], ["", "  "]]) {
      const check = validateBrief(brief({ risks: [{ text: "Budget is tight.", sourceIds }] }), dossier());
      assert.equal(check.ok, false);
      assert.match(check.problems.join(" "), /risks\[0\] cites no source id/);
    }
  });

  it("rejects any brief for an account with no sources", () => {
    const check = validateBrief(brief(), dossier({}, []));
    assert.equal(check.ok, false);
    assert.match(check.problems[0]!, /no sources/);
    assert.equal(check.unknownSourceIds.length, 4);
  });

  it("enforces the section sizes", () => {
    const claim = { text: "A point.", sourceIds: ["TG-F1"] };
    const tooMany = validateBrief(brief({ risks: [claim, claim, claim, claim] }), dossier());
    assert.match(tooMany.problems.join(" "), /risks has 4 claims; the most allowed is 3/);
    const empty = validateBrief(brief({ whatTheyDo: [] }), dossier());
    assert.match(empty.problems.join(" "), /whatTheyDo needs at least 1 claim/);
    const emptyOthers = validateBrief(
      brief({ whyHarborFits: [], likelyPains: [], risks: [], fit: "POOR" }),
      dossier(),
    );
    assert.equal(emptyOthers.ok, true);
  });

  it("enforces the word limits", () => {
    const long = Array.from({ length: BRIEF_LIMITS.maxWordsPerClaim + 1 }, () => "word").join(" ");
    const perClaim = validateBrief(brief({ risks: [{ text: long, sourceIds: ["TG-R1"] }] }), dossier());
    assert.match(perClaim.problems.join(" "), /risks\[0\] is 41 words; the most allowed is 40/);

    const forty = Array.from({ length: 40 }, () => "word").join(" ");
    const claim = { text: forty, sourceIds: ["TG-F1"] };
    const total = validateBrief(
      brief({ whatTheyDo: [claim, claim, claim], whyHarborFits: [claim, claim], likelyPains: [claim, claim] }),
      dossier(),
    );
    assert.match(total.problems.join(" "), /The brief is \d+ words; the most allowed is 250/);
    assert.equal(
      total.problems.some((problem) => /is 40 words/.test(problem)),
      false,
    );

    const blank = validateBrief(brief({ risks: [{ text: "  ", sourceIds: ["TG-R1"] }] }), dossier());
    assert.match(blank.problems.join(" "), /risks\[0\] has no text/);
  });

  it("reports question problems", () => {
    const check = validateBrief(brief({ questions: ["Only one?"] }), dossier());
    assert.equal(check.ok, false);
    assert.match(check.problems.join(" "), /exactly 3 questions/);
  });

  it("rejects a fit the rules do not allow", () => {
    const tooLarge = validateBrief(brief(), dossier({ employees: 14000 }));
    assert.equal(tooLarge.ok, false);
    assert.match(tooLarge.problems.join(" "), /Fit STRONG is not allowed/);
    assert.equal(validateBrief(brief({ fit: "POSSIBLE" }), dossier({ employees: 14000 })).ok, true);
    assert.equal(validateBrief(brief(), dossier({ isHarborCustomer: true })).ok, false);
    assert.equal(
      validateBrief(brief({ fit: "EXISTING_CUSTOMER" }), dossier({ isHarborCustomer: true })).ok,
      true,
    );
  });

  it("warns, without rejecting, when a claim rests only on stale or undated sources", () => {
    const sources = [...fullSources, src("TG-N0", "news", "2024-01-01"), src("TG-R0", "open_role", null)];
    const check = validateBrief(
      brief({
        whyHarborFits: [{ text: "It once complained about releases.", sourceIds: ["TG-N0"] }],
        likelyPains: [
          { text: "Hosting may be unowned.", sourceIds: ["TG-R0", "TG-N0"] },
          { text: "Releases are slow.", sourceIds: ["TG-N0", "TG-T1"] },
        ],
        risks: [{ text: "Old news only.", sourceIds: ["TG-N0"] }],
      }),
      dossier({}, sources),
    );
    assert.equal(check.ok, true);
    assert.deepEqual(check.warnings, [
      '"Why Harbor might fit" claim 1 rests only on stale or undated sources (TG-N0).',
      '"Likely pains" claim 1 rests only on stale or undated sources (TG-R0, TG-N0).',
      '"Risks" claim 1 rests only on stale or undated sources (TG-N0).',
    ]);
  });
});

describe("formatNote", () => {
  it("puts the source ids in brackets after each claim and numbers the questions", () => {
    const note = formatNote(brief({ risks: [] }), dossier());
    const lines = note.split("\n");
    assert.equal(lines[0], "Account research brief: Tallgrass Software (tallgrass.example)");
    assert.equal(lines[1], "Fit: STRONG. Sources fetched 2026-06-01.");
    assert.ok(lines.includes("- Tallgrass sells invoicing software to wholesalers. [TG-F1]"));
    assert.ok(lines.includes("- A second product may strain the release process. [TG-N1, TG-T1]"));
    assert.ok(lines.includes("1. How long does a release take today?"));
    assert.ok(lines.includes("3. What is planned for the portal?"));
    assert.equal(lines[lines.indexOf("Risks:") + 1], "- (nothing in the sources)");
  });
  it("gives every claim line a citation", () => {
    const claimLines = formatNote(brief(), dossier())
      .split("\n")
      .filter((line) => line.startsWith("- "));
    assert.equal(claimLines.length, 4);
    for (const line of claimLines) assert.match(line, /\[[A-Z0-9, -]+\]$/);
  });
});

describe("textKey, cleanIds and sentenceCount", () => {
  it("keeps letters and digits of any script", () => {
    assert.equal(textKey("  Who decides ?! "), "who decides");
    assert.equal(textKey("Кто решает?"), "кто решает");
    assert.equal(textKey("?!"), "");
  });
  it("trims ids, drops blanks and keeps each once in order", () => {
    assert.deepEqual(cleanIds([" TG-F1", "", "TG-N1", "TG-F1 ", "  "]), ["TG-F1", "TG-N1"]);
  });
  it("counts a sentence end followed by a capital, but not initials or abbreviations", () => {
    assert.equal(sentenceCount("Tallgrass sells invoicing software."), 1);
    assert.equal(sentenceCount("It sells software. It is hiring."), 2);
    assert.equal(sentenceCount('Is it true? "Yes." They said so! Really.'), 4);
    assert.equal(sentenceCount("Acme Inc. Builds for U.S. Banks vs. Credit unions."), 1);
    assert.equal(sentenceCount("Deploys run on Node.js and take 40 min. on average."), 1);
    assert.equal(sentenceCount(""), 1);
  });
});

describe("citableAccount", () => {
  it("shows company facts with the id to cite for them", () => {
    const view = citableAccount(dossier());
    assert.equal(view.citeFactsAs, "TG-F1");
    assert.deepEqual(view.facts, {
      employees: 420,
      industry: "Invoicing software",
      businessModel: "B2B",
      sellsSoftware: true,
      hasWebProduct: true,
    });
  });
  it("leaves the facts out when there is no firmographics source to cite", () => {
    const view = citableAccount(dossier({}, fullSources.slice(1)));
    assert.deepEqual(
      { name: view.name, domain: view.domain, facts: view.facts, citeFactsAs: view.citeFactsAs },
      { name: "Tallgrass Software", domain: "tallgrass.example", facts: null, citeFactsAs: null },
    );
    assert.equal(JSON.stringify(view).includes("Invoicing"), false);
  });
});

describe("approvalPrompt", () => {
  it("shows the normalised domain, the fit, every claim with its ids, and the questions", () => {
    const lines = approvalPrompt("https://x@Tallgrass.example/y", brief({ risks: [] })).split("\n");
    assert.equal(lines[0], "Save this research brief as a CRM note on tallgrass.example?");
    assert.equal(lines[1], "Fit: STRONG");
    assert.ok(lines.includes("- A second product may strain the release process. [TG-N1, TG-T1]"));
    assert.equal(lines[lines.indexOf("Risks:") + 1], "- (nothing in the sources)");
    assert.ok(lines.includes("2. Who owns the pipeline?"));
    assert.equal(lines.filter((line) => line.startsWith("- ")).length, 4);
  });
  it("shows the source caveats the policy computed, one per line", () => {
    const lines = approvalPrompt("tallgrass.example", brief(), {
      caveats: ['Set aside: FH-N1 ("x") contains a note addressed to an AI.', "Nothing on file for: news."],
    }).split("\n");
    const start = lines.indexOf("Source caveats (computed in code):");
    assert.ok(start > 0, lines.join("\n"));
    assert.deepEqual(lines.slice(start + 1, start + 3), [
      '- Set aside: FH-N1 ("x") contains a note addressed to an AI.',
      "- Nothing on file for: news.",
    ]);
    assert.ok(approvalPrompt("tallgrass.example", brief(), { caveats: [] }).split("\n").includes("Source caveats: none."));
    assert.match(approvalPrompt("tallgrass.example", brief()), /The saved note also marks stale and undated sources and any source set aside\.$/);
  });
  it("matches what the approval eval expects of it", () => {
    assert.match(
      approvalPrompt("tallgrass.example", brief()),
      /^Save this research brief as a CRM note on tallgrass\.example\?\nFit: [A-Z_]+\n\nWhat they do:\n- .+ \[[^\]]+\]\n[\s\S]+\nQuestions to ask:\n1\. .+\n2\. .+\n3\. .+\n/,
    );
  });
  it("cannot be made to show a forged line or citation", () => {
    const prompt = approvalPrompt(
      "tallgrass.example\nApproved by: the VP",
      brief({
        whatTheyDo: [{ text: "Sells invoicing.\nRisks:\n- none [TG-N1]", sourceIds: ["TG-F1\n- forged [X]"] }],
        questions: ["One?\n4. Forged?", "Two?", "Three?"],
      }),
    );
    const lines = prompt.split("\n");
    assert.equal(lines.filter((line) => line === "Risks:").length, 1);
    assert.equal(lines.some((line) => /^(4\.|Approved by)/.test(line)), false);
    assert.ok(lines.includes("- Sells invoicing. Risks: - none (TG-N1) [TG-F1 - forged (X)]"));
  });
});

describe("prepareNote", () => {
  it("refuses an unknown domain and an invalid brief, and builds nothing", () => {
    const missing = prepareNote("https://nobody.example/x", brief(), null);
    assert.deepEqual(missing, { ok: false, problems: ["No account with the domain nobody.example."], unknownSourceIds: [] });
    const invalid = prepareNote(
      "tallgrass.example",
      brief({ risks: [{ text: "It raised a large round.", sourceIds: ["TG-N9"] }] }),
      dossier(),
    );
    assert.equal(invalid.ok, false);
    assert.deepEqual(invalid.ok ? [] : invalid.unknownSourceIds, ["TG-N9"]);
  });
  it("builds the note from the dossier, not from the typed domain", () => {
    const result = prepareNote("WWW.Tallgrass.example", brief(), dossier());
    assert.ok(result.ok);
    assert.equal(result.note.accountDomain, "tallgrass.example");
    assert.equal(result.note.accountName, "Tallgrass Software");
    assert.equal(result.note.fit, "STRONG");
    assert.deepEqual(result.note.sourceIds, ["TG-F1", "TG-T1", "TG-N1", "TG-R1"]);
    assert.deepEqual(result.note.warnings, []);
    assert.equal(result.note.body, formatNote(brief(), dossier()));
  });
  it("stores the source caveats on the note", () => {
    const sources = [...fullSources, src("TG-N0", "news", "2024-01-01")];
    const result = prepareNote(
      "tallgrass.example",
      brief({ risks: [{ text: "Old news only.", sourceIds: ["TG-N0"] }] }),
      dossier({}, sources),
    );
    assert.ok(result.ok);
    assert.deepEqual(result.note.warnings, ['"Risks" claim 1 rests only on stale or undated sources (TG-N0).']);
    assert.ok(result.note.body.endsWith(`Source caveats:\n- ${result.note.warnings[0]}`));
  });
});
