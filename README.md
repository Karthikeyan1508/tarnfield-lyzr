# Tarnfield · Submission inbox

The document intake and review workspace for Tarnfield Commercial Insurance, a fictional US property and general liability insurer. An assistant checks the evidence that arrived from a broker. A human underwriter owns every quote, decline or referral.

Without configuration, the demo opens five synthetic cases. With Neon configured, sign in to the shared inbox to persist new cases and private attachments. The server independently reads the original files and runs deterministic underwriting checks.

## Run it on your computer

### Windows quick start

Use Node.js 24.x (24.5 or newer) with npm. In the Windows distribution, extract the entire ZIP, then run `Install-Tarnfield.cmd` once to copy the code to `D:\Tarnfield`. Setup stops if the destination already exists. On subsequent launches, open `D:\Tarnfield\Start-Tarnfield.cmd`. You can also run `Start-Tarnfield.cmd` from an extracted repository in any writable folder.

The launcher installs missing dependencies on first use and starts the local development server on 127.0.0.1. Open the address printed in the terminal. Press Ctrl+C to stop. With no server settings, the five sample cases run locally. The ZIP excludes private keys and the Neon project link. See the configuration sections below for connected mode. Open the installed folder in your local editor or Codex to keep working on it.

### Command line

Use Node.js 24 with npm. The tests use Node's built-in TypeScript support. Extract the ZIP, open a terminal in the folder containing `tarnfield`, then run these commands.

