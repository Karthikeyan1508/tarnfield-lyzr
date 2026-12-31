# Agent 3 · Tarnfield Broker Correspondence

This is a synthetic underwriting demonstration. An assistant can check for a proposed clarification after the document read and underwriting brief. A draft stays in the shared inbox. Human approval and delivery are separate workflows.

## Check a submission

1. Open a saved submission and choose **Agent**. Check **1 · Documents** and **2 · Brief** for the current review. Run those steps if they have no result yet.
2. Choose **3 · Broker → Check for a draft**. Opening the tab reads status only. The button starts a fresh Lyzr session for a new check and may use credits.
3. Review the subject and message against **Evidence for this request** and **Files**. When there is no supported external request, the tab shows **No broker draft**. Check the brief for remaining internal items.

| Synthetic case | Expected result |
| --- | --- |
| Birchway · TF-1047 | Ask for written confirmation of the correct property total and a corrected document. Keep $8,400,000 from application.pdf page 1 and $10,800,000 from schedule.xlsx Locations!F10. Keep the $18,000 incurred-loss check internal. |
| Cedar · TF-1043 | No draft. Both totals are $10,000,000. Zero claims are documented. The $0 incurred-loss check remains with staff. |

## Configure another installation

The local project already has a separate Agent 3. For another installation, create **Tarnfield Broker Correspondence** in [Lyzr Studio](https://studio.lyzr.ai/).

1. Choose GPT-6 Sol (`gpt-6-sol`) and the role **Broker correspondence editor**. The goal is to choose justified questions and preserve the citations. Disable message storage. Leave tools, integrations, managed agents and knowledge bases empty.
2. Paste [instructions.txt](instructions.txt) into Instructions. In Structured Output (JSON), paste the whole [schema.json](schema.json), including the outer name, strict flag and schema. Validate and save.
3. Reuse the private server key `LYZR_API_KEY`. Add a distinct `LYZR_BROKER_AGENT_ID` and `LYZR_BROKER_MODEL=gpt-6-sol` to the server environment. Preserve the earlier agents and Neon settings. Restart the server after environment changes. Verify the actual model in Studio because the audit records the configured label.
4. Run `npm run lyzr:broker:examples` to regenerate the schema and messages. Each of `npm run lyzr:broker` and `npm run lyzr:broker -- --cedar` sends one synthetic request to Agent 3. These commands simulate the two prior results locally and leave Neon untouched. `npm test` needs no hosted agent.

## How the checks work

The server requires a saved read and linked brief for the same review. It checks the file hashes and replays both prior validators. Only verified property disagreements, absent loss histories and supported stale or short loss periods can generate broker questions. Other evidence problems stay with staff. A missing loss file has no invented source. A dated report uses its own citations.

The request contains eligible wording alternatives, source IDs and a flag for outstanding internal checks. The agent chooses the subject, wording and priority order or returns an empty result. The server requires exactly the supported topics, an allowed sentence for each and matching source IDs. The subject reference, greeting, closing and evidence locators are supplied locally. The request omits broker contact details, internal loss candidates, staff identities, filenames, credentials and underwriting outcomes.

The broker version incorporates the brief and document versions. Bump the broker version when changing its model, instructions, output contract or validation behavior. The shared run lock limits duplicate calls. Completed results, including no-draft outcomes, are reused for that review and version. The existing audit table records starts, completions and failures under `broker_agent_*`. The broker agent has no delivery tools, cannot approve text and never inserts into `broker_messages` or `decisions`.
