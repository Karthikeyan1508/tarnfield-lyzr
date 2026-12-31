# Tarnfield · Submission inbox

The first frontend milestone for Tarnfield Commercial Insurance, a fictional US property and general liability insurer. An assistant checks the evidence that arrived from a broker. A human underwriter owns every quote, decline or referral.

This build uses five synthetic files, a fictional appetite guide and an interactive assistant workflow. The sample documents are real files. Their structured values are supplied as fixtures. This version has no live AI, mailbox, database, authentication, policy system or underwriting decision endpoint.

## Run it on your computer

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

The first command installs the shadcn guidance for coding tools. The files live under `.agents/skills`, with versions in `skills-lock.json`. The second command created the Next.js project named `tarnfield`. The selected preset uses Base UI, Vega, stone neutrals, orange actions and Lucide icons. Check `components.json` for the registry settings.

### 2. Assemble the user interface

The shadcn CLI generated the controls in `components/ui`. They are source files in the project, so you can inspect their behavior. The inbox combines Table, Tabs, InputGroup, Badge and Button. A Sheet opens the case without navigating away. A nested Dialog gathers the verification note through Field and Textarea. The custom status variants live in the shadcn Badge and use semantic colors in `app/globals.css`.

The root layout loads Inter for text and Geist Mono for identifiers. The font files come from npm and are served with the app. The evidence panel uses equal-width numerals to make dollar amounts easy to compare.

### 3. Follow the data from source to screen

| File | What to read |
| --- | --- |
| `app/layout.tsx` | Sets the page title, font variables and theme provider for every route. |
| `app/page.tsx` | Renders the header and inbox at the home route. |
| `components/workspace-header.tsx` | Displays the assistant identity, theme switch and guide drawn from the same rules as the checks. |
| `public/demo/` | Holds the original applications, broker emails, workbooks, loss reports and two simulated follow-ups. Only synthetic files belong here. |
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

The tests check the exact limits and a dollar above them, incomplete evidence, rule precedence, document paths and the two corrections. Type checking catches mismatched data shapes. Lint checks the Next.js and React source. The build compiles the production app. Start the production server after stopping the development server.

For static preview hosting, set `TARNFIELD_STATIC=1` for the build process and serve `out/`. Use the normal server build for future API routes.

## Demonstration cases and assumptions

| ID | Starting evidence | What to verify |
| --- | --- | --- |
| TF-1042 | Conflicting property totals | Wait for confirmation before applying the property threshold. |
| TF-1043 | $10M property and $2M GL | Equality stays within the standard limits. |
| TF-1044 | Loss report missing | A missing report is different from a verified report of zero claims. |
| TF-1045 | Tower crane rental with operators | Flag an operation outside the demo guide for a human. |
| TF-1046 | $3M general liability only | Flag the GL limit. No property schedule is needed. |

- All names, timings, files, replies and limits are synthetic. Age is a fixed demo value in hours. GL means general liability. Amounts are whole US dollars. Every sample requests February 1, 2027 as its effective date.
- Anika Roy is a fixed assistant persona. This browser session cannot prove a user's identity. Verification notes are temporary. History is a demonstration of what to record and does not provide a durable audit trail.
- A broker reply is already available in each incomplete example. The interface can simulate an assistant checking that reply. It cannot read a live mailbox, send requests or modify a policy.
- The fictional guide is versioned as demo-1.0. The review recommendation is computed from explicit checks. No production underwriting guidance is implied.

## Next engineering steps

1. Replace the fixture reader with server-side intake. Store documents privately, parse each file and capture a page or spreadsheet cell for every extracted fact. Treat document text as untrusted input.
2. Run the same deterministic checks against validated facts. A real Lyzr agent can draft the evidence-backed underwriting brief from those results. Keep API keys server-side, validate the response and show extraction failures to an assistant.
3. Authenticate assistants and underwriters separately. Save immutable evidence revisions and record the recommendation, rule version, human actor, decision, reason and time. Only a permitted human underwriter should have access to the decision action.
4. Test the deployment with new sample documents, verify access for the client and record the walkthrough once the agent and decision workflow are live.