```sh
cd tarnfield
git status
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) or the address that Next.js prints if the default port is busy. Press Ctrl+C to stop it.

1. `git status` should show the main branch. The repository has already been initialized. Use `git log --oneline --reverse` to see the sequence of changes and `git show <commit-id>` to inspect any step.
2. `npm ci` installs the exact dependencies recorded in package-lock.json. The source archive excludes machine-specific dependencies and build caches. A first install needs access to the npm registry.
3. `npm run dev` starts Next.js. Saving a component while this process runs updates the page. No API key is needed.
4. Search by name, submission ID, coverage, operation or action. Press `/` to focus the search box. Escape clears it. The Age heading switches between oldest and newest first. The moon button or D toggles the color theme.

## Phase 4 · Document Intelligence Agent

[Open the Lyzr Studio guide](studio/document-intelligence/SETUP.md). It includes exact builder settings, two sample messages, expected readings, troubleshooting and a file-by-file explanation. This is the first agent. It supports human evidence review. Agent 2 uses the validated first read to prepare the underwriting brief.

1. Set up one private agent with [instructions.txt](studio/document-intelligence/instructions.txt). In **Structured Output (JSON)**, paste the entire [schema.json](studio/document-intelligence/schema.json), including `name`, `strict` and `schema`. Choose **Validate** and then **Save Changes**. Run `birchway.json` and `cedar.json` as test messages in separate Studio sessions.
2. Set `LYZR_API_KEY` and `LYZR_DOCUMENT_AGENT_ID` in the server environment. Set `LYZR_DOCUMENT_MODEL` to the selected model name for audit. Keep API keys out of Git, shared files and browser bundles.
3. Run `npm run lyzr:check` for Birchway and `npm run lyzr:check -- --cedar` for Cedar. Each command sends one synthetic request in a fresh Lyzr session and may use credits. Birchway must flag both conflicting totals. Cedar must preserve zero claims and return no conflicts. Neither command touches Neon. Regular tests simulate provider responses.
4. With the server and Neon configured, sign in as an assistant, open a submission in the shared inbox and select **Agent → 1 · Documents → Run document read**. If Phase 4.1 automation is enabled, check the saved reports and workflow status first. Each new run receives an isolated session and no direct email, database or decision tools. Private originals are read from Neon and normalized text and cell values are sent to the agent.
5. Check the cited results against the originals. An agent finding remains a candidate. The rules engine, the existing review and the decision controls remain independent. An unreadable image still requires OCR or manual review.
6. For a read-only integration check, run `npm run build` and `npm run lyzr:preflight`. This check requires a saved Birchway sample and the assistant key. It reads the four original documents through the running Next.js app without calling the Lyzr endpoint.

Agent 1 (`document-v5`) tags recognized PDF values and cites workbook cells by document, sheet and address. Both synthetic schedules use `D4.S1.F10` for the printed grand total. The server verifies the exact quoted value at its source and checks conflict flags by comparing the printed dollar amounts. The live checks cover all 13 fields in both cases.

The existing audit_events table stores starts, validated results and failures. A successful run is reused for its review and version. A lock protects concurrent starts for five minutes. When updating the prompt, model or schema, bump the document version, regenerate the samples with `npm run lyzr:examples`, and test before deploying.

## Phase 4 · Underwriting Brief Agent

[Agent 2 setup and checks](studio/underwriting-brief/SETUP.md) explains the second Lyzr agent. Both agents were tested with `gpt-6-sol`. Set `LYZR_BRIEF_AGENT_ID` and `LYZR_BRIEF_MODEL` alongside the existing private Lyzr settings. Use a separate agent ID for each role.

After a saved document read, open **Agent → 2 · Brief → Prepare brief**. Lyzr prioritizes the evidence and identifies outstanding checks. Tarnfield verifies all citations and renders the brief from the matched values. Unverified readings stay in the assistant checklist. The original finding and human decision controls stay independent.

Run `npm run lyzr:brief` and `npm run lyzr:brief -- --cedar` for isolated synthetic checks. Each uses one live Lyzr request and leaves Neon untouched.

## Phase 4 · Broker Correspondence Agent

[Agent 3 setup and checks](studio/broker-correspondence/SETUP.md) covers the GPT-6 Sol broker agent. Use its own `LYZR_BROKER_AGENT_ID` and `LYZR_BROKER_MODEL=gpt-6-sol` with the existing server key.

After the saved brief, open **Agent → 3 · Broker → Check for a draft**. The agent selects wording for supported property discrepancies or loss history requests. The server verifies the exact text and citations. Birchway needs written confirmation of its conflicting totals. Cedar needs no broker request. Both outcomes are saved for review. No email, approval or underwriting decision is generated.

Run `npm run lyzr:broker` and `npm run lyzr:broker -- --cedar` for isolated synthetic checks. Each uses one live Lyzr request and leaves Neon untouched.

The latest verification in [phase-4-checks.txt](docs/phase-4-checks.txt) distinguishes local contract tests, live Neon reads and Lyzr readiness. A configured key alone does not establish a successful agent run.

## Phase 4 · Human approval and corrected evidence

Use synthetic training cases only. The shared inbox records approvals and revisions permanently. Run `node --test tests/follow-up.test.mjs` to try the whole flow in disposable PostgreSQL with simulated staff and storage. It uses the same review queries and database triggers without loading credentials or contacting Lyzr.

1. Open **Agent → 3 · Broker** and compare the draft with the cited evidence. Birchway’s application shows $8,400,000 and its schedule shows $10,800,000. Cedar’s documents agree, so there is no draft or approval control.
2. Choose **Review for approval**. Read the full subject and body. Cancel to leave the draft pending. **Approve exact text** records the signed-in person, time and exact message once. Assistants and underwriting staff can approve. Compliance has read-only access. No email is sent and the guide result stays unchanged.
3. When new evidence arrives, an assistant can choose **Add corrected evidence** independently of approval. Check the source yourself. A matching From header cannot authenticate a broker. Choose one revised application or loss PDF, a Locations XLSX (up to 5 MB), or a short UTF-8 broker confirmation (up to 16 KB). Enter how you verified it.
4. For an unresolved property discrepancy, [the synthetic Birchway reply](public/demo/replies/TF-1047/confirmation.txt) shows the TXT format. Include the original sender address in From, the single case reference in Subject, a blank line and one `Confirmed property value: $10,800,000` line using either original amount. For a new amount, obtain corrected source documents. Revised PDFs and workbooks must identify the same applicant and reference.
5. Choose **Preview correction**. Check the file, changed values, reason and new guide result. Preview makes no writes. Use **Back** to change anything. **Verify and save revision** rechecks the evidence against the current open review. The server stores a new document, citations, review and audit entry. An outdated preview requires another check.
6. Review **Files** and **History**. Earlier evidence remains available, and approvals stay with their original revision. A replacement application or schedule requires a fresh property check. A loss report alone preserves a verified property confirmation. Each revision has its own reports. SuperFlow queues eligible corrections when enabled. Otherwise the assistant can start a review from the Agent tab.

For the training date of December 31, 2026, the $10.8M Birchway confirmation routes to senior review. A reissued Cedar loss report with the same zero claims leaves standard review unchanged. The live guide uses the current Eastern date and checks report freshness again. A human underwriter still owns any quote, decline or referral. No schema migration or new credentials are required.

## Switching views

Use the top-right profile menu to change views, sign out or exit the demo. Assistant opens intake, Underwriter opens Ready for review, and Senior underwriter opens Referrals. Your search clears when you switch. The shared inbox keeps your signed-in identity. Other views are read-only. A chief uses the Senior underwriter view with chief authority. Compliance is always read-only.

To demonstrate the handoff without any credentials, select **Explore sample cases** at sign-in or in the profile menu. If signed in, **Return to shared inbox** exits practice and reloads your session. Switch to **Underwriter**, open Cedar Books and confirm **Refer** with a reason. Choose **Assign reviewer → Demo senior**, explain the assignment and confirm. Return to the inbox, switch to **Senior underwriter** and open Cedar in **Referrals**. Review the original reason and evidence, then confirm a practice quote or decline. **Decisions** shows the outcome. The sample identities and decisions exist only in this tab until refresh or exit. This walkthrough uses the fixed demo review date and makes no shared writes.

## Human underwriting decisions

Use synthetic submissions only. This step uses the existing decision and audit tables. It needs no migration, model change or additional Lyzr key.

1. Sign in with your own **underwriter**, **senior** or **cuo** staff account. Assistant and compliance accounts can read outcomes but cannot submit one. A database administrator can provision a separate reviewer through the existing `staff:add` command. Keep that key private and separate from the assistant key.
2. Open a submission. Check the guide, current revision, source files, any saved agent reports and earlier corrections. The underwriter chooses the outcome. No option is preselected. Unresolved evidence or expired loss history blocks all three actions.
3. Choose **Quote**, **Decline** or **Refer**. Only Refer is available for a guide exception. The fictional guide allows a standard underwriter to quote through $10M of property value. Above $10M through $50M requires senior or chief authority. Only the chief can quote above $50M. These limits restrict quoting. An authorized underwriter can still decline or refer an otherwise eligible review.
4. Enter a reason, choose **Review decision**, verify the applicant, revision, limits, action and reason, then confirm. Back allows edits. Cancel exits without a write. Confirmation permanently records the outcome. A quote does not calculate a premium or bind coverage. No action sends an email, assigns work or changes a policy.
5. Open **Decisions** to find recent outcomes. Review and History show the decision, reason, time, staff name and role. The evidence and existing reports remain readable. A finalized case cannot accept a second decision, a new correction or a new broker approval. Refer completes the initial review and moves the case to **Referrals**.

### Assign and resolve referrals

1. Open **Referrals**. The oldest referrals appear first. Search for an applicant, assigned reviewer or “Unassigned”. An unassigned case stays pending until an eligible reviewer is available.
2. The original referrer, a senior or a chief can select **Assign reviewer** or **Reassign**. Select an active senior or chief other than the original referrer. A reviewer may take another person's referral. Enter the reason, review the name and case, then confirm. The app sends no notification.
3. The assigned person reviews the evidence and confirms **Quote** or **Decline** with an independent reason. The pilot assumes a completed referral allows a senior or chief to resolve an exception, subject to the same property limits. Above $50M, reassign to a chief for a quote. Confirm these assumptions before operational use.
4. **Decisions** shows the final outcome and reviewer. **Review** and **History** retain the original referral, each handoff and the resolution. These append-only audit entries reference the original decision through its review. The server locks the submission and rejects stale assignments, duplicate resolutions, superseded reviews, expired loss evidence at resolution and unauthorized actions. Refresh after a conflicting change. Only an expired, unresolved referral accepts an updated loss report.

### Refresh an expired referral

1. In the shared workspace, select **View expired referrals** or open **Referrals** and search for “loss report expired”. The issue date remains valid for 90 days, inclusive, using the Eastern calendar. On day 91, the case stays in Referrals and resolution pauses. The browser rechecks the day every minute and on focus. The server independently enforces the date at save.
2. As an assistant, open **Refresh loss report**. Choose one synthetic loss history PDF for the same applicant, submission reference and coverage. It must contain at least five continuous years of history with an issue date within 90 days. Add a verification reason and choose **Preview correction**. Compare the dates and claim count with the PDF. A property correction or a broker reply cannot be submitted here.
3. **Verify and save revision** archives the prior PDF and records the new citations, identity and reason. The original referral, assignment and any verified property confirmation remain in place. The evidence revision changes. No broker message, agent run or new decision is created. The action is unavailable for current evidence and for closed cases.
4. The assigned reviewer refreshes the inbox and reads the new report before resolving. A stale browser cannot use the old review ID. **History** shows issue dates, claim counts and the revisions associated with the handoff. **Files** includes earlier evidence. The same process applies if another report expires while pending.

Run `node --test tests/referral-refresh.test.mjs` for reproducible expiration tests using a simulated clock, synthetic PDFs and a disposable database. Sample mode uses the fixed training date. The live refresh workflow requires the authenticated shared inbox.

### How the decision is checked

The browser sends the review ID, action and written reason to the same authenticated workspace route. The server takes the staff identity from the session, locks the submission and checks the latest revision and active role. PostgreSQL checks the saved guide result, Eastern-date report freshness and quoting authority. It records the decision and audit event in the same transaction. Refresh the inbox after an uncertain response to see whether the write committed.

Run `node --test tests/decision.test.mjs` for isolated API tests using synthetic roles, disposable PostgreSQL and in-memory storage. The tests use separate case variants for incompatible outcomes. They never need live database, storage or Lyzr credentials.

## Phase 4.1 · Live Lyzr SuperFlow

The private Studio workflow **Tarnfield · Synthetic submission review v1** runs the three existing GPT-6 Sol agents. Each [live execution](https://docs.lyzr.ai/enterprise/api/superflow/executions/execute) can use Lyzr credits. Use synthetic cases only. Broker approval, delivery and underwriting decisions stay outside the workflow.

1. Configure Neon and all three agents. Set `LYZR_SUPERFLOW_ID` and opt in with `TARNFIELD_SUPERFLOW_AUTO=1` in the ignored server environment. Restart the server. Omit the flag or set it to `0` for manual runs.
2. As an assistant, save a new submission or corrected evidence for an undecided case. The save transaction records the queue request. The server starts the review after responding. Previews, existing unqueued submissions, pending referrals, closed cases and the offline demo stay outside automation.
3. Open **Agent** to see queue status, the live run, validation and the number of saved reports. Lyzr can return only a running status until completion. Review **Documents**, **Brief** and **Broker** after the reports are saved together. **History** lists attempts by revision, trigger, staff member, time, version and execution ID where available.
4. **Run SuperFlow** and **Continue SuperFlow** start at the first missing report. Individual controls remain available. Completed reviews reuse their saved reports. Saving new evidence keeps earlier history separate.
5. The background worker picks up saved requests after a restart. If running Next directly without a worker, reopening the inbox as the same assistant can recover up to three unstarted reviews per session request. See Phase 4.3 for startup and supervision.
6. If processing is interrupted, follow the recovery steps below before retrying.

### Hosted workflow

- The server checks the deployed version against `lib/server/superflow-graph.ts` before sending evidence and checks the live version ID again before saving. Canvas movement is allowed. Missing deployments and changed executable settings block the run.
- The switch starts at the first missing report. Document Intelligence must match the tagged facts, document classifications and expected property flags derived from the originals. The brief must select supported topics, sources, comparison and follow-ups. Each check releases only the prepared message for the next agent. The broker receives supported requests and wording choices.
- The backend verifies the execution ID and trigger input and replays the individual validators on actual model outputs. It checks the current revision and staff access before storing linked reports with run IDs, input digests and a shared execution ID. A changed review cannot inherit a late result.
- This workflow targets the supported synthetic templates. Extra concerns or incomplete extraction can stop it. Inspect the evidence manually and use individual agents when needed. Staff credentials, private object keys, verification reasons and decision authority remain in Tarnfield.

### Configuration and checks

Keep `LYZR_SUPERFLOW_ID` in the ignored server environment alongside the existing Lyzr key, agent IDs and model settings. To recreate the graph in another authorized workspace, generate it using `graph({ document, brief, broker })` with that workspace's three managed agent IDs, [validate the graph](https://docs.lyzr.ai/enterprise/api/superflow/workflows/validate), then [create a private workflow](https://docs.lyzr.ai/enterprise/api/superflow/workflows/create) with `flow_name` and `flow_data`. Publish the reviewed version and [deploy it as live](https://docs.lyzr.ai/enterprise/api/superflow/versions/deploy). Store the workflow ID on the server. Never embed API keys in the graph.

Run `node --test tests/superflow.test.mjs` for offline checks. For a live check without saving records in Neon, use `npm run lyzr:superflow` for Birchway or `npm run lyzr:superflow -- --cedar` for Cedar. Each starts a fresh hosted run with the synthetic source files.

## Phase 4.2 · Monitoring and recovery

- The Agent panel rechecks a temporary connection failure twice. **Check workflow status** only refreshes the status. Changing tabs or closing the sheet does not resubmit evidence. When reports arrive, the selected agent tab stays open. **History** refreshes during an active execution and offers **Reload history** if a read fails.
- If Lyzr acknowledged the start, an assistant can choose **Recover saved execution** after a recoverable failure or an expired five-minute reservation. This retrieves the existing execution by ID. The server checks the original deployment, current evidence, exact input and all outputs before saving the linked reports. A deployment mismatch blocks recovery. The attempt appears in History as **Recovery**.
- If the original request never returned an execution ID, check Studio first. **Retry SuperFlow** can start a new paid execution. A timeout alone does not establish that the previous run stopped. A confirmed failure or invalid output requires checking the evidence before starting another run.
- A new decision, revision or competing attempt prevents a late recovery from replacing the current results. The usual staff permissions, broker approval and human decision controls still apply.

### Repeatable browser checks

Run `npm run build` and then `npm run test:browser` with Chrome installed, or set `BROWSER_CHANNEL=msedge` to use Edge. The test needs the local assistant key, the shared Neon configuration and the two revision 2 cases labelled **[SuperFlow test]** in the open inbox. Keep the cases synthetic.

The test starts its own loopback server with automatic processing disabled for that process. It permits sign-in and reads, blocks mutations and uses an isolated browser profile. It checks Documents, Brief, Broker and History at 1440, 375 and 320 pixels. It simulates interruptions and recovery in the browser. The SQL and validation paths run separately in `npm test`. Screenshots are optional. Set `TARNFIELD_SHOTS` to a private directory outside Git to retain them.

## Phase 4.3 · Workflow monitor and background processing

Sign in and choose **Workflows** in the sidebar or the mobile queue menu. All authenticated staff can monitor shared SuperFlow activity. The existing view switcher still limits who can run agents or make a decision.

- The monitor covers up to 100 attempts with active work first, then the most recently updated attempts. Totals cover that window. Each attempt counts once across all three stages. An unclaimed request is queued until its first reservation. Recovery appears as a separate attempt even when it reads an existing execution. A failed attempt stays in the history after a successful recovery.
- Search by applicant, inbox ID, reference, staff or trigger and filter by status. The monitor refreshes every five seconds while work is active and every 30 seconds otherwise. Updates pause in a hidden tab. **Refresh** retries immediately. A connection warning identifies stale data.
- Duration starts at reservation, including local processing after reservation. Queued rows show waiting time. Interrupted attempts have no known finish time. Open a row to load the latest shared case. Current open revisions show **Agent**. Earlier revisions and decisions open **History**.
- In local worker mode the timestamp is the last successful queue check, including any processing in that batch. It can lag during long runs. A missing or old timestamp warrants checking the launcher and Neon connection.

### Running the worker

1. With the existing server settings and `TARNFIELD_SUPERFLOW_AUTO=1`, use the Windows launcher, `npm run dev` or `npm run start` (after a build). The supervisor starts a separate Node worker and restarts an unexpected worker exit after 30 seconds while the web process is running. Stopping the launcher stops both processes after active work drains.
2. Saved Neon audit markers are the durable queue. Empty files under the ignored Next cache wake the local worker and record its last successful check. No credentials, submissions or reports are stored there. The worker checks up to two items at a time and backs off to a minute between idle scans. Polling can keep Neon compute active. Database errors back off to two minutes.
3. For a worker independent of the web process, run `npm run worker` under a process manager with the same server settings, then set `TARNFIELD_EXTERNAL_WORKER=1` for the web process. This disables local worker launch and web fallback processing. The dashboard reports external configuration only. `npm run worker -- --once` processes one eligible batch and exits. It can consume Lyzr credits.
4. Eligible work belongs to an active assistant and an open, current revision. The worker can retrieve an acknowledged automatic execution after five minutes without progress or one minute after a temporary availability failure. It never resubmits an unknown start. If recovery fails, inspect **History** and follow Phase 4.2. Individual manual runs, approvals, referrals and decisions remain human-controlled.

The queue survives a browser or server restart. Some worker process must be running to drain it. Starting Next directly without the supervisor retains request-based processing unless external mode is selected. No operating system service is installed.

## Phase 4.4 · Hosted pilot

The Render pilot uses a single free Node web service in Ohio with the Phase 4.3 supervisor. Use Node 24, build with `npm ci --include=dev --no-audit --no-fund && npm run build` and start with `node scripts/serve.mjs start --hostname 0.0.0.0`. Keep Neon, object storage and Lyzr settings on the server. Keep staff keys out of Render configuration. The root health check verifies the page only.

[Render Free](https://render.com/docs/free) can sleep after 15 minutes without inbound traffic. The worker pauses too. On the next visit, allow time for startup and open **Workflows** to verify the first scan. The queue lives in Neon. A separate always-on worker requires its own compute. For a later move, follow **Running the worker** above, stop the embedded worker with the external flag and verify the independent worker in its logs. Changing a workspace subscription alone does not start a dedicated worker.

## Phase 4.5 · Delayed submissions and worker checks

- **Queued** means no execution has been reserved. Even after a long sleep, an eligible submission stays queued until claimed. The Agent tab explains delays after five minutes. If the original assistant is no longer eligible, the worker skips the request. An authorized assistant should check the case before starting a manual run.
- **Interrupted** after a reservation follows the existing recovery rules. Check **History** for the saved execution. An unknown start must be checked in Studio before retrying. A queue warning never submits evidence or changes a decision.
- The embedded worker records the beginning, success and failure of a queue check with empty files scoped to this server launch. The monitor allows 90 seconds for startup and idle checks, and five minutes for a batch in progress. A failed check or missing signal calls for checking the logs. These signals describe the worker, independent of the status of individual reports. A stale response hides the current health badge.
- **Workflows** slows refreshes for long waits and pauses after five minutes without interaction or recent activity. Use **Refresh** or return to the tab to resume. This only pauses display updates. The Agent tab also suspends status polling when hidden.
- Run `node --test tests/worker-signal.test.mjs tests/superflow.test.mjs` to simulate both cases waiting 20 minutes, inactive staff, competing claims, known executions and uncertain starts. Follow the Phase 4.2 browser checks to test warnings, pause and resume without sending new submissions.

## Phase 5 · Underwriting operations

Sign in and select **Operations** in the sidebar or mobile queue menu. The dashboard is available to all active staff, including read-only compliance users. It uses the existing Neon connection. No new database objects, credentials, Lyzr calls or background service are required. Synthetic submissions, including labelled test copies, count individually.

- **All submissions** counts each inbox number once, using the latest evidence and the original decision chain. Select a total or outcome to inspect its cases, eight per page. The arrow opens the latest review with the existing role controls. The snapshot refreshes on entry, explicit refresh, case filtering, paging and return from review. No dashboard polling runs in the background.
- **Awaiting evidence** includes holds and currently expired open loss reports. **Ready for review** means a human can review the evidence, including referral-only guide exceptions. **Pending referrals** stay separate even when evidence expires. The expired filter includes unresolved referrals. The pilot defines no general review deadline. Property conflicts indicate a need for confirmation and make no claim that anyone contacted the broker.
- **Daily activity** uses Eastern calendar days, including today. Choose 7, 14 or 30 days for that chart alone. Turnaround runs from receipt to final human quote or decline, including time spent on referral. Days with no decisions have no average. A recorded quote does not imply a policy was issued.
- **Open property value** sums each unresolved submission's reconciled amount once, including pending referrals. Repeated locations in a single state contribute once. Multi-state totals stay together because the saved review has no validated allocation by state. Conflicting or missing amounts contribute nothing.
- **Reviewer workload** counts current assignments and final decisions by the person responsible. Open **Referral history** for the original reason. The latest resolution replaces the pending assignment in these counts.
- **Lyzr SuperFlow** counts each attempt once using the workflow monitor's status rules without its display limit. The completion rate divides completed attempts by completed, failed and interrupted attempts combined. Active attempts are separate. A recovery is its own attempt.

Run `node --test tests/operations.test.mjs tests/decision.test.mjs` for isolated database and authorization checks. The Phase 4.2 browser suite also checks Operations against the shared synthetic pilot records, including the original Birchway and Cedar cases and their labelled referral copies.

## Phase 5.1 · Case assignment and workload

1. Open a shared case and use **Assign case** in Review. Select active underwriting staff, explain the handoff and save. **Reassign case** also offers **Return to unassigned**. Search the inbox by owner or open **Unassigned** under Operations. Inactive owners appear here for reassignment.
2. **My cases** follows the signed-in account across view changes. It includes owned open submissions and independently assigned pending referrals. **Notifications** combines personal work with shared inactive-owner and loss report warnings. One row per submission, earliest report expiry first. These are live conditions, refreshed when opening the view, returning from review or selecting **Refresh**. No read receipts, outbound messages or polling.
3. The pilot allows assistants, senior underwriters and chiefs to coordinate open assignments. Underwriters can claim unassigned cases and transfer or release their own. Compliance and switched views are read-only. Ownership never grants decision authority or restricts another authorized underwriter from deciding.
4. Each change appends a reason, actor, time, target and revision to History. A submission lock checks the current revision and prior assignment, including releases. A correction carries ownership forward. A decision ends open ownership. A referral uses its own independent assignment process. A final decision removes the submission from active work.
5. The warning window starts seven days before the last valid loss report day. Day 90 is still valid in Eastern time. These reminders do not establish a review SLA. No general overdue date is calculated without an approved deadline.

## Phase 5.2 · Reports and exports

- Open **View report** on a shared review, check the revision, then **Print or save PDF**. Use the browser's Save as PDF destination for a file. The report uses a fresh authenticated snapshot and rejects superseded evidence. The print view includes the recorded finding, original and reconciled figures, source locations, latest saved brief for that revision when available, evidence changes, approved text, case handoffs, decisions, referrals and AI events. Correspondence remains unsent.
- Use **Export CSV** under Operations, My cases or Notifications. **Cases** exports the current filter across pages. **Decision history** includes the original decisions, referral assignments and resolutions for all submissions. Each export reads fresh data. Dates use UTC. CSV quoting preserves embedded line breaks and quotation marks. Formula-like text is prefixed with an apostrophe. Above 5,000 rows the export stops with a message instead of silently truncating the file.
- Active staff including compliance can export the same synthetic pilot data they can review. Keep downloads private. Reports are snapshots for internal review. They do not initiate a workflow, deliver messages, issue policies or replace the original evidence.

## Phase 5.3 · Authentication and staff administration

1. Run `npm run db:migrate` as the database owner before serving this version. Migrations 002 and 003 add sessions, administrator grants and access history. They preserve existing staff keys, submissions and decisions. Older browser cookies require a fresh sign-in. There is no legacy key-cookie fallback. Use one version across all web instances.
2. Sign in with your existing individual key. The server issues an eight-hour, HTTP-only, same-site cookie with an opaque token. Only its digest is persisted. HTTPS deployments set Secure. Sign-out ends the current session. Open **Account and sessions** from the top-right view dropdown to check expiration or end other sessions. An expired or revoked session needs a fresh login. The browser checks on return to the tab and on protected requests.
3. **Switch view** still changes the queue and layout. A switched view does not grant a different role. Compliance and administrator accounts have read-only access to the shared underwriting inbox. Active staff can view the pilot cases, source files and reports. Only authorized humans can decide, approve or resolve referrals.
4. A database owner provisions a separate compliance identity for administration and inserts its staff ID into `tarnfield.administrators`. Keep its key private. Existing roles do not automatically receive grants. A granted identity must remain active and have the compliance role. Administrators cannot edit themselves, manage other administrators or issue new administrator grants through the app.
5. Open **Staff administration** in the dropdown. **Add staff** creates a named individual account with one of the five existing roles, defaulting to compliance. Record a reason and securely save the one-time key. The directory never retrieves keys. If a key is lost or exposed, disable the account and issue a new identity. Use a distinct name to preserve attribution.
6. **Manage** supports role changes, activation, deactivation and ending all sessions. Deactivation blocks login. Reactivation preserves the original key. Role, key and active-status changes terminate sessions. Outstanding work stays on record. Review **Notifications** for owners or referral reviewers who have become ineligible and reassign through the appropriate workflow.
7. The **Access history** tab shows the 50 latest application changes from an append-only log. The database tracks the administrator, affected user, action, time, role change and reason. Direct database maintenance and bootstrap grants are outside this application log. Staff sessions do not change underwriting history.

Use `node --test tests/decision.test.mjs` for isolated administration, withdrawal of access, conflict, correction, referral and decision coverage. The browser suite checks administration previews when the ignored local environment contains `TARNFIELD_ADMIN_KEY`. The test server blocks staff and case changes. This is a synthetic pilot using individual access keys. An identity provider, MFA, per-case data restrictions and production rate limiting remain separate work.

## Phase 6 · Broker mail

Use synthetic messages only. Run `npm run db:migrate` with the existing database settings to add the append-only receipt, evidence link and pilot outbox tables. The connected workspace uses the existing private storage bucket.

1. Sign in as an assistant. Choose **Broker mail → Import email**, choose [Birchway's confirmation](public/demo/mail/birchway.eml) or [Cedar's replacement report](public/demo/mail/cedar.eml), then **Inspect email**. Check the proposed match, text and filenames. **Close** exits without importing. Use a disposable workspace for the remaining demonstration steps.
2. **Import message** stores the original privately and adds a Received item. Include one .example sender, one TF reference in the subject, a plain-text body and only PDF or XLSX attachments. The maximum email size is 22 MB. Existing document limits also apply. Duplicate bytes or Message-ID cannot create a second receipt.
3. **Review message** and independently verify the sender and source. A matching address is only a routing hint. Enter a verification reason, select **Preview evidence**, check the applicant and proposed changes, then **Verify and save**. A reply needs one matching reference and broker, with one correction at a time. A new packet needs a readable application. The server checks the stored bytes and current review again. The evidence and receipt link commit together. Existing workflow and referral rules still apply.
4. Approve the exact broker draft in the case review. Under **Outgoing**, check the approved text and recipient before **Send to pilot outbox**. This separate confirmation records a simulation in **History**. A closed review or changed draft blocks release. Compliance access is read-only. This path always stays inside Tarnfield. See the optional Gmail setup below for separate controlled testing.

Optional local pickup uses the existing assistant key. Run `npm run mail:pickup` for one pass or `npm run mail:watch` to check once per minute while the process runs. Move completed synthetic .eml files into the private, Git-ignored `.broker-mail/` directory. Pickup leaves the files in place and imports only to Received. Investigate skipped messages with **Inspect email**. Stop the watcher with Ctrl+C. Do not enable it on real mail.

Run `node --test tests/mail.test.mjs` for isolated import, evidence, approval, duplicate and restart checks.

## Shared Gmail inbox

An administrator authorizes **one dedicated mailbox** for the shared workspace. Each employee still signs in with their own Tarnfield staff key. Google authorization grants no staff or underwriting privileges. The view dropdown does not grant access. Everyone with workspace access can review imported mail, including read-only staff. Do not connect a personal mailbox containing unrelated or sensitive correspondence. Use synthetic data only.

### Configure the pilot

1. Run `npm run db:migrate` against the intended database before deploying this revision. Migration 005 adds single-use consent requests, an encrypted refresh grant, receipt identifiers and outgoing delivery history. A database supports one shared connection. Use isolated databases for development and production Gmail connections.
2. In a dedicated Google Cloud project, enable the Gmail API. Follow Google's [consent setup](https://developers.google.com/workspace/guides/configure-oauth-consent) and [web client instructions](https://developers.google.com/workspace/guides/create-credentials). Keep the app in testing, add the designated mailbox as a test user and configure the Gmail read-only scope. Add the send scope only for approved outbound testing. Gmail read-only is a [restricted scope](https://developers.google.com/workspace/gmail/api/auth/scopes) with mailbox-wide access. Review Google's verification, assessment and data-use requirements before wider deployment.
3. Register the exact redirect URI for the site. For the hosted pilot use `https://tarnfield-lyzr.onrender.com/gmail/callback`. For a separate local development environment use `http://localhost:3000/gmail/callback`. Open the same origin in the browser.
4. Add the following server-only settings in Render Environment or an ignored local environment file. Preserve the existing Neon, storage, Lyzr and staff settings. Never expose tokens or secrets through client variables, screenshots, source control or chat.

