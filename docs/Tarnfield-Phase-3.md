# Tarnfield · Phase 3 engineering walkthrough

## 1. Follow one submission through the system

A broker sends four files. An assistant needs to know whether the evidence is usable. An underwriter needs the figures, where they came from, the applicable guide and the reason for the recommendation.

1. **Open the shared inbox.** With Neon configured, Next.js asks for a staff key. An active assistant can import. An underwriter, senior, chief underwriting officer or compliance reviewer can inspect the shared files. The five built-in examples are available separately under **Explore sample cases**.
2. **Preview the application.** Choose **New submission**, then select the PDF, workbook, loss history and email for one applicant. The browser reads the files in a worker. Nothing has entered the shared queue yet.
3. **Choose Add to inbox.** The browser sends the originals to the Next.js server. The server authenticates the staff member, checks the files and recalculates every field. Editing a browser-side value cannot change the saved property total. A manually supplied missing name stays flagged and has no fabricated PDF citation.
4. **Store the originals.** The server generates identifiers for the submission and each document. The private Neon bucket named `uploads` holds the bytes. The object key follows `intake/{submission UUID}/{document UUID}`. The original filename stays in PostgreSQL.
5. **Save the review.** One SQL transaction inserts the submission, review snapshot, document metadata, extracted evidence and intake audit event. If a write definitely fails, the server tries to remove that request's uploaded files. If the network fails during commit, the server preserves the files for reconciliation. Object storage and PostgreSQL have separate transactions.
6. **Reopen the file.** A fresh session reads the stored recommendation. Selecting **Files** requests the original from the server, which checks the staff key, retrieves the recorded object and verifies its SHA-256 digest. No storage credential goes to the browser.
7. **Stop before a decision.** The system has prepared a review. The database has controls for future human decisions and approved correspondence. The current web app has no decision or sending endpoint.

## 2. Understand the relationships

A primary key (PK) uniquely identifies a row. A foreign key (FK) points to another row and prevents a reference to a missing record. A UUID is the internal identifier. An assistant sees a shorter inbox number such as IN-1. The broker's own reference can differ, for example TF-1047.

| Table in the tarnfield schema | One row represents | Keys, relationships and purpose |
| --- | --- | --- |
| staff | A person with one role | The PK is id. The server compares a hash of the supplied access key against access_hash. The active flag allows access to be revoked. One person can create many submissions, decisions and events. |
| guide_versions | A fixed set of underwriting rules | The PK is version. The rules JSON stores the thresholds, lists and wording. Many reviews can point to the same version. The save fails if the code's guide differs under the same version. |
| submissions | A broker case | The PK is id. created_by points to staff. It stores applicant, broker, start date, receipt time, broker reference and a unique packet fingerprint. File order and filename changes do not fool exact duplicate detection. |
| documents | One original attachment | The PK is id. submission_id points to submissions. object_key identifies the private file. The row preserves filename, kind, size and digest. A case can have several documents. |
| reviews | One evaluation of one case | The PK is id. submission_id points to submissions and guide_version to guide_versions. The packet contains the facts available at review time. The result contains issues, guide checks, authority and recommendation. Revision numbers are unique per case. Intake currently writes revision 1. |
| evidence | One fact from a specific source for a specific review | The PK combines review_id, document_id and field. The value and locator explain a figure. Composite foreign keys prevent linking a review to a document from another submission. One PDF can support many facts. |
| decisions | A human action on a review | review_id serves as PK and FK. At most one decision can exist per review. actor_id points to staff. A trigger reads the active role, checks limits, and stores the role, action, reason and server timestamp. |
| broker_messages | The exact text a staff member approved | The PK is id. review_id points to reviews and approved_by to staff. The server records the approval time. Approval alone does not claim delivery. Drafting and sending remain future work. |
| audit_events | One event in the case timeline | The PK is an ordered id. review_id links to the evidence and guide through reviews. actor_id identifies the human involved. Intake records the role and checks, and triggers record decisions and approvals. |

**Why keep both evidence and reviews?** Suppose an application says $8.4M and its spreadsheet says $10.8M. Two evidence rows preserve what the broker supplied. The review records the conclusion that those figures conflict. A later correction should create a new review and retain both originals.

**How to trace a decision.** Start at decisions.review_id. Read reviews.packet, reviews.result and the referenced guide. Follow evidence.document_id to the page or cells. Then check decisions.actor_id, actor_role, reason, decided_at and the related audit timeline. An audit event alone cannot establish a decision.

## 3. Apply the rules in order

The client confirmed the loss-history window, TIV authority bands and referral of guide exceptions. The commercial appetite lists and the GL threshold below are fictional pilot assumptions. The client did not supply the 22-page guide.

### Step A · Check the documents and applicant

A readable application, broker contact, applicant name, primary operation, requested lines, start date and revenue are required in the pilot. Match names and recognized references across attachments. Reject mixed applicants. Hold unsupported layouts, extra PDF pages and unresolved discrepancies for human checking. The pilot reads supplied text PDFs and the Locations worksheet. Scanned files need a later OCR step.

### Step B · Validate claims history

The report must contain a nonnegative claim count, even when zero. Require five full years of continuous history and an issue date within 90 days of review. The observation end must follow or equal the start, and cannot be after issuance. Future issue dates fail. Use Eastern calendar dates in the shared inbox. The separate sample replay uses December 31, 2026.

- December 1, 2021 through November 30, 2026 covers five years when both end dates are included.
- A report issued October 2, 2026 is exactly 90 days old on December 31, 2026. October 1 is 91 days old.
- A missing report and a report with zero claims produce different results. The former causes a hold.
- The template provides one stated period. The parser cannot independently establish whether a carrier omitted a policy year inside that period.

