# Agent 1 · Tarnfield Document Intelligence

## What this agent does

An assistant needs to compare figures quickly and know where each came from. The server marks recognized labels and cells in the original documents. The agent reads this evidence, classifies documents, proposes up to 13 kinds of facts and flags ambiguous or conflicting sources. It cannot change a saved field, send a message, quote, decline or refer a case.

The Studio settings and two synthetic test messages are in this folder. A live Lyzr account, an agent ID and an API key are required for inference. Start with this one agent.

## Step 1 · Create a private agent

Open [Lyzr Agent Studio](https://studio.lyzr.ai/) and sign in. In the sidebar choose **Agents** and then **New Agent**. Use the Studio builder so you can control the model, instructions and output format. If you see a top-level choice between building an app and configuring an agent, select the agent builder. Tarnfield already has a Next.js app.

Fill in these values. You can copy the right-hand column directly.

| Studio setting | Value |
| --- | --- |
| Name | Tarnfield Document Intelligence |
| Description | Reads commercial property and general liability submissions and returns source-linked candidate facts for an assistant. |
| Role | Commercial insurance submission analyst specializing in commercial property and general liability evidence. |
| Goal | Extract verifiable facts, preserve conflicting values and flag unclear evidence for a human assistant. |
| Model | Use `gpt-6-sol` to reproduce the current synthetic tests. |
| Temperature | 0 if supported. Otherwise keep the model default. |
| Output budget | 2,000 tokens or more if the control is available. |
| Memory | Off. Each submission has its own evidence and session. |
| Knowledge base | None. The server supplies the current case in each request. |
| Tools, managed agents and integrations | Leave empty. Never add a database, browser, email client or policy-writing tool to this agent. |
| Visibility | Private |

The role sets the area of responsibility. The goal describes the outcome. The instructions specify how each field must be handled. The schema defines what the app can read programmatically.

## Step 2 · Paste the two configuration files

1. Open **instructions.txt** and paste its entire contents into **Instructions**. Paste plain text without Markdown fences.
2. Under **Output Format**, open **Structured Output (JSON)**. Replace the entire field with [schema.json](schema.json), including the outer braces. To copy the complete file from PowerShell in the repository root, run `Get-Content -Raw .\studio\document-intelligence\schema.json | Set-Clipboard`.
3. Select **Validate**. Wait for **JSON schema is valid**, then select **Save Changes**. Save the agent and open the playground.
4. Use the two synthetic messages below in separate test sessions. Keep them out of Instructions and Structured Output.

### If validation fails

Studio expects three outer keys. `name` identifies the format as `tarnfield_document_intelligence`, `strict` is the boolean `true`, and `schema` defines the response. If Studio reports missing `name`, `strict` or `schema`, check that you included the outer object.

For `$.type must be 'object'` or `$.additionalProperties must be false`, check the root **inside** `schema`. It must have `"type": "object"` and `"additionalProperties": false`. Each array item also has its own copy of these settings. Check that the paste reaches the final `required` list with all three arrays and both closing braces.

Run `npm run lyzr:examples` to rebuild the file from the app’s validator. The reply itself still contains only `documents`, `facts` and `concerns`. The app validates those arrays and checks their citations independently.

## Step 3 · Test Birchway

Open **birchway.json**, copy the complete JSON into a new test conversation and send it. It contains text and cells from four fictional documents. The app would normally prepare that message. Check the following evidence.

| Expected field | Source ID | Value to expect |
| --- | --- | --- |
| application_tiv_usd | D1.12 | $8,400,000 |
| schedule_tiv_usd | D4.S1.F10 | 10800000 |
| claims_count | D3.8 | 1 |
| loss_issued | D3.6 | 10 Dec 2026 |
| total_incurred_usd | D3.9 | $18,000 |

D1 is the application, D2 the broker note, D3 the claims report and D4 the schedule. Each source has a unique ID within this request. In both samples `D4.S1.F10` means document 4, sheet 1, cell `Locations!F10`. Empty cells elsewhere have no effect on that ID. `F6` is the column header and `E10` is a subtotal. The model must copy the printed value exactly. A response that silently chooses a single property figure fails this test. Look for conflicting concerns on both D1.12 and D4.S1.F10.

For recognized labels the request includes the original `text`, a `field` and the exact `verbatim` value. For example, `Reported claims 1` yields `1`. The server checks the returned value and source ID against the original evidence. The `amountUSD` values under `citationRules` allow numeric comparison while preserving the printed strings. With one clear pair, both totals are required. If the supported Locations table has no printed grand total, leave the schedule fact out and check the workbook manually.

The agent does not decide authority. The application’s deterministic checks retain HOLD because the two values differ by $2.4M and fall on opposite sides of $10M.

## Step 4 · Test Cedar in a fresh session

Start a new test conversation and paste **cedar.json**. Expect an application value of $10,000,000, a schedule value of 10000000, a GL limit of $2,000,000 and a claim count of 0. The two property representations denote the same amount. The agent should preserve both source strings, avoid a false conflict, and never report Birchway's figures. The application handles date checks, limits and readiness independently.

## Step 5 · Deploy and configure credentials

1. Select **Deploy** and keep the agent **Private**. Open the **Agent API** or **API** view. In the request example, locate the value of agent_id. Use the ID of this document agent, not a session ID or a full URL.
2. Open **Account → API Keys** and create or use an authorized key. Treat it like a password. Do not paste a key, a complete cURL example, environment file, or screenshot containing credentials into chat.
3. In the project root on the computer or backend running Next.js, append the following variables to the ignored **.env** or **.env.local** file or set equivalent private server secrets. Preserve the existing Neon settings. Replace the placeholders privately.

```dotenv
LYZR_API_KEY=your_private_lyzr_key
LYZR_DOCUMENT_AGENT_ID=your_document_agent_id
LYZR_DOCUMENT_MODEL=exact_model_name_selected_in_studio
```

The first two settings are required. The third records your model label for audit. The application cannot independently verify that label. Restart the Next.js server after changing local variables. For a hosted server, configure its private environment separately and redeploy. Never prefix these names with NEXT_PUBLIC.

A key saved on your laptop is local to your laptop. If this Codex workspace does not expose private secret settings, use the downloaded project locally. The standalone Lyzr test needs no Neon login or database connection.

## Step 6 · Verify the connection

Use Node.js 24.5 or later in the 24 series. Extract the full source archive, open the tarnfield directory and run these commands in your terminal.

```sh
npm ci
npm run lyzr:check
npm run lyzr:check -- --cedar
```

Each check sends one synthetic request in a fresh Lyzr session and may use credits. Both verify all four classifications and all 13 source citations. Twelve values must agree with saved fields. The incurred loss must match the claims report ($18,000 for Birchway and $0 for Cedar) and remain a candidate for human review. Birchway must flag both property sources as conflicting. Cedar must match the GL limit and zero claims with no conflicts. Neither check writes to Neon. Expect the final line of each successful check to begin with “PASS live Lyzr document read”.

| Result | Next action |
| --- | --- |
| Setup needed | Add the two required variables to the project root. No inference request was sent. |
| credentials | Verify that the key belongs to a workspace allowed to call this private agent. |
| rate_limited | Check workspace usage, available credits or request limits. |
| invalid_output | Verify the schema, exact source IDs, currency punctuation and absence of Markdown or extra keys. |
| unavailable | Check the Agent API view, connectivity, agent ID and model availability. The application times out after 45 seconds. |
| missing or mismatched field | Inspect the corresponding citation in the playground. A response can be valid JSON yet fail the insurance checks. |

## Step 7 · Run from the shared inbox

The full workflow needs the existing Neon settings and an authorized assistant. See the repository README for setup. In your configured workspace use **npm run dev**, sign in, open the saved Birchway case and choose **Agent → 1 · Documents → Run document read**. The static preview and sample-only mode have no access to private server keys. In an empty database, import the sample packet into the shared inbox first.

A match means the agent cited text present in the source, its document type agrees with the parser and the normalized value matches a saved field. It does not certify the field's semantic meaning. Compare each new or disputed value against the file in **Files**. Total incurred is an example of a new candidate that needs review. No proposal overwrites the submission.

For a read-only server check after **npm run build**, run **npm run lyzr:preflight** with the assistant's TARNFIELD_STAFF_KEY and the saved Birchway case. It checks sign-in, staff access, the current Neon review and the four stored documents. It performs no inference.

## How the code works

| File | Responsibility |
| --- | --- |
| lib/server/sources.ts | Converts up to five pages per PDF, spreadsheet cells and text lines into labeled evidence. Removes email addresses from text. Flags truncation. |
| lib/agents/document.ts | Defines the output schema and display labels. |
| lib/server/document-agent.ts | Sends the v3 request and validates document IDs, quoted text, numeric boundaries and proposed fields. |
| lib/server/document-runs.ts | Connects Agent 1 to the shared run lifecycle. |
| lib/server/agent-runs.ts | Checks permissions, loads the original documents, reserves a run to limit duplicate spending and records run details in Neon. |
| components/document-read.tsx | Renders results, warnings and source locations using the existing shadcn components. |
| scripts/check-document-agent.mjs | Generates the Studio test payloads and provides the isolated live check. |
| tests/document-agent.test.mjs | Tests the contract with simulated responses and local PostgreSQL. |

The server sends normalized document excerpts and cell contents. It excludes filenames, storage keys, previous recommendations and staff credentials from the message. Email masking does not remove every possible personal detail. Use fictional submissions only. Source limits are 100 excerpts and 4,800 characters per document, with up to 500 characters per excerpt. Scans still require OCR. The pilot stores a successful report as an append-only audit event, records failed runs separately, and reuses the completed read for that review and version. Treat a changed Studio prompt, model or schema as a new version and update the version in lib/agents/document.ts before retesting a saved review.

## Official references

- [Studio builder](https://docs.lyzr.ai/enterprise/agent-studio/agents/studio)
- [Quickstart and API keys](https://docs.lyzr.ai/enterprise/get-started/quickstart)
- [Chat with Agent](https://docs.lyzr.ai/enterprise/api/agents/chat)