| Setting | Value |
| --- | --- |
| GMAIL_ORIGIN | Exact origin, e.g. `https://tarnfield-lyzr.onrender.com`, without a trailing slash |
| GMAIL_CLIENT_ID | Web application client ID |
| GMAIL_CLIENT_SECRET | Corresponding web client secret |
| GMAIL_TOKEN_KEY | Stable private 32-byte random key encoded as 64 hex characters. Generate with a secure secret manager and store separately from database backups. |
| GMAIL_MAILBOX | Primary Gmail address of the dedicated consenting mailbox |
| GMAIL_BROKERS | Comma-separated exact test addresses under your control, distinct from the mailbox. An empty list disables sync and delivery. |
| GMAIL_SEND_ENABLED | Start with `0`. Only `1` plus an approved address list enables a request for send permission. |

5. Restart the app. Sign in to Tarnfield as the administrator. Open **Broker mail → Connect Gmail → Continue to Google**. Review the access request and select the designated mailbox. Return in the same browser and staff session within ten minutes. A different mailbox, missing scope, revoked session or reused consent request is rejected. The refresh token is encrypted with AES-256-GCM. Access tokens are used server-side. Disconnect removes local access and requests revocation. If Google cannot confirm revocation, remove access in the Google account too. Previously imported evidence remains private in Tarnfield.
6. To test sending, first confirm the exact test recipients and obtain authorization for the test. Enable sending, restart, then reconnect and grant send permission **before** approving a fresh draft. Historical approvals predating the connection cannot be sent. Old pilot releases and .example recipients remain simulations.

