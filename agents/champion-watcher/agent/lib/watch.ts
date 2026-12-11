// The check itself: read champions, compare, look up the new company, and
// leave out changes that were already handled. All data comes in through the
// provider and the `handled` argument, so this runs in unit tests as is.

import type { ChampionDataProvider } from "./providers.ts";
import { buildChangeReport, compareEmployment, isReportable } from "./rules.ts";
import type { ChangeReport, DomainAliases } from "./rules.ts";
import type { ReviewItem } from "./store.ts";
import type { Champion, ChangeKind, Comparison, RunMode } from "./types.ts";

export interface Inspection {
  comparison: Comparison;
  /** Set when the comparison is MOVED, LEFT_UNKNOWN or PROMOTED. */
  report: ChangeReport | null;
}

export async function inspectChampion(
  provider: ChampionDataProvider,
  champion: Champion,
  aliases: DomainAliases,
): Promise<Inspection> {
  const employment = await provider.currentEmployment(champion.id);
  const comparison = compareEmployment(champion, employment, aliases);
  if (employment === null || !isReportable(comparison)) return { comparison, report: null };
  let lookup = null;
  if (comparison === "MOVED" && employment.company !== null) {
    const domain = employment.company.domain;
    lookup = { profile: await provider.companyProfile(domain), account: await provider.crmAccount(domain) };
  }
  return { comparison, report: buildChangeReport(champion, employment, comparison, lookup, aliases) };
}

/** What earlier runs already did, so one change is not alerted or queued twice. */
export interface Handled {
  /** Change keys with an alert in the outbox. */
  alertedKeys: ReadonlySet<string>;
  /** Review-queue items, by change key. */
  queued: ReadonlyMap<string, ReviewItem>;
}

export const NOTHING_HANDLED: Handled = { alertedKeys: new Set(), queued: new Map() };

export type SkipReason =
  | "TITLE_CHANGED"
  | "NOT_FOUND"
  | "STALE_SOURCE"
  | "NO_COMPANY_DOMAIN"
  | "DUPLICATE_ID"
  | "ALREADY_ALERTED"
  | "ALREADY_QUEUED";

export interface Skipped {
  championId: string;
  name: string;
  reason: SkipReason;
  detail: string;
}

export interface ChangeWithDraft extends ChangeReport {
  /** A draft an earlier scheduled run saved for this change, if any. */
  queuedDraft: Pick<ReviewItem, "alertText" | "email" | "queuedAt"> | null;
}

export interface CheckResult {
  mode: RunMode;
  /** Set when a champion id was asked for and is not on file. */
  problem: string | null;
  championsChecked: number;
  unchangedCount: number;
  /** Changes to act on now. */
  changes: ChangeWithDraft[];
  /** Champions that need no action, and why. Unchanged ones are only counted. */
  skipped: Skipped[];
}

const SKIP_DETAIL: Record<SkipReason, string> = {
  TITLE_CHANGED: "Title changed at the same company, but it is not a promotion. Not reported.",
  NOT_FOUND: "The employment source has no entry for this person. Nothing can be concluded.",
  STALE_SOURCE:
    "The source's observation is older than the last check of the record on file, or a date cannot be read. Not reported.",
  NO_COMPANY_DOMAIN: "An employer is listed without a domain, so it cannot be compared. Not reported.",
  DUPLICATE_ID: "The provider listed this champion id more than once; only the first entry was checked.",
  ALREADY_ALERTED: "An alert for this exact change is already in the outbox.",
  ALREADY_QUEUED: "A draft for this exact change is already in the review queue.",
};

export async function runCheck(
  provider: ChampionDataProvider,
  options: { mode: RunMode; handled?: Handled; championId?: string },
): Promise<CheckResult> {
  const handled = options.handled ?? NOTHING_HANDLED;
  const result: CheckResult = {
    mode: options.mode,
    problem: null,
    championsChecked: 0,
    unchangedCount: 0,
    changes: [],
    skipped: [],
  };

  let champions = await provider.listChampions();
  if (options.championId !== undefined) {
    const wanted = options.championId.trim().toLowerCase();
    champions = champions.filter((champion) => champion.id.toLowerCase() === wanted);
    if (champions.length === 0) {
      result.problem = `No champion with id "${options.championId}" is on file.`;
      return result;
    }
  }

  const aliases = await provider.domainAliases();
  const seen = new Set<string>();
  for (const champion of champions) {
    const skip = (reason: SkipReason) =>
      result.skipped.push({ championId: champion.id, name: champion.name, reason, detail: SKIP_DETAIL[reason] });
    const id = champion.id.trim().toLowerCase();
    if (seen.has(id)) {
      skip("DUPLICATE_ID");
      continue;
    }
    seen.add(id);
    result.championsChecked += 1;
    const { comparison, report } = await inspectChampion(provider, champion, aliases);

    if (comparison === "UNCHANGED") result.unchangedCount += 1;
    else if (report === null) skip(comparison as Exclude<Comparison, "UNCHANGED" | ChangeKind>);
    else if (handled.alertedKeys.has(report.changeKey)) skip("ALREADY_ALERTED");
    else {
      const queued = handled.queued.get(report.changeKey) ?? null;
      // A scheduled run only adds new drafts; a person works through the queue interactively.
      if (queued !== null && options.mode === "scheduled") skip("ALREADY_QUEUED");
      else {
        result.changes.push({
          ...report,
          queuedDraft:
            queued === null
              ? null
              : { alertText: queued.alertText, email: queued.email, queuedAt: queued.queuedAt },
        });
      }
    }
  }
  return result;
}

export type ChangeLookup = { ok: true; report: ChangeReport } | { ok: false; problem: string };

/** Re-derive the change for one champion. Tools call this to check the model's input against the data. */
export async function findChange(provider: ChampionDataProvider, championId: string): Promise<ChangeLookup> {
  const wanted = championId.trim().toLowerCase();
  const champion = (await provider.listChampions()).find((entry) => entry.id.toLowerCase() === wanted);
  if (champion === undefined) return { ok: false, problem: `No champion with id "${championId}" is on file.` };
  const { comparison, report } = await inspectChampion(provider, champion, await provider.domainAliases());
  if (report === null) {
    return { ok: false, problem: `${champion.id} has no reportable change (comparison: ${comparison}).` };
  }
  return { ok: true, report };
}
