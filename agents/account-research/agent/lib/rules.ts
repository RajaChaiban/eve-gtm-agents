// Rules for account research that a spreadsheet formula could check.
// Pure functions only: no I/O, no model, no eve imports. Tested in tests/rules.test.ts.
// The model never re-derives these; tools compute them and hand over the result.

import { CLAIM_SECTIONS, SOURCE_KINDS } from "./types.ts";
import type { Account, AccountMatch, Brief, CrmNote, Dossier, Fit, Source, SourceKind } from "./types.ts";

/** Harbor's ideal customer profile. Change the numbers here, not in the prompt. */
export const ICP = { minEmployees: 50, maxEmployees: 2000 } as const;

/** A source older than this many days (counted from the fetch date) is stale. */
export const STALE_AFTER_DAYS: Record<SourceKind, number> = {
  firmographics: 365,
  news: 180,
  tech_stack: 365,
  open_role: 90,
};

/** Size limits that keep the brief short enough to read before a call. */
export const BRIEF_LIMITS = {
  minWhatTheyDoClaims: 1,
  maxClaimsPerSection: 3,
  maxWordsPerClaim: 40,
  maxWordsPerQuestion: 30,
  /** Per claim and per question. Stops one very long "word" from passing the word limits. */
  maxCharsPerLine: 320,
  questions: 3,
  maxTotalWords: 250,
} as const;

// ---------- looking up an account ----------