### How staff see mail

- Apply the label **Tarnfield** to messages in the Gmail Inbox. An assistant opens **Broker mail → Sync Gmail**. Each manual sync checks up to ten matching messages. **Sync older mail** requests the next page. No Gmail labels or read flags change. This version does not run an unattended Gmail poller.
- **Received → Review message → Read email** shows plain text and attachment names. Only an assistant can verify and save evidence. The server checks the approved sender list, a single TF reference, supported file types, current case identity and duplicate IDs. Inspect skipped messages directly in Gmail. Independently verify the sender. Email headers alone cannot establish identity.
- Test with fresh labelled cases using the controlled broker address in their original email. The existing Birchway and Cedar originals use .example addresses. A Gmail reply from a different address cannot be attached to either original. For new submissions use an application with the same unused TF reference as the subject.
- Human draft approval remains separate from release. Open **Outgoing → Review message → Review Gmail send**, verify the destination and exact text, then **Confirm and send email**. Only the saved current draft can be submitted. The app records one release before contacting Gmail. **Accepted by Gmail** records provider acceptance. It does not prove receipt. **Check Gmail Sent** means the outcome is uncertain. Reconcile manually before any further action. The existing release cannot be retried.
- After `npm run build`, run `npm run test:review` with Chrome installed. This uses disposable Birchway and Cedar records at desktop and mobile widths. It cancels the approval dialog, saves the exact Birchway draft once with delivery disabled, then checks the hold and approval history. It opens all three Cedar decision paths and cancels before recording. No shared inbox login is required.
- Run `node --test tests/gmail.test.mjs` for simulated OAuth and Gmail tests with disposable storage. After a production build run `npm run test:gmail` for simulated browser consent, both case messages and human confirmation at three widths. These tests do not send external mail.

