# Agent 2 · Tarnfield Underwriting Brief

## Use the shared inbox

1. Sign in as an assistant and open a synthetic submission. Under **Agent → 1 · Documents**, check the completed read. Run it first if needed.
2. Choose **2 · Brief → Prepare brief**. Opening a tab only retrieves status. A new run sends selected evidence to Lyzr and may use credits.
3. Check each cited page or workbook cell in **Files**. Compare unresolved items with the saved review. Only a human underwriter can decide a case.

The brief displays the saved rules finding and guide references. Each section has document locators. A reading that differs from a saved field or has no saved counterpart stays in the assistant checklist. Check incurred losses there even when the figure is zero.

## Configure a separate Lyzr agent

The local installation already has two agents. For another environment, create a private **Tarnfield Underwriting Brief** agent in [Lyzr Studio](https://studio.lyzr.ai/). Keep the document reader separate.

1. Use the role **Underwriting evidence editor**. Set the goal to prioritize evidence, compare property amounts and flag unresolved items for human review. The tested model for both agents is `gpt-6-sol`.
2. Paste [instructions.txt](instructions.txt) into Instructions. Paste the complete [schema.json](schema.json) into Structured Output (JSON), including the outer name, strict flag and schema. Validate and save. Leave tools, managed agents, integrations, knowledge and message storage off.
3. Reuse the server's existing `LYZR_API_KEY`. Add the distinct `LYZR_BRIEF_AGENT_ID` and `LYZR_BRIEF_MODEL=gpt-6-sol` in the private server environment. Leave all Neon and staff settings intact. Restart the server after local environment changes.
4. Confirm the model names in Studio before running. The server records configured labels. If changing a prompt, model or schema, update the relevant model label and bump its version before testing. The brief version includes the document version so a new first read requires a new brief.

## Reproduce the synthetic checks

- `npm test` runs offline tests including negative cases and PostgreSQL reservations.
- `npm run lyzr:brief:examples` regenerates the schema and the two synthetic inputs from local documents.
- `npm run lyzr:brief` tests Birchway. `npm run lyzr:brief -- --cedar` tests Cedar. Each uses a simulated first read and one live brief request in a new session. These commands leave Neon untouched.
- The complete inbox path requires a validated, saved Agent 1 run for the same review. It downloads and checks the originals again, compares the first read with the saved packet, then constructs the brief request.

| Synthetic case | Expected brief | Assistant checks |
| --- | --- | --- |
| Birchway | Lead with $8,400,000 on the application and $10,800,000 at Locations!F10. Retain HOLD and one claim. | Reconcile both property figures and verify $18,000 incurred. |
| Cedar | Preserve both $10,000,000 citations, the $2,000,000 GL limit and zero claims. Retain STANDARD_REVIEW. | Verify $0 incurred. No property discrepancy. |

## Validation and audit

Lyzr prioritizes sections, selects supporting context, compares printed values and identifies follow-ups. The server validates the plan against the eligible topics and exact source IDs. It checks all optional citations before retaining the highest-priority optional topic. It builds the wording from verified readings and supplies the original filenames and locators. Free-form assertions, omitted required evidence, unsupported actions and invented citations fail validation.

Only matched values, source IDs and comparison or review flags go to Agent 2. Credentials, storage paths, original filenames and staff identities stay out of the message. Use fictional packets only. Message storage is disabled for Agent 2, so rejected responses may be redacted in Studio.

An assistant may initiate a brief only on the current open review. The server stores separate start, completion and failure events in the existing audit table. The saved brief links to its Agent 1 run. A fresh login or repeated click reuses completed work for that review and version. After a failure, inspect the evidence before retrying. No brief can alter a finding, transmit a message or issue an underwriting decision.
