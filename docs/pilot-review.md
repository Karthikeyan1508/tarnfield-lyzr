# Tarnfield pilot review

See the [verified pilot review record](pilot-review-record.md) for the Gmail test cases, the approved but unsent Birchway draft, Cedar’s review and the offline recovery results.

**Use synthetic records only.** The walk-through takes about eight minutes. Use the shared originals for inspection. Reserve saves, approvals, live agent runs and underwriting actions for an isolated test environment. A view selection never increases a staff member’s underlying authority.

## What to demonstrate

| Time | Action | What the reviewer should see |
| --- | --- | --- |
| 0–1 min | Open Operations, then open IN-1 from the inbox. | The counts come from stored submissions. Check the case identity, review version and assigned owner before acting. |
| 1–3 min | Open Birchway Office Supply, TF-1047. Compare the application with the schedule and inspect the three agent results. | The application says $8,400,000. The workbook totals $10,800,000. Both sources need attention. Until reconciliation the case stays on hold. |
| 3–4 min | Open Cedar Books LLC, IN-2, TF-1043. | The $10,000,000 totals agree. Zero reported claims is an observed value. Confirm that a missing report would have a different outcome. The agents cannot make an underwriting decision. |
| 4–5 min | Use Broker mail → Import email and inspect each sample from public/demo/mail. Close the dialog after each. | The broker and one case reference match. Birchway has a text confirmation and Cedar has a replacement loss report. Inspection makes no mailbox entry. |
| 5–6 min | Open the history on the labelled referral copies. | Review the human referral reason, assignment, senior reviewer and resolution. Check the quote on the Birchway copy and decline on the Cedar copy. The originals retain their own review history. |
| 6–7 min | Open the workflow monitor and the case report. | Trace the source, validation and review history. A delayed job can wait without a duplicate launch. |
| 7–8 min | In the administrator view, open Staff administration → Access history. | Review staff changes, session controls, request limits and the current scanner configuration. Administrator rights alone confer no underwriting authority. |

## Checks on disposable copies

1. Start with fresh synthetic packets. Inspect the agent citations against original files. Confirm the broker draft contains no decision. Approve it and verify that the additional pilot outbox action records the exact approved text once. Confirm that no external email is delivered.
2. Import the Birchway confirmation. Verify the source independently, enter the verification reason and preview. Expect $10,800,000 to require senior review under the pilot guide. Saving adds a revision with no automatic decision. An old approval must be unusable. Try the same receipt again and expect no second revision.
3. Repeat with Cedar’s new loss report. Verify zero claims and the issue date. If the report is outside the permitted freshness period, expect a hold. Retry a reply with the wrong sender or multiple references and expect rejection.
4. Test a scanned PDF in New submission. On-device recognition can aid reading. Reviewers must obtain a readable corrected source before treating the fields as verified.
5. Exercise quote, decline, referral, assignment and senior resolution only on independent labelled copies. Include a pending referral whose loss evidence expired. Verify that refreshed evidence preserves earlier history without granting additional authority.

## Release and recovery

- Before release, run the documented release and browser checks. Record the Git revision, environment, test results and any exceptions. Use the same guide version in the app and database.
- After deployment, run the hosted smoke check. Verify both originals by inspection and check the monitor. If a release fails, restore the last known-good application version and investigate. Preserve append-only records and private files.
- The automated restore drill uses a disposable PostgreSQL-compatible database snapshot and a separate in-memory file copy. The [local pilot recovery drill](../README.md#local-recovery-drill-for-synthetic-cases) can also verify an encrypted copy of the configured synthetic inbox offline. Before real use, establish independent backups of the database and private objects and agree on recovery time and acceptable data loss. Restore to a separate environment with outbound email and agent automation disabled. Verify evidence digests against restored files, compare history, review counts, approvals and decisions against the backup inventory, and invalidate restored sessions before any cutover. Never rehearse by overwriting production.
- Use the inventory check to review the oldest case and email, evidence volume and audit counts. Review staff history separately. Record the data owner, approved retention period, hold exceptions and deletion process for each category before enabling disposal. No deletion schedule has been assumed.

## Decisions before live use

| Owner | Confirmation needed | Status |
| --- | --- | --- |
| Underwriting lead | Approved guide, limits, referral exceptions and evidence freshness | Pending |
| Pilot reviewers | Complete both journeys, record usability issues and sign off | Pending |
| Mail owner | Read-only test inbox and sender verified. Keep delivery disabled unless separately authorized and tested | Pending |
| Operations | Always-on compute, scanner maintenance, independent recovery drill, monitoring and identity controls | Pending |
| Data owner | Retention, access review and disposal rules | Pending |

Record reviewer name, date, revision tested, observed outcome and follow-up for each sign-off. A passing automated test does not constitute reviewer acceptance.