## Phase 7 · Reading evidence

- **New submission → Read documents** offers **Read scan with OCR** for unreadable or unfamiliar PDF layouts. English recognition runs in the browser on up to five pages per file. Compare the unverified text to the original. Closing the dialog discards it. It never changes saved fields, clears a hold or supplies an agent citation. Request a searchable corrected source for verification. Build and development scripts stage the worker and language data from installed dependencies.
- First-page text extraction accepts common alternative labels, such as Named insured, Annual sales, Total insured value and Claim count. Application and loss report labels use the same rules for evidence extraction and Agent 1 citations. Conflicting repeated values and multiple references block import.
- A single workbook may split locations across numbered sheets such as Locations 1 and Locations 2. Use the same applicant and reference on each sheet, unique site IDs in C, buildings in D and contents in E. Each subtotal is checked independently. The review cites all ranges. Agent 1 cannot use a partial subtotal as a printed grand total. Keep replacement schedules in one workbook.
- Run `node --test tests/layout.test.mjs` for aliases, citations, split schedules and conflicting facts. After `npm run build`, run `npm run test:ocr` in an environment with Chrome. It renders synthetic image-only PDFs and blocks external requests.

## Phase 8 · Pilot safeguards and release checks

The connected environment remains a synthetic pilot. **Staff administration → Access history** shows failed sign-ins, throttled requests and scanner outcomes since this server process started. Refresh to update. No access keys or document contents appear in those counters.

