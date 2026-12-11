---
cron: "0 7 * * *"
timezone: "UTC"
---

Run the daily champion check. Call `check_champions` with no input and handle every change it returns.

This is a scheduled run: nobody is present to approve anything, and a tool that needs approval
would fail the run. So do not call `post_alert` or `send_outreach_email`. For each change, call
`record_assessment`, then save the alert (and the email draft when the action is OUTREACH) with
`queue_for_review`. If there are no changes, say so and stop.