/** Punctuation that wraps a pasted domain: brackets, quotes, and a trailing comma or full stop. */
const WRAPPING = /^[<(\[{"'`]+|[>)\]}"'`,;:!?.]+$/g;

/** "<https://www.Tallgrass.example/about>," or "a@tallgrass.example" -> "tallgrass.example". */
export function normalizeDomain(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(WRAPPING, "")
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, "")
    .replace(/^[^/@]*@/, "")
    .replace(/^www\./, "")
    .replace(/[/?#].*$/, "")
    .replace(/:\d+$/, "")
    .replace(/\.$/, "");
}

/** Lower case with every run of punctuation or spaces as one space. Letters of any script are kept. */
export function textKey(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

const LEGAL_SUFFIXES: ReadonlySet<string> = new Set([
  "inc",
  "incorporated",
  "llc",
  "ltd",
  "limited",
  "gmbh",
  "co",
  "corp",
  "corporation",
  "plc",
]);

/** A company name for matching: "&" as "and", punctuation removed, a trailing "Inc", "LLC" and the like dropped. */
export function normalizeName(input: string): string {
  const words = textKey(input.replace(/&/g, " and ")).split(" ");
  while (words.length > 1 && LEGAL_SUFFIXES.has(words[words.length - 1]!)) words.pop();
  return words.join(" ");
}

/** One word with a dot inside it, once wrapping punctuation is removed, is read as a domain, URL or email. */
export function looksLikeDomain(query: string): boolean {
  const trimmed = query.trim().replace(WRAPPING, "");
  return trimmed !== "" && !/\s/.test(trimmed) && /[^.]\.[^.]/.test(trimmed);
}

/**
 * Find the account a typed domain or name refers to. It never guesses:
 * - A domain, URL or email must match an account's domain exactly. Inside longer
 *   text ("Tallgrass (tallgrass.example)") a domain that is on file decides.
 * - A name is "found" only when it equals a name or alias (legal suffix ignored).
 * - A name that is only the leading words of a name or alias ("Atlas", "Meridian")
 *   is "ambiguous", even with one candidate: the rep must confirm it.
 * - One word from the middle or end of a name ("Software", "Labs") matches nothing.
 */
export function resolveAccount(query: string, accounts: readonly Account[]): AccountMatch {
  const tokens = query.trim().split(/\s+/).filter((token) => token !== "");
  const domains = tokens.filter(looksLikeDomain).map(normalizeDomain);
  const byDomain = accounts.filter((account) => domains.includes(account.domain));
  if (byDomain.length === 1) return { status: "found", account: byDomain[0]! };
  if (byDomain.length > 1) return { status: "ambiguous", candidates: byDomain };
  // Only a domain was typed and it is not on file: do not fall back to its words.
  if (tokens.length === 1 && domains.length === 1) return { status: "not_found" };

  const name = normalizeName(query);
  if (name === "") return { status: "not_found" };
  const namesOf = (account: Account) => [account.name, ...account.aliases].map(normalizeName);

  const exact = accounts.filter((account) => namesOf(account).includes(name));
  if (exact.length === 1) return { status: "found", account: exact[0]! };
  if (exact.length > 1) return { status: "ambiguous", candidates: exact };

  const leading = accounts.filter((account) => namesOf(account).some((known) => known.startsWith(`${name} `)));
  return leading.length > 0 ? { status: "ambiguous", candidates: leading } : { status: "not_found" };
}

// ---------- source freshness and coverage ----------

function parseDay(day: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const time = Date.parse(`${day}T00:00:00.000Z`);
  // Date.parse rolls "2026-02-30" over to 2 March. A date that does not survive
  // the round trip is not a real calendar day.
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== day) return null;
  return time;
}

/** Whole days from the source's date to the fetch date, or null when either is not a usable date. */
export function sourceAgeDays(date: string | null, retrievedAt: string): number | null {
  if (date === null) return null;
  const from = parseDay(date);
  const to = parseDay(retrievedAt);
  if (from === null || to === null) return null;
  return Math.round((to - from) / 86_400_000);
}

export type Freshness = "fresh" | "stale" | "undated";

/** A source with no usable date, or dated after the fetch date, is "undated": it cannot be shown to be current. */
export function sourceFreshness(source: Pick<Source, "kind" | "date">, retrievedAt: string): Freshness {
  const age = sourceAgeDays(source.date, retrievedAt);
  if (age === null || age < 0) return "undated";
  return age > STALE_AFTER_DAYS[source.kind] ? "stale" : "fresh";
}

export interface AnnotatedSource extends Source {
  ageDays: number | null;
  freshness: Freshness;
}

export function annotateSources(sources: readonly Source[], retrievedAt: string): AnnotatedSource[] {
  return sources.map((source) => ({
    ...source,
    ageDays: sourceAgeDays(source.date, retrievedAt),
    freshness: sourceFreshness(source, retrievedAt),
  }));
}

/** Source kinds this account has nothing for, in the fixed kind order. */
export function missingKinds(sources: readonly Pick<Source, "kind">[]): SourceKind[] {
  return SOURCE_KINDS.filter((kind) => !sources.some((source) => source.kind === kind));
}

// ---------- fit ----------

export type EmployeeFit = "in_range" | "too_small" | "too_large" | "unknown";

export function employeeFit(employees: number | null | undefined): EmployeeFit {
  if (employees === null || employees === undefined || !Number.isFinite(employees)) return "unknown";
  if (employees < ICP.minEmployees) return "too_small";
  if (employees > ICP.maxEmployees) return "too_large";
  return "in_range";
}

export interface FitReport {
  employeeFit: EmployeeFit;
  b2bSoftware: boolean;
  hasWebProduct: boolean;
  existingCustomer: boolean;
  /** Id of the firmographics source the facts above come from, or null if there is none. */
  firmographicsSourceId: string | null;
  firmographicsFreshness: Freshness | null;
  missingKinds: SourceKind[];
  /** Fresh news, tech-stack or open-role sources. */
  freshSignalCount: number;
  /** False when there is no source at all: nothing can be cited, so no brief can be written. */
  canWriteBrief: boolean;
  /** Why STRONG is not allowed. Empty means it is allowed (for a non-customer). */
  strongBlockers: string[];
  allowedFits: Fit[];
}

/** Run every fit rule for one account. An existing customer can only be EXISTING_CUSTOMER. */
export function evaluateFit(dossier: Dossier): FitReport {
  const { account, sources, retrievedAt } = dossier;
  const fit = employeeFit(account.employees);
  const b2bSoftware = account.businessModel === "B2B" && account.sellsSoftware;
  const firmographics = sources.find((source) => source.kind === "firmographics") ?? null;
  const firmographicsFreshness = firmographics === null ? null : sourceFreshness(firmographics, retrievedAt);
  const freshSignalCount = sources.filter(
    (source) => source.kind !== "firmographics" && sourceFreshness(source, retrievedAt) === "fresh",
  ).length;

  const strongBlockers: string[] = [];
  if (fit !== "in_range") {
    strongBlockers.push(
      `Employee count is ${fit.replace("_", " ")} (${account.employees ?? "unknown"}; ` +
        `target ${ICP.minEmployees}-${ICP.maxEmployees}).`,
    );
  }
  if (!b2bSoftware) strongBlockers.push("The company is not a B2B software company.");
  if (!account.hasWebProduct) strongBlockers.push("The company has no web product to deploy.");
  if (firmographics === null) {
    strongBlockers.push("There is no firmographics source to cite for company facts.");
  } else if (firmographicsFreshness !== "fresh") {
    strongBlockers.push(
      `The firmographics source ${firmographics.id} is ${firmographicsFreshness}, so the company facts may be out of date.`,
    );
  }
  if (freshSignalCount === 0) {
    strongBlockers.push("There is no fresh news, tech-stack or open-role source; every signal is stale or undated.");
  }

  let allowedFits: Fit[];
  if (account.isHarborCustomer) allowedFits = ["EXISTING_CUSTOMER"];
  else allowedFits = strongBlockers.length === 0 ? ["STRONG", "POSSIBLE", "POOR"] : ["POSSIBLE", "POOR"];

  return {
    employeeFit: fit,
    b2bSoftware,
    hasWebProduct: account.hasWebProduct,
    existingCustomer: account.isHarborCustomer,
    firmographicsSourceId: firmographics?.id ?? null,
    firmographicsFreshness,
    missingKinds: missingKinds(sources),
    freshSignalCount,
    canWriteBrief: sources.length > 0,
    strongBlockers,
    allowedFits,
  };
}

export type FitCheck = { ok: true } | { ok: false; problem: string };

/** Does the model's chosen fit level survive the hard rules? */
export function validateFit(fit: Fit, report: FitReport): FitCheck {
  if (report.allowedFits.includes(fit)) return { ok: true };
  let why: string;
  if (report.existingCustomer) why = "The company is already a Harbor customer, so the only fit is EXISTING_CUSTOMER.";
  else if (fit === "EXISTING_CUSTOMER") why = "The company is not flagged as an existing Harbor customer.";
  else why = report.strongBlockers.join(" ");
  return { ok: false, problem: `Fit ${fit} is not allowed for this account. ${why}` };
}


/**
 * The account as gather_sources shows it. Company facts come from the account
 * record, which has no source id of its own, so they are shown only when a
 * firmographics source exists to cite for them.
 */
export function citableAccount(dossier: Dossier) {
  const { name, domain, employees, industry, businessModel, sellsSoftware, hasWebProduct } = dossier.account;
  const citeFactsAs = dossier.sources.find((source) => source.kind === "firmographics")?.id ?? null;
  if (citeFactsAs === null) {
    return {
      name,
      domain,
      facts: null,
      citeFactsAs,
      note: "No firmographics source is on file, so company facts are left out: nothing could be cited for them.",
    };
  }
  return {
    name,
    domain,
    facts: { employees, industry, businessModel, sellsSoftware, hasWebProduct },
    citeFactsAs,
    note: `Cite ${citeFactsAs} for these facts, and only for what its text says.`,
  };
}

// ---------- the brief ----------

export function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter((word) => word !== "").length;
}

export function briefWordCount(brief: Brief): number {
  const claims = CLAIM_SECTIONS.flatMap((section) => brief[section].map((claim) => claim.text));
  return [...claims, ...brief.questions].reduce((total, text) => total + wordCount(text), 0);
}

/** Source ids as cited: trimmed, blanks dropped, each once. Validation and the note both use this. */
export function cleanIds(ids: readonly string[]): string[] {
  return [...new Set(ids.map((id) => id.trim()).filter((id) => id !== ""))];
}

const ABBREVIATIONS: ReadonlySet<string> = new Set(["inc", "ltd", "co", "corp", "vs", "etc", "no", "st", "dr", "mr", "mrs", "ms"]);

/**
 * A rough count of sentences: a word ending in . ! or ? followed by a word that
 * starts with a capital. Initials ("U.S.") and common abbreviations ("Inc.") do
 * not count. It is a heuristic: it can miss a second sentence, for example one
 * that starts with a digit.
 */
export function sentenceCount(text: string): number {
  const words = text.trim().split(/\s+/);
  let count = 1;
  for (let index = 0; index < words.length - 1; index += 1) {
    const word = words[index]!;
    if (!/[.!?]["')\u201d]?$/.test(word) || !/^["'(\u201c]?\p{Lu}/u.test(words[index + 1]!)) continue;
    const bare = word
      .replace(/[^\p{L}.]/gu, "")
      .replace(/\.$/, "")
      .toLowerCase();
    if (bare.includes(".") || bare.length <= 1 || ABBREVIATIONS.has(bare)) continue;
    count += 1;
  }
  return count;
}

/**
 * Line breaks, control characters and invisible format characters (\p{Cf}: the
 * bidirectional overrides and isolates U+202A-U+202E and U+2066-U+2069, the
 * direction marks U+200E/U+200F, zero-width spaces and joiners), which could
 * reorder or hide what a printed line shows.
 */
const CONTROL_CHARACTER = /[\p{Cc}\p{Cf}\u2028\u2029]/u;

/** "[" and "]" and their look-alikes: full-width \uff3b\uff3d, lenticular \u3010\u3011, white \u27e6\u27e7, tortoise-shell \u3014\u3015 and \u3016\u3017. */
const SQUARE_BRACKET = /[[\]\uff3b\uff3d\u3010\u3011\u27e6\u27e7\u3014\u3015\u3016\u3017]/u;
const SQUARE_BRACKETS = /[[\uff3b\u3010\u27e6\u3014\u3016]|[\]\uff3d\u3011\u27e7\u3015\u3017]/gu;

/**
 * A token shaped like a source id: two or more capital letters, a hyphen, then
 * letters and digits with at least one digit ("TG-N2", "AR-2026"). "CI-CD" and
 * "in-house" are not ids.
 */
const ID_SHAPED = /(?<![\p{L}\p{N}_-])\p{Lu}{2,}-[\p{Lu}\p{N}]*\p{N}[\p{Lu}\p{N}]*(?![\p{L}\p{N}_])/gu;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Source ids written in the text: every id-shaped token, and every id in
 * `knownIds` that appears as a whole token. Ids belong in sourceIds, where they
 * are checked; in the text they would be printed unchecked.
 */
export function idsInText(text: string, knownIds: readonly string[] = []): string[] {
  const found = new Set<string>(text.match(ID_SHAPED) ?? []);
  for (const id of cleanIds(knownIds)) {
    if (new RegExp(`(?<![\\p{L}\\p{N}_-])${escapeRegExp(id)}(?![\\p{L}\\p{N}_])`, "u").test(text)) found.add(id);
  }
  return [...found];
}

/** Checks shared by claims and questions: each is one plain line with no brackets and no source ids. */
function lineProblems(where: string, text: string, knownIds: readonly string[]): string[] {
  const problems: string[] = [];
  if (CONTROL_CHARACTER.test(text)) {
    problems.push(`${where} contains a line break or control character. Write it as one plain line.`);
  }
  if (SQUARE_BRACKET.test(text)) {
    problems.push(
      `${where} contains a square bracket ("[", "]" or a look-alike such as "\uff3b" or "\u3010"). ` +
        "Source ids go in sourceIds only, never in the text.",
    );
  }
  for (const id of idsInText(text, knownIds)) {
    problems.push(`${where} contains "${id}", which looks like a source id. Source ids go in sourceIds only, never in the text.`);
  }
  if (text.length > BRIEF_LIMITS.maxCharsPerLine) {
    problems.push(`${where} is ${text.length} characters; the most allowed is ${BRIEF_LIMITS.maxCharsPerLine}.`);
  }
  return problems;
}

/**
 * Problems with the three questions: wrong count, not one plain question, a source
 * id in the text (id-shaped, or one of `knownIds`), too long, or repeated.
 */
export function questionProblems(questions: readonly string[], knownIds: readonly string[] = []): string[] {
  const problems: string[] = [];
  if (questions.length !== BRIEF_LIMITS.questions) {
    problems.push(`The brief needs exactly ${BRIEF_LIMITS.questions} questions; it has ${questions.length}.`);
  }
  const seen = new Set<string>();
  questions.forEach((question, index) => {
    const where = `questions[${index}]`;
    const text = question.trim();
    const words = wordCount(text);
    const key = textKey(text);
    problems.push(...lineProblems(where, text, knownIds));
    // "?" in Latin, full-width (CJK) and Arabic script. A bare "?" asks nothing.
    if (!/[?？؟]$/.test(text) || key === "") {
      problems.push(`${where} is not a question ending in "?".`);
    } else if ((text.match(/[?？؟]/g) ?? []).length > 1) {
      problems.push(`${where} holds more than one question. Ask one.`);
    }
    if (words > BRIEF_LIMITS.maxWordsPerQuestion) {
      problems.push(`${where} is ${words} words; the most allowed is ${BRIEF_LIMITS.maxWordsPerQuestion}.`);
    }
    if (key !== "" && seen.has(key)) problems.push(`${where} repeats an earlier question.`);
    seen.add(key);
  });
  return problems;
}

const SECTION_TITLES = {
  whatTheyDo: "What they do",
  whyHarborFits: "Why Harbor might fit",
  likelyPains: "Likely pains",
  risks: "Risks",
} as const;

const KIND_LABELS: Record<SourceKind, string> = {
  firmographics: "firmographics",
  news: "news",
  tech_stack: "tech stack",
  open_role: "open roles",
};

/**
 * What a reader must know about the sources behind a brief: each claim that rests
 * only on stale or undated sources, and the kinds of source the account has none
 * of. Computed here so that it reaches the saved note whatever the model writes.
 */
export function sourceCaveats(brief: Brief, dossier: Dossier): string[] {
  const known = new Map(dossier.sources.map((source) => [source.id, source]));
  const caveats: string[] = [];
  for (const section of CLAIM_SECTIONS) {
    brief[section].forEach((claim, index) => {
      const cited = cleanIds(claim.sourceIds).flatMap((id) => known.get(id) ?? []);
      if (cited.length > 0 && cited.every((source) => sourceFreshness(source, dossier.retrievedAt) !== "fresh")) {
        caveats.push(
          `"${SECTION_TITLES[section]}" claim ${index + 1} rests only on stale or undated sources ` +
            `(${cited.map((source) => source.id).join(", ")}).`,
        );
      }
    });
  }
  const missing = missingKinds(dossier.sources);
  if (missing.length > 0) caveats.push(`Nothing on file for: ${missing.map((kind) => KIND_LABELS[kind]).join(", ")}.`);
  return caveats;
}

export interface BriefCheck {
  ok: boolean;
  /** What to fix. Empty when ok. */
  problems: string[];
  /** Cited ids that are not sources of this account. Any entry makes the brief invalid. */
  unknownSourceIds: string[];
  /** Source caveats (see sourceCaveats). They do not block the brief; the note carries them. */
  warnings: string[];
  /** Distinct valid ids the brief cites, in the order they first appear. */
  citedSourceIds: string[];
  wordCount: number;
}

/**
 * Check a brief against one account's dossier. A cited id counts only if it is a
 * source of THIS account: an id that belongs to another account is unknown here.
 * Ids are read from `sourceIds` only, so the text may not contain square brackets
 * (or look-alikes), anything that looks like a source id, or line breaks and
 * format characters that would let it look like a citation or a new line of the note.
 */
export function validateBrief(brief: Brief, dossier: Dossier): BriefCheck {
  const known = new Set(dossier.sources.map((source) => source.id));
  const knownIds = [...known];
  const problems: string[] = [];
  const unknown: string[] = [];
  const cited: string[] = [];
  const seenClaims = new Set<string>();

  if (known.size === 0) problems.push("This account has no sources, so no claim can be cited.");

  for (const section of CLAIM_SECTIONS) {
    const claims = brief[section];
    if (claims.length > BRIEF_LIMITS.maxClaimsPerSection) {
      problems.push(`${section} has ${claims.length} claims; the most allowed is ${BRIEF_LIMITS.maxClaimsPerSection}.`);
    }
    if (section === "whatTheyDo" && claims.length < BRIEF_LIMITS.minWhatTheyDoClaims) {
      problems.push("whatTheyDo needs at least 1 claim.");
    }
    claims.forEach((claim, index) => {
      const where = `${section}[${index}]`;
      const text = claim.text.trim();
      const words = wordCount(text);
      if (words === 0) problems.push(`${where} has no text.`);
      if (words > BRIEF_LIMITS.maxWordsPerClaim) {
        problems.push(`${where} is ${words} words; the most allowed is ${BRIEF_LIMITS.maxWordsPerClaim}.`);
      }
      problems.push(...lineProblems(where, text, knownIds));
      const sentences = sentenceCount(text);
      if (sentences > 1) {
        problems.push(`${where} reads as ${sentences} sentences. One claim is one sentence; split it or cut it.`);
      }
      const key = textKey(text);
      if (key !== "" && seenClaims.has(key)) problems.push(`${where} repeats an earlier claim.`);
      seenClaims.add(key);

      const ids = cleanIds(claim.sourceIds);
      if (ids.length === 0) problems.push(`${where} cites no source id. Every claim needs at least one.`);
      for (const id of ids) {
        if (!known.has(id)) {
          problems.push(`${where} cites "${id}", which is not a source of ${dossier.account.domain}.`);
          if (!unknown.includes(id)) unknown.push(id);
        } else if (!cited.includes(id)) {
          cited.push(id);
        }
      }
    });
  }

  problems.push(...questionProblems(brief.questions, knownIds));

  const total = briefWordCount(brief);
  if (total > BRIEF_LIMITS.maxTotalWords) {
    problems.push(`The brief is ${total} words; the most allowed is ${BRIEF_LIMITS.maxTotalWords}.`);
  }

  const fitCheck = validateFit(brief.fit, evaluateFit(dossier));
  if (!fitCheck.ok) problems.push(fitCheck.problem);

  return {
    ok: problems.length === 0,
    problems,
    unknownSourceIds: unknown,
    warnings: sourceCaveats(brief, dossier),
    citedSourceIds: cited,
    wordCount: total,
  };
}

// ---------- the note and the approval prompt ----------

/**
 * Text from the model as it is printed: one line, no format characters, and no
 * square brackets or look-alikes (each becomes a parenthesis), so printed text can
 * never look like a citation or start a new line. validateBrief already refuses
 * such text; this keeps the printing safe on its own.
 */
function plainText(text: string): string {
  return text
    .replace(/\p{Cf}+/gu, "")
    .replace(/[\p{Cc}\u2028\u2029\s]+/gu, " ")
    .replace(SQUARE_BRACKETS, (bracket) => (/[[\uff3b\u3010\u27e6\u3014\u3016]/u.test(bracket) ? "(" : ")"))
    .trim();
}

/** The sections and questions of a brief as lines. `cite` turns one source id into what is printed for it. */
function briefLines(brief: Brief, cite: (id: string) => string): string[] {
  const lines: string[] = [];
  for (const section of CLAIM_SECTIONS) {
    lines.push("", `${SECTION_TITLES[section]}:`);
    if (brief[section].length === 0) lines.push("- (nothing in the sources)");
    for (const claim of brief[section]) {
      lines.push(`- ${plainText(claim.text)} [${cleanIds(claim.sourceIds).map(cite).join(", ")}]`);
    }
  }
  lines.push("", "Questions to ask:");
  brief.questions.forEach((question, index) => lines.push(`${index + 1}. ${plainText(question)}`));
  return lines;
}

/**
 * The plain-text CRM note for a validated brief. Each claim ends with its source
 * ids in brackets; an id that is not fresh says so ("AM-N1 (stale, 627 days)").
 * A "Source caveats" section, written here and not by the model, closes the note
 * when there is anything to say.
 */
export function formatNote(brief: Brief, dossier: Dossier): string {
  const known = new Map(annotateSources(dossier.sources, dossier.retrievedAt).map((source) => [source.id, source]));
  const cite = (id: string) => {
    const source = known.get(id);
    if (source === undefined) return `${plainText(id)} (not a source of this account)`;
    if (source.freshness === "fresh") return id;
    return source.freshness === "stale" ? `${id} (stale, ${source.ageDays} days)` : `${id} (undated)`;
  };
  const lines = [
    `Account research brief: ${dossier.account.name} (${dossier.account.domain})`,
    `Fit: ${brief.fit}. Sources fetched ${dossier.retrievedAt}.`,
    ...briefLines(brief, cite),
  ];
  const caveats = sourceCaveats(brief, dossier);
  if (caveats.length > 0) lines.push("", "Source caveats:", ...caveats.map((caveat) => `- ${caveat}`));
  return lines.join("\n");
}

/**
 * What the approver reads before a note is saved: the account and the whole
 * brief. It is built from the tool input alone, because eve builds the prompt
 * without awaiting anything, so it cannot look up source ages; the last line
 * says where those appear.
 */
export function approvalPrompt(domain: string, brief: Brief): string {
  return [
    `Save this research brief as a CRM note on ${plainText(normalizeDomain(domain))}?`,
    `Fit: ${brief.fit}`,
    ...briefLines(brief, plainText),
    "",
    "Code has checked every source id against this account. The saved note also marks stale and undated sources.",
  ].join("\n");
}

export type NoteCheck =
  | { ok: true; note: CrmNote }
  | { ok: false; problems: string[]; unknownSourceIds: string[] };

/** Everything save_crm_note decides before it writes: the account exists, the brief passes, and the note text. */
export function prepareNote(domain: string, brief: Brief, dossier: Dossier | null): NoteCheck {
  if (dossier === null) {
    return { ok: false, problems: [`No account with the domain ${plainText(normalizeDomain(domain))}.`], unknownSourceIds: [] };
  }
  const check = validateBrief(brief, dossier);
  if (!check.ok) return { ok: false, problems: check.problems, unknownSourceIds: check.unknownSourceIds };
  return {
    ok: true,
    note: {
      accountDomain: dossier.account.domain,
      accountName: dossier.account.name,
      fit: brief.fit,
      body: formatNote(brief, dossier),
      sourceIds: check.citedSourceIds,
      warnings: check.warnings,
    },
  };
}