- Each server process permits 60 sign-in requests per minute across the pilot. Each staff account gets 30 upload or evidence operations and 12 manual AI starts or recoveries per minute. Clients receive HTTP 429 and Retry-After when a window fills. Existing sessions, decisions and status checks stay available. These counters reset at restart. Set up shared limits and durable monitoring before scaling to multiple instances.
- Optional local scanning uses ClamAV's [INSTREAM protocol](https://docs.clamav.net/manual/Usage/ClamdProtocol.html). Leave `TARNFIELD_CLAMD_PORT` unset for the synthetic pilot. To require scanning, provision a maintained local clamd on loopback with current signatures and adequate stream, archive and file limits, then set its port on **every** intake process, including folder pickup. No scanner daemon ships with this app. Test availability before enabling it. The server checks new documents, corrections, raw mail and extracted attachments. Detections, incomplete responses, timeouts and invalid configured ports block the operation. Browser previews and existing stored files are outside this upload check. Check signature freshness separately from the staff screen.
- `npm run verify:release` runs the isolated tests including the restore drill, then type checking, lint, a production build and the OCR, simulated Gmail and human review browser suites. These checks use disposable data. They do not deliver mail or create decisions in the shared inbox. Run `npm run test:browser` separately with the local pilot staff credentials for guarded browser checks. The full browser suite uses Chrome and exercises real sign-in and logout.
- `npm run verify:hosted` checks the fixed Render URL, local OCR assets and private route access without sending credentials. Run `npm run test:ocr -- --hosted` for the same synthetic scan checks against the deployed client with a simulated demo session and uploads blocked. `npm run verify:evidence` reads the configured database inventory and downloads each referenced private file into memory for hash verification. It prints aggregate counts and oldest dates, with no file contents, paths or secrets. This may consume storage bandwidth. It does not change or back up records.

See the [pilot walkthrough and release checklist](docs/pilot-review.md) for the synthetic demo, recovery procedure and outstanding approvals.

### Local recovery drill for synthetic cases

On Windows, run `npm run backup:pilot` from a trusted checkout with the existing read-only source access available. This reads the configured database in one repeatable-read transaction, retrieves the referenced private files, checks their digests and stores a new encrypted copy under `%LOCALAPPDATA%\Tarnfield\Backups`. No remote writes, mail or agent runs are required. Each filename is unique. The script never disposes of old archives.

- Each run reopens the copy and rebuilds the case records in an isolated in-memory PostgreSQL-compatible database. It compares every saved table and evidence file. A saved filename alone does not establish success. Look for **Verified offline** and compare the counts.
- Repeat without cloud access using `npm run backup:verify -- <filename.dpapi>` with the same Windows user, dependencies and checkout. Use just the filename. This checks recovery without connecting a running app or changing a shared environment.
- The archive includes private broker correspondence and evidence. It preserves historical staff IDs, names and roles. Restored staff are inactive. Staff keys and login hashes, active sessions, administrative grants, Gmail connections and consent data are excluded.
- This is a Windows user-protected, single-machine pilot copy, limited to 64 MiB of case data and files. Keep it private. It cannot establish recovery after losing the Windows profile or machine. Before production, agree on an independent backup destination, recovery objectives, retention and authorized custodians. Rehearse a clean deployment, identity provisioning and restoration there before cutover.

