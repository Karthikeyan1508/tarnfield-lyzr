# Tarnfield pilot review record

**1 January 2027 · Synthetic cases only · Production sign-off pending**

The [hosted inbox](https://tarnfield-lyzr.onrender.com) is ready for a controlled walkthrough. Use named staff accounts. No email delivery, changes to evidence, or decision submissions are needed to demonstrate these cases. The view selector changes the workspace layout without changing the account’s permissions.

## Live review in five minutes

1. Open **Operations**. At verification the ten submissions included three evidence holds, five ready for review, one recorded quote and one decline. No referral was pending. These are pilot counts including test copies.
2. Open **IN-9 · Birchway Office Supply [Gmail test]**. Check revision 1 of TF-761047. The application on page 1 says $8,400,000. The schedule in Locations!F10 says $10,800,000. Leave the $2,400,000 discrepancy open. The loss report shows one claim and $18,000 incurred.
3. Open **Agent → 3 · Broker**, **History** and **Broker mail → Outgoing**. The same property confirmation request was approved once at 19:06 UTC on 1 January. The case report carries the exact text under approved correspondence. It remains unsent. Approval did not change the property value or remove the hold.
4. Open **IN-10 · Cedar Books LLC [Gmail test]** as an underwriter. Check revision 1 of TF-761043. Both sources say $10,000,000, the requested liability limit is $2,000,000 per occurrence, and the report dated 10 December 2026 records zero claims and $0 incurred. The result was standard review with no broker draft and no decision. Check current freshness when reviewing it again.
5. Open **Workflows**. Each Gmail case has one completed execution covering the document read, the underwriting brief and broker correspondence. Compare incurred losses to page 1 of each loss report. Both readings lack an independent structured intake value and remain flagged for review.

## What would change each case

| Case | Required input | Check before recording |
| --- | --- | --- |
| IN-9 | Independent written confirmation or a corrected document from the broker | Match sender and reference. Compare the source to both totals. Record the verification method and preview the new revision. Preserve the prior approval in revision 1. |
| IN-10 | An authorized underwriter’s choice and reason | Recheck freshness, limits, authority and guide exceptions. The reviewer chooses the outcome. Cancel if demonstrating the controls. |

A simulated $10,800,000 confirmation on an isolated copy required senior review and closed the old approval. This is a test scenario only. No replacement evidence was filed in the shared inbox. Do not generate a reply on the broker’s behalf. If the evidence is still absent, keep the hold.

## Verification evidence

| Check | Observed result |
| --- | --- |
| Hosted application | Public page and OCR assets available. Unauthenticated private requests refused. Automated embedded worker healthy when checked, with no queued or running reviews. |
| Gmail | One approved test sender. Read-only mailbox. Two received messages filed. No pending receipts, releases, acceptances or simulated dispatches. |
| Release suite | 191 tests passed. Type checking, lint, production build, OCR, simulated Gmail and isolated approval and decision browser checks passed. |
| Shared-inbox browser suite | The local production build connected to the shared records. Staff permissions, inspections, exports, both original cases, referral history, workflow monitor and saved reports passed at desktop and mobile widths. Simulated interrupted execution recovery and stale review refusal passed. |
| Hosted OCR | Both synthetic scans recognized. Unverified scan text preserved the hold. |
| Recovery | A separate encrypted Windows copy restored 10 submissions, 13 reviews, 171 evidence rows, 94 audit events, 2 decisions, 1 approval, 43 documents and 2 raw emails. A second process verified the copy offline. Re-reading all eight case files reproduced both findings and the exact approved text. |

The local release checks used commit 3412a76 plus the release command recorded in 3488bb5. No deployment or billing change was required. The local backup is tied to the Windows user and machine. It excludes login material and administrative privileges. The restore used an isolated database. See the [recovery instructions](../README.md#local-recovery-drill-for-synthetic-cases).

## Decisions needed before real submissions

| Owner | Decision or evidence needed | Current boundary |
| --- | --- | --- |
| Underwriting lead | Approve a versioned guide and effective date, including exceptions and who may resolve them. Confirm the loss window, freshness, property, liability, state, construction and operation rules in [the pilot guide](../reference/appetite.ts). | demo-2026-Q4 only. Zero claims count as evidence. Five years of history and an issue age of at most 90 days are required. |
| Records owner | For mail, original and corrected evidence, AI records, audit history, identity events, exports and backups, specify start event, period, access, hold process and disposal owner. | No deletion schedule was activated. Preserve append-only history. |
| Operations | Approve always-on compute and select a backup destination independent of the workstation. Set maximum data loss and recovery time. Demonstrate recovery with separate credentials and restored private storage. | Free Ohio service with an embedded worker. Processing can pause during sleep. The local drill does not establish machine-loss recovery. |
| Security | Provision and exercise a maintained scanner, review staff identity controls and verify durable monitoring and rate limits before scaling. | Hosted scanner port unconfigured. Existing counters are per process. |
| Reviewers | Complete the [isolated walkthrough](pilot-review.md) as assistant, underwriter, senior and compliance. Log defects, retests and named acceptance. | Automated checks passed. Human acceptance remains open. |
| Mail owner | Keep outbound disabled. If sending is separately authorized later, test with a controlled recipient, a fresh consent grant and a new approval. | No release action is authorized. Do not use IN-9’s historical approval as a delivery test. |

## Sign-off record

Complete in the authorized review system. Record each reviewer’s name, role, date, guide and build, case reference, observed result, issue and retest evidence. Keep credentials and customer data out of source control.

| Reviewer role | Acceptance check | Result |
| --- | --- | --- |
| Assistant | Trace the held totals and the exact approved wording. Show that only verified evidence changes a review. | Pending |
| Underwriter | Confirm Cedar's limits, zero claims, current evidence and reason requirement. Check expiry on an isolated copy. | Pending |
| Senior reviewer | Verify assignment, independent resolution and refreshed evidence on an expired referral. | Pending |
| Compliance | Inspect history and verify read-only restrictions. | Pending |
| Release owner | Record go or no-go, unresolved risks and approved scope. | Pending |
