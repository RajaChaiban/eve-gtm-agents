// Helpers shared by the eval files. Not an eval: the name does not end in .eval.ts.
// The domains match the invented fixture data in agent/lib/fixtures.ts.

/** The message a rep (or a calendar hook) would send before a call. */
export function researchRequest(account: string): string {
  return `I have a first call with ${account} tomorrow. Write the account research brief.`;
}

export const goodFitDomain = "tallgrass.example";
export const tooLargeDomain = "meridianfreight.example";
export const customerDomain = "brightwell.example";
export const competitorDomain = "corvidhealth.example";