## Phase 3 · Neon shared inbox

Read [the walkthrough](docs/Tarnfield-Phase-3.md) for each table, relationship, example and underwriting rule. [The verification log](docs/verification.txt) contains the production build and service test results. The production configuration enables PostgreSQL and the private `uploads` bucket. The application handles authentication with individual staff keys. Neon Auth is disabled in this configuration.

### Open a configured workspace

Run `npm run dev` and use the sign-in screen. Use only your personal staff key in the field. In the original private workspace the approved assistant's key was stored in `TARNFIELD_STAFF_KEY` inside the ignored `.env.local` file. This variable is used by the end-to-end test. Normal sign-in checks the supplied key against a hash in PostgreSQL. Never give anyone the complete environment file. Shared mode retrieves up to 200 open cases in oldest-first order plus up to 200 pending referrals and 200 recent final outcomes separately. Use **Explore sample cases** to see the separate replay.

### Set up a fresh checkout

1. Use Node.js 24.5 or newer in the 24 series and run `npm ci`. The source archive deliberately excludes the local link, credentials and dependencies.
2. On a computer with a browser and terminal, run `npm i -g neon@latest` followed by `neon login`. The browser must be able to reach that machine's loopback port. The CLI profile and a ChatGPT connection have separate sign-ins.
3. Use the commands below to link the specified project and provision the services. Check which branch you intend to write to. This example uses the production branch explicitly selected for the challenge. Use an isolated development branch for future schema experiments.

```sh
neon init -y --org-id org-sparkling-night-54501664 --project-id wandering-mouse-73926669 --branch production --services postgres,object-storage
neon deploy
```