### Step C · Reconcile property and liability

For property, add building and contents values for every location. Compare the computed sum with any stated row totals, the workbook total and the application. A difference triggers C-02. Never average the figures or choose the larger by default. A broker confirmation needs a source, actor and written reason, and must support one of the submitted amounts. The interactive correction flow currently exists only for sample replies. For GL alone, skip the property schedule and require a positive per-occurrence liability limit.

### Step D · Check appetite exceptions

| Rule | Fictional pilot assumption | Treatment |
| --- | --- | --- |
| E-01 | Book distribution, office supply distribution, precision parts manufacturing, commercial laundry and interior design consulting are in scope. | Other known operations, including tower crane rental with operators, require referral. A missing operation puts the case on hold. |
| E-02 | Property locations in TX, OR, FL, OH and WI are in scope. | An out-of-list state requires referral. Missing states need clarification. |
| E-03 | All sites use masonry or noncombustible construction. | Other stated construction requires referral. A missing construction type causes a hold. |
| G-02 | The GL limit is up to $2M per occurrence. | Exactly $2M passes this check. $2,000,001 requires a human referral. |

The current lists are narrow so every demonstration result can be explained. A missing item takes priority over referral, with any known exception retained. After evidence is complete, only a person can record the referral. Even the chief cannot bypass that step.

### Step E · Identify who may quote

Total insured value (TIV) is the confirmed whole-dollar property total. It excludes annual revenue and the GL limit. The bands below apply to an otherwise complete case within appetite.

| Confirmed TIV | Minimum person who may quote | Example |
| --- | --- | --- |
| Up to and including $10,000,000 | Underwriter | $10,000,000 stays here |
| Above $10,000,000 through $50,000,000 inclusive | Senior underwriter | $10,000,001 and $50,000,000 both qualify |
| Above $50,000,000 | Chief Underwriting Officer | $50,000,001 requires the chief |

A GL-only case within the pilot limit uses ordinary authority. An unresolved property total has no verified quoting authority. Exceeding a person's limit changes which person may quote. A guide exception requires referral regardless of seniority.

### Step F · Enforce human control and preserve history

C-01 covers incomplete or unsupported evidence. L-05 flags a short history. L-90 flags freshness or date problems. C-02 records reconciliation. P-10 and P-50 identify the higher authority tiers. S-01 means ordinary review is possible. No finding is a quote or a decline.

An insert into decisions needs an active underwriter, senior or chief and a nonblank rationale. The database rejects a superseded review, an unresolved hold, an expired report, duplicate actions and insufficient quotation authority. A guide exception permits only refer. The pilot applies these blocks to the first decision. A referred review can receive separate assignment and resolution events in audit_events. Only the assigned senior or chief, distinct from the initial referrer, can resolve it. Resolution rechecks authority and report age. If a loss report expires during referral, an assistant may verify a replacement loss history PDF. It creates a new evidence revision on the same submission. Assignment and resolution events remain attached to the original referral and record the current evidence review ID. The application checks for a decision across the submission's revisions before allowing new work. See the README for the pilot assumptions. Assistants and compliance users cannot make decisions.

Rows for the evidence, guides, reviews, outcomes and audit trail reject ordinary updates and deletes. These controls preserve a history for the app. A database administrator with the power to change schema and triggers remains privileged. This is a pilot, with no claim of certified regulatory compliance.

## 4. Work through two real test packets

**Birchway Office Supply.** The application on page 1 says $8,400,000. Locations!D7:E9 totals $10,800,000. The $2,400,000 difference crosses the ordinary authority boundary. The result is HOLD with VALUE_CONFLICT. If the broker later confirms the schedule, $10.8M needs a senior underwriter. No quote is generated.

**Cedar Books LLC.** The application and schedule agree at $10M. The GL limit is $2M. A five-year report explicitly states zero claims. On the demonstration date both limits are inclusive. The case is ready for STANDARD_REVIEW. Only an authorized underwriter can make the next decision.

## 5. Verify or reproduce the checks

Run `npm test` for the parser, authority, approval, immutability and database tests. They use a disposable local PostgreSQL engine and do not alter Neon.

For the connected check, configure the environment described in README.md. Build the app with `npm run build`. Then run `npm run test:services` for Birchway or `npm run test:services -- --cedar` for Cedar. The script starts Next.js on loopback, signs in, writes a synthetic packet if absent, checks a duplicate, signs out, reopens the case and compares every original. It then stops the test server. The first run leaves the synthetic case in the shared queue. A later run reuses the existing review. As the supplied reports age, a new submission after their validity period should be held until a fresh report is supplied.

This read-only query shows where the numbers came from. Change the reference to TF-1043 for Cedar.

```sql
select s.number, s.reference, r.revision, r.guide_version,
       r.result->>'finding' as recommendation,
       e.field, e.value, d.filename, e.locator
from tarnfield.submissions s
join tarnfield.reviews r on r.submission_id = s.id
join tarnfield.evidence e on e.review_id = r.id
join tarnfield.documents d on d.id = e.document_id
where s.reference = 'TF-1047'
order by r.revision, d.filename, e.field;
```

## 6. Where Lyzr fits

The next phase can use an agent to build a short underwriting brief from the review and evidence. It should cite the document and locator for every material assertion and return unresolved issues to the assistant. Validate its output before display. Keep the database credential, staff keys and decision operations outside the agent's tools. This build uses deterministic document and policy checks. It does not call a live Lyzr agent.
