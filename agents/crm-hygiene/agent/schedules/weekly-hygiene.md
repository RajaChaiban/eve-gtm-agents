---
cron: "0 7 * * 1"
timezone: "UTC"
---

Run the weekly CRM clean-up review.

1. Call `scan_crm`.
2. For every duplicate pair without a `recordedDecision`, call `record_merge_decision`.
3. Call `file_weekly_summary` once.

No person is attached to this run, so the write tools are refused in code. A
person applies the recorded decisions later in their own session.