4. Verify that `.env.local` or `.env` has `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `AWS_ENDPOINT_URL_S3`, `AWS_REGION`, `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`. All are server-only. No value belongs in a NEXT_PUBLIC variable. The environment of the original workspace was populated through the authorized Neon connection after the CLI sign-in timed out. The private bucket already existed.
5. The selected production database already contains the nine tables and guide. For a fresh database run `npm run db:migrate` from a machine with direct PostgreSQL connectivity. The migration uses the unpooled URL and checks for an existing guide. The runtime uses the pooled URL with the Neon HTTP driver. In a managed environment with an HTTPS proxy, enable Node's environment proxy support and exclude localhost from proxying.
6. For initial provisioning only, a database administrator can run `npm run staff:add -- assistant "Authorized person's name"` to provision a new approved staff member. The script prints that person's private key once. Store it in a password manager. The existing pilot user does not require another account. Disable lost credentials by setting that staff row's active flag to false. Staff access covers the full pilot queue. Harden authentication and add case-specific access controls before using real insurance files.
7. Run `npm run build`, then `npm start` for the server application. Keep credentials on the server. This config provisions backend services. A public Next.js host is a separate deployment.
8. To verify both services, stop the app, set your authorized assistant key as `TARNFIELD_STAFF_KEY` in the local environment and run `npm run test:services`. Use `npm run test:services -- --cedar` to check the inclusive limit. These live commands start a server on port 3412 and save the synthetic cases once if absent. They leave no underwriting decisions. `npm test` is the offline alternative.

### Pilot assumptions and boundaries

- Dana confirmed five years of loss history issued within 90 days, the three TIV authority bands, referral of guide exceptions and human oversight. Policy start date, broker and supporting sources appear in the workbench. The demo uses Eastern dates, whole dollars, a required broker sender and revenue, an application and a property schedule for property risks. GL stands for general liability. The $2M per-occurrence threshold, industry, state and construction lists are fictional.
- The single guide is demo-2026-Q4. Use a new version when rules change. Report age is measured at intake and checked again at decision time. Pending referrals flag expired reports separately from the saved finding. Updating the loss report adds an evidence revision.
- Only signed-in assistants can import in shared mode. Access keys are a pilot mechanism. Server-side sessions expire after eight hours and are revocable. The underlying staff key remains valid until revoked. The server reads the original files and checks the parsed data. No browser-provided recommendation is trusted.
- Demo examples and simulated reply verification stay in memory. The live submission, guide, documents, evidence, review and audit events persist. AI document reads require separate configuration. Authorized underwriting staff can record a decision. No outbound emails, policy updates or automatic decisions are included.
- The database enforces additional checks on decision and message inserts. Operational SQL access is privileged. Use synthetic submissions only. Before production use, add identity management, malware scanning, ongoing stale-review handling, monitoring and retention policies.

## Phase 2 · Explore the offline import demo

These steps describe the separate sample mode. Use synthetic data only. The new files stay in this browser tab. Refreshing removes imported cases, their files and all temporary history. No account, API key or background service is required.

### Try the four-file example

1. Click **New submission** and **Try sample packet**. The browser fetches the four files from `public/demo/intake`. This button sends them through the same reader that handles files selected from disk.
2. Check the applicant, the source labels and the amounts. Birchway Office Supply requests combined coverage effective April 1, 2027. The application states $8,400,000. The reader adds the buildings and contents in rows 7–9 of the Locations sheet to get $10,800,000.
3. The $2,400,000 difference puts the case on hold. The higher amount would also cross the ordinary quoting limit. The guide waits for the discrepancy to be resolved before applying the limit.
4. Click **Add to inbox**. The first new case gets the local identifier IN-1001. The original broker reference TF-1047 remains in History. Review the amounts in the open panel, download the originals under Files, and return to the inbox. Search for Birchway or the broker reference.
5. Try the sample again. **Back to files** lets you remove a document and read the reduced packet. Removing the loss report should surface an additional warning. Re-adding the exact same set of files is blocked.
6. To test the actual file picker, select **Choose files** or drop a set from one of the numbered folders under `public/demo/submissions`. Each folder represents a different applicant. Up to six files are accepted, 5 MB each and 15 MB combined. Do not upload a ZIP.

### How intake works

| Stage | What happens |
| --- | --- |
| Select | `components/intake-dialog.tsx` uses shadcn Dialog, Field, Input, Button and Alert. It lets the user review and remove files before accepting an import. |
| Check | `lib/intake/model.ts` validates file types, counts, names and sizes. A fingerprint over the file contents catches repeat imports even if files have been renamed or reordered. The five original examples are independent of the imported records. |
| Read | `lib/intake/client.ts` launches a web worker to keep parsing off the UI thread. Cancelling a read stops the worker. A 30-second timeout limits waiting. |
| Extract | `lib/intake/reader.ts` reads text from the first PDF page with unpdf. It reads XLSX values with read-excel-file, adds the source columns independently and compares available cached totals. A UTF-8 text note can provide the broker sender and reference. |
| Reconcile | Conflicting applicant names or recognized reference numbers stop the import. A missing field, unfamiliar layout or unresolved amount triggers human review. The assistant can supply an applicant name to file an otherwise unidentified packet on hold. |
| Review | `lib/submissions.ts` applies the same guide to new evidence and demo data. Only after the assistant selects **Add to inbox** does the record appear in the queue. Original files remain available for download in that tab. |

### Supported layouts and boundaries

- PDF applications use the labels in the included template, such as Legal name, Primary operations, Requested coverage and Total property value. Loss reports use Loss history, Lines covered, Observation period, Report issued and Reported claims. Only page 1 is parsed. Extra pages, unrecognized PDFs and scans require manual review. Encrypted and unreadable files may be rejected.
- XLSX schedules use one or more Locations sheets with the applicant and reference above the header, locations in column B, building and contents values in D and E, and a Total property value row. No formulas or macros are executed. Currency amounts use whole US dollars. TXT files are plain broker notes.
- This is deterministic template parsing. On-device OCR is available for manual review. Corrected evidence is available for shared cases. The optional Lyzr integration is available in the shared inbox. The sample reply feature belongs to the original Atlas and Harbor examples only.

## Walk through a real review problem

Start with a fresh page. The two files under **Needs attention** lack complete, consistent evidence. The other three have enough information for a human review. Ready for review says nothing about whether to offer insurance.

1. Choose **Needs attention**, then open **Atlas Manufacturing LLC**. The application states $9,800,000. The three locations on the schedule total $12,000,000. The $2,200,000 gap matters because the two amounts fall on different sides of the $10,000,000 guide limit.
2. Open **Files**. Compare page 1 of the PDF with cell F10 of the Locations sheet in the spreadsheet. The workbook may download depending on browser settings. The original documents stay available after verification.
3. Choose **Review sample reply**. The supplied broker reply confirms the schedule and explains the outdated valuation. Enter your own reason, for example “Jordan Lee confirmed the $12,000,000 schedule total in the broker reply.” Blank and whitespace-only notes cannot be submitted.
4. Select **Verify and recheck**. The demo records the assistant, time, reply and note in memory. The rule function runs again with the verified amount. The original $9,800,000 stays in the evidence panel. The current property value becomes $12,000,000.
5. **History** shows the reconciliation check C-02 and the senior review rule P-10. This is a recommendation for the underwriter. No final decision is recorded. Return to the inbox and open **Ready for review**. The count has changed from three to four.
6. Repeat with **Harbor Linen Co.** to see the difference between missing loss history and a report of zero losses. Refresh to restore the original demo. No message is sent to the broker.

## How the frontend was built

### 1. Generate the project once

These are the original setup commands. Skip them when working from this repository. Running init again would generate another project.

```sh
npx skills add shadcn/ui
npx shadcn@latest init --preset bJfGXETg --template next
```

The first command installs the shadcn guidance for coding tools. The files live under `.agents/skills`, with versions in `skills-lock.json`. The second command created the Next.js project named `tarnfield`. The original preset uses Base UI, Vega and Lucide icons. Tarnfield customizes the theme with warm neutrals, charcoal and orange. Check `components.json` for the registry settings.

### 2. Assemble the user interface

The shadcn CLI generated the controls in `components/ui`. They are source files in the project, so you can inspect their behavior. The inbox uses vertical Tabs on desktop and a DropdownMenu for narrow screens. Table, InputGroup, Badge and Button provide the queue controls. A Sheet opens the case without navigating away. A nested Dialog gathers the verification note through Field and Textarea. The custom status variants live in the shadcn Badge and use semantic colors in `app/globals.css`.

The dashboard uses DM Sans and JetBrains Mono for identifiers. The sign-in display uses a locally installed Aeonik face when available, with bundled Figtree as the fallback. Visual references include [Lyzr Agent Studio](https://studio.lyzr.ai/) and the [Lyzr landing page](https://www.lyzr.ai/). The font files come from npm and are served with the app. The evidence panel uses equal-width numerals to make dollar amounts easy to compare.

### 3. Follow the data from source to screen

| File | What to read |
| --- | --- |
| `app/layout.tsx` | Sets the page title, font variables and theme provider for every route. |
| `app/page.tsx` | Renders the header and inbox at the home route. |
| `components/workspace-header.tsx` | Displays the assistant identity, theme switch and guide drawn from the same rules as the checks. |
| `public/demo/` | Holds the original applications, broker emails, workbooks, loss reports and simulated follow-ups. Only synthetic files belong here. |
| `lib/samples.json` | Supplies the manually prepared facts for each document set. |
| `lib/submissions.ts` | Adds building and contents values, checks for missing evidence, applies a verified reply and builds links to the originals. |
| `reference/appetite.ts` | Evaluates a set of facts against the fictional guide. Its return value has issues, rule IDs, guide version, finding and reconciled property value. |
| `components/inbox.tsx` | Keeps search, active tab, sort direction, current record and verification notes in React state. Recomputes each queue after verification. |
| `components/submission-review.tsx` | Shows source facts and guide checks, opens files, validates a note and passes it back to the inbox. |

For a small first change, edit the wording of a next step in `lib/submissions.ts` and watch the matching row change. The amounts and rule checks stay independent of that wording.

### 4. Verify the build

```sh
npm test
npm run typecheck
npm run lint
npm run build
npm start
```

The tests parse all six sample packets from the original files. They cover duplicate imports, mismatched applicants, invalid file types, missing reports, the exact limits and a dollar above them, incomplete evidence, rule precedence, document paths and the two corrections. Type checking catches mismatched data shapes. Lint checks the Next.js and React source. The build compiles the production app. Start the production server after stopping the development server.

For static preview hosting, set `TARNFIELD_STATIC=1` for the build process and serve `out/`. Use a normal Next.js server build for the authenticated inbox and API.

## Demonstration cases and assumptions

| ID | Starting evidence | What to verify |
| --- | --- | --- |
| TF-1042 | Conflicting property totals | Wait for confirmation before applying the property threshold. |
| TF-1043 | $10M property and $2M GL | Equality stays within the standard limits. |
| TF-1044 | Loss report missing | A missing report is different from a verified report of zero claims. |
| TF-1045 | Tower crane rental with operators | Flag an operation outside the demo guide for a human. |
| TF-1046 | $3M general liability only | Flag the GL limit. No property schedule is needed. |

- The offline sample names, timings, files and replies are synthetic. Age is a fixed demo value in hours. Cases imported during the session display New. GL means general liability. Amounts are whole US dollars. The five prefilled cases request February 1, 2027. Birchway requests April 1, 2027.
- Anika Roy is the offline assistant persona. Verification notes are temporary. History is a demonstration of what to record and does not provide a durable audit trail.
- A broker reply is already available in each incomplete example. The interface can simulate an assistant checking that reply. It cannot read a live mailbox, send requests or modify a policy.
- The fictional guide is versioned as demo-2026-Q4. The review recommendation is computed from explicit checks. No production underwriting guidance is implied.

## Next engineering steps

1. Confirm the senior exception policy and review the expired referral handoff with the intended reviewers.
2. Test a hosted server deployment with the intended reviewers, then record the client presentation.
