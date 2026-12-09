# FirmFlow (local pilot build)

A CA practice automation app. **Standard automation** runs recurring compliance from editable due-date rules,
with template forms, workflow stages and an AI agent (Google Gemini). **Special automation** is ticket-based work
handed out by a manager, reported back by the worker, and billed: a client invoice and a worker payout are drafted
when the ticket is resolved. Engagements and the **document assistant** from the first build are still here. Built by LambTech from the *FirmFlow: product requirements and path to pilot* draft.

The app, the database, uploaded files and the document assistant's model (Ollama) run on this PC. **The Agent is the
exception:** what you type to it, the data its tools look up, and the text of any PDF you attach to it for testing are
sent to Google's Gemini API (see "AI agent").
**Use demo data only.** This is a pilot build, not a production system (see "Limits" below).

---

## Run it

Prerequisites (already installed on this PC): Node.js 22+, and the Ollama app with the `qwen3.5:9b` model.

```bash
cd C:\Users\BARNAK\Desktop\FirmFlow
npm install        # first time only
npm run dev
```

Open **http://localhost:3100** and sign in (the hosted demo is at **https://firmflow.lambtech.in**). On first start the app creates its database in **`Desktop\FirmFlow-data`** (beside this folder) with
demo users, clients and engagements.

| Account | Email | What they are | Access |
|---|---|---|---|
| Prasad Akhani | `admin@firmflow.local` | Partner (FCA) | Administrator |
| Kenil Thakkar | `partner@firmflow.local` | Partner (FCA, DISA, Registered Valuer) | Administrator |
| Saunak Santoki | `manager@firmflow.local` | Chartered Accountant (ICAI Member) | Manager |
| Maulik Shah | `maulik@firmflow.local` | CA Finalist (Group-2 Cleared) | Administrator |
| Janvi Sabhaya | `janvi@firmflow.local` | CA Finalist | Staff |

The rest of the team (Niranjan Gupta, Aakash Prajapati, Gautam Dabhi, Hitesh Chaudhary, Mayur Thakkar, Shlok
Upmanyu, Navin Panwar, Hemant Suthar) sign in with `firstname@firmflow.local`. Arpit Parikh, Mohammad Ubaid and
Sambhav Raichandani are listed but not active (outside the firm). The full list, with titles, is `lib/roster.ts`.

All seeded accounts share the demo password set as `SEED_PASSWORD` in `lib/db.ts`. For demos, the seven account
cards on the sign-in page sign straight in with one click and no password (set `FIRMFLOW_ONE_CLICK=off` to turn
that off); everyone else on the team signs in with their email and the password. Add more people from **Team and roles** in the avatar menu (top right).

Make sure the **Ollama app is running** before using the assistant; the assistant page shows a green
status when it can reach the model.

To use the **AI Assistant**'s firm-data side, create a key in Google AI Studio, paste it after `GEMINI_API_KEY=` in
`FirmFlow\.env.local` (the file is already there and is ignored by git), and restart `npm run dev`. Everything else
works without it.

### Useful commands

| Command | What it does |
|---|---|
| `npm run dev` | Start FirmFlow at http://localhost:3100 |
| `npm run reset` | Delete the database and uploads (stop the app first); the next start re-seeds |
| `npm run samples` | Re-create the sample files in `public/samples` and their expected answers |
| `npm run build` then `npm start` | Faster production mode, same port |

### Hosted demo (Vercel)

The repo deploys to Vercel as a **demo that resets**. Vercel has no lasting disk, so each server instance seeds
its own database in the temp folder and loses it when the instance stops: anything added on the hosted copy
(tickets, forms, uploads, edits) can disappear after a few idle minutes, or not show up if a request lands on
another instance. Sign-in uses signed cookies there, so it survives those restarts. The document assistant needs
Ollama on this PC and doesn't work hosted.

Set these in the Vercel project (Settings → Environment Variables), then redeploy:

| Variable | Needed | What it does |
|---|---|---|
| `FIRMFLOW_DEMO_PASSWORD` | Yes | Password for the seeded accounts on the hosted copy. The default one is public in this repo, so the hosted copy refuses it; until this is set, nobody can sign in. |
| `FIRMFLOW_ONE_CLICK` | Optional | One-click sign-in from the seven demo account cards is on by default: anyone with the link can open the demo as any of them, administrators included. Set to `off` to make everyone type the password. |
| `GEMINI_API_KEY` | Optional | Turns on the AI Assistant's firm-data side. Anyone who can sign in can spend it. |

**Team chat on the hosted copy:** each server instance has its own database, so two people can land on different
instances and not see each other's messages. Chat demos properly on this PC (or once FirmFlow has a shared
database).

---

## How it works

The top bar has six tabs: **Dashboard, Clients, Work, Templates, Billing, AI Assistant**, plus **Chat** and the
avatar menu (Team and roles, Due-date rules, Sign out).

- **Work** lists everything open for your clients behind filter pills: *All*, *Recurring filings* (the compliance
  calendar), *Engagements* and *Tickets*. Each kind keeps its own data, rules and detail page; old links to
  `/compliance`, `/engagements` and `/tickets` open the matching filter.
- **AI Assistant** has two sides, picked at the top: *Clients, filings and the books* (the Gemini agent, below) and
  *Ask a document* (the local document assistant, with page citations). The **Ask AI** button bottom right opens
  the agent from any screen.
- **Chat** is firm-wide: public channels (#general, #gst-desk, #audit-season to start; anyone can add one) and
  direct messages between two people. `@Name` mentions are highlighted and ticket numbers like `T-0002` link to
  the ticket. Messages refresh every few seconds and the header shows unread counts. Nothing leaves FirmFlow.

### Standard automation

**Due dates are rules, not fixed dates.** *Work → Recurring filings → Rules and extensions* lists 45 rules (GST, TDS/TCS, advance
tax, income tax, ROC/LLP, payroll, FEMA/RBI, and event-based filings), each with its due day, months after the
period, a different date for the last period of the year if needed, and the client conditions it applies to.
- Edit a rule and every client's open filings move with it.
- When CBDT, CBIC or MCA extends a date, record the **notified extension** (filing + period + new date + circular
  reference): every open filing for that period moves, and withdrawing it moves them back.
- Dates changed by hand on a filing are left alone; filed items never move.

1. **Clients → Add client** (or *Edit profile*): entity type, GST scheme (and IFF), ITR type, and ticks for
   GSTR-9/9C, LUT, TDS/TCS, advance tax, SFT, statutory audit, books, DPT-3, MSME-1, PF/ESI, FEMA. Pick the partner,
   manager and default staff member. FirmFlow generates the previous and current year's filings from the rules.
2. **Record an event** on the client page (director change, allotment, charge, auditor appointment, FC-GPR…) to add
   the event-based filing with its due date.
3. Each filing follows a **workflow blueprint** (Monthly GST, Quarterly TDS, Advance tax, ITR/Tax audit, ROC/LLP):
   stages with a preparer, reviewer or partner and a due-date offset, shown on the filing and on each person's
   dashboard as *Your next steps*. Blueprints are edited on the **Templates** page.
4. Workflow per filing: start → submit → manager approves or returns → **record filing** with the ARN / SRN.

**Templates** (one form engine, four forms, each with draft → submit → sign-off or return):
- *Client onboarding and KYC*: entity profile, PAN / GSTIN / CIN / TAN, DSC holders and portal authorisations
  (who and whether, **never passwords**), conflict and KYC checks, intake. PAN and GSTIN are checked on submit.
- *Engagement letter and fee sheet*: fee schedule prefilled from the client's profile, billing terms, scope.
- *Document collection checklist*: per-period documents with Pending / Received / Not needed, and a reminder
  drafted from what's missing (copy it; FirmFlow doesn't send it). Can't be closed while anything is pending.
- *Filing and audit review checklist*, opened from a filing: reconciliation checks (each issue needs a note),
  working papers, UDIN and filing reference, partner approval.

### AI agent (Gemini)

The AI Assistant's **firm-data side** (and the Ask AI drawer) answers questions and prepares work using tools that apply the signed-in user's permissions:
the compliance calendar (the only source of due dates), client lists and forms, and the **firm's database**.
The firm's real database isn't connected yet, so `lib/firmdb.ts` stands in for it: a separate, read-only SQLite
file (`FirmFlow-data\firm-source.db`) of 8 demo entities with registrations, directors, three years of
financials, monthly GST figures (books vs GSTR-2B) and quarterly TDS. GSTR-3B and TDS workings are computed in
code; the model only quotes them. To connect the real database later, replace the functions in that one file.

The agent **can't change anything itself.** It can propose a ticket, a form or an event filing; the proposal
shows a summary written by FirmFlow (not by the model) with Confirm and Cancel, and only the person who asked can
confirm it, once. Confirmed proposals run through the same checks as the buttons.

Sent to Google: your messages, the agent's earlier answers in the conversation, and the tool results. Not sent:
documents uploaded to FirmFlow's files, DSC or portal details. Model: `GEMINI_MODEL` (default `gemini-3.5-flash-lite`).

**Ask a PDF with Gemini (testing).** The agent has an **Attach PDF** button (up to 4 MB, digital PDFs). FirmFlow
reads the PDF's text and keeps it in the browser tab; each question sends that text and the question to Gemini in
one call with no tools, so nothing in the PDF can trigger a proposal. Nothing is stored, which is why it also works
on the hosted demo. When an answer needs a total, Gemini lists the figures and FirmFlow's code adds them up. The
PDF's text goes to Google, so use test documents only (`lib/pdfask.ts`). On the firm's PC, the local-model
**Ask a document** assistant remains the way to ask real documents without them leaving the PC.

### Special automation: tickets and billing

A manager, partner or admin raises a ticket for a client (brief, assignee, priority, due date) with **billing
terms**: what to charge the client (per hour of logged time, fixed, or not billed) and what to pay the worker
(per hour at their rate, fixed, or not paid separately). The assignee starts it, attaches records, and **reports
the result** with time spent; the raiser resolves it or reopens it with a reason.

On resolve FirmFlow drafts a **client invoice** (`INV-T-…`, plus 18% GST) and a **worker payout statement**
(`PAY-T-…`). On **Billing**, a partner approves the payout, pays it outside FirmFlow, and records the date and
reference. Staff see only their own payouts; nobody approves their own. Invoices and payouts are drafts: nothing
is sent or paid from FirmFlow.

### Roles and the approval chain

1. A **partner** (or admin) creates an engagement: client, manager, deadline, fee, instructions.
2. The **manager** breaks it into tasks and assigns staff.
3. **Staff** start and submit their tasks.
4. The manager **approves** each task or **returns** it with a reason.
5. When every task is approved, the manager **sends it to the partner**.
6. The partner gives **final approval** (ready to bill) or returns it with a reason.
7. The partner or manager prepares a **draft invoice**. Nothing is ever sent.

Every step is checked **on the server** (not just hidden in the UI) and written to a history table with who
and when. Staff only see engagements where they have a task; managers and partners see their own;
administrators see everything.

### Document assistant

```
upload → split into pages → model reads pages 1–2 → layout learned and confirmed → other pages read by code
        (pages that don't fit are read by the model) → every amount and fact stored with its page number
question → model decides: calculation or lookup?
   calculation → CODE filters the stored figures and does the arithmetic → model phrases the answer
   lookup      → best-matching pages are found → model answers only from them, citing pages
```

- **The AI never does the arithmetic.** Totals, counts and averages are computed in code from the figures read
  off each page, and shown in a green "Calculated by code" box.
- Every answer lists its **source pages**; click one to see that page's text and the figures read from it.
- If nothing relevant is found, it says so instead of guessing.
- Supported files: digital PDFs, Excel `.xlsx`, Word `.docx`, CSV, text. Scanned PDFs and photos are refused
  with a clear message (no OCR yet).
- **Speed.** On this laptop (6 GB GPU shared with other apps) the local model takes **1–3 minutes per page** it
  reads. To avoid that on long files, FirmFlow has the model read pages 1–2, learns the layout (which line holds
  which figure), confirms it reproduces page 2 exactly, then reads the remaining pages with code in seconds.
  Pages that don't fit the layout, or whose rows don't add up to their printed subtotal, go back to the model.
  Repetitive documents (statements, ledgers, contract notes) therefore finish in a few minutes; irregular
  documents take the full per-page time. Closing GPU-heavy apps (games, launchers) speeds the model up.
- Questions take roughly 10–60 seconds.

**Try it:** open `trading-statement-fy26.pdf` (20 pages, 240 trades) and ask *"What is the total gain or loss?"*.
The correct figures are in `public/samples/trading-statement-fy26.expected.json`.

### Sample files for demos and testing

`public/samples` has a made-up file in every supported format, each with its known answers in
`<name>.expected.json`:

| File | Format | Pre-loaded on |
|---|---|---|
| `trading-statement-fy26.pdf` | PDF, 20 pages | ticket *Capital gain/loss on FY 2025-26 share portfolio* |
| `sales-register-5pages.pdf` | PDF, 5 pages | engagement *Tax audit FY 2025-26* |
| `invoice-apex-small.pdf` | PDF, 1 page | engagement *GST annual return FY 2025-26* |
| `purchase-register-q2.xlsx` | Excel | ticket *Reply working for GST notice (ASMT-10)* |
| `bank-statement-oct26.csv` | CSV | engagement *Statutory audit support* |
| `engagement-letter-metro.docx` | Word | engagement *ROC annual filing* |
| `client-call-notes.txt` | Text | engagement *GST annual return FY 2025-26* |

- **Already read.** Every copy of FirmFlow, the hosted demo included, starts with these attached where the table
  says, already read, so the documents and their questions can be shown at once. The figures are what the local
  model read from them (`lib/sample-docs.json`, made by `scripts/export-sample-docs.mjs`).
- **Use a sample** sits next to every upload (the document assistant, engagement documents, ticket files and the
  agent's Attach PDF). It uploads the chosen sample through the normal upload, or downloads it.
- **On the hosted demo** there is no local model, so a sample uploaded there comes in already read (recognised by
  its SHA-256), and questions about the samples are answered by Gemini. Only the samples take that path: they're
  made-up data. Any other file still needs FirmFlow on the office PC.
- To change the samples: edit the generators in `scripts/`, run `npm run samples`, upload the new files on a PC
  with the local model, then run `node scripts/export-sample-docs.mjs`.

### Switching the AI engine (optional)

Copy `.env.example` to `.env.local` and edit it:

```bash
# Local (default): files never leave the PC
AI_PROVIDER=ollama
OLLAMA_MODEL=qwen3.5:9b        # qwen3.5:4b-q8_0 is faster but less reliable
OLLAMA_NUM_CTX=8192

# Or Claude via the Anthropic API (faster, stronger; files are sent to Anthropic, billed per use)
# AI_PROVIDER=anthropic
# ANTHROPIC_API_KEY=sk-ant-...
# ANTHROPIC_MODEL=claude-sonnet-5-5
```

Restart `npm run dev` after changing it. The Anthropic option is written but **untested** (no key was available).

---

## Project map

```
app/
  login/                    sign-in page
  (app)/                    everything behind sign-in
    page.tsx                dashboard
    work/                   one list of filings, engagements and tickets with filter pills
    engagements/            new, and [id] detail (tasks, stages, chat, documents, invoice, history)
    assistant/              AI Assistant: Gemini agent (firm data) and document Q&A with citations
    compliance/, rules/     filing detail with stages; rules and extensions
    templates/, forms/      templates and blueprints; one form page for every template
    tickets/, billing/      ticket detail and new; invoices and payout statements
    chat/                   team chat: channels and direct messages
    team/                   admin: members and roles
  api/                      JSON endpoints used by the pages (all permission-checked)
components/                 UI (styled like the LambTech website; reactbits/ = React Bits components)
lib/
  db.ts                     SQLite schema + demo seed data
  auth.ts, password.ts      sessions (httpOnly cookie) and scrypt password hashes
  access.ts                 who can see which engagement
  workflow.ts               every state change + history
  documents.ts              uploads and document access
  docs/parse.ts             file → pages
  docs/indexer.ts           background page reading with the model
  docs/answer.ts            question answering (code does the maths)
  ai/provider.ts            Ollama / Anthropic connector
lib/compliance/rules.ts     rule engine and the default rules (copied into the database; edit them in the app)
lib/compliance/service.ts   client profiles, calendar generation, compliance workflow
lib/tickets.ts              tickets (special automation)
lib/billing.ts              ticket invoices and worker payouts
lib/templates.ts, forms.ts  template definitions and the form workflow
lib/blueprints.ts           default workflow blueprints
lib/agent.ts, ai/gemini.ts  the agent's tools and loop; Gemini REST client
lib/chat.ts, schema-chat.ts team chat and its demo channels
lib/demo.ts                 demo forms, tickets, invoices, payouts and a billable engagement for a fresh database
lib/firmdb.ts               stand-in for the firm's database (demo, read-only)
lib/schema-v4.ts            tables for rules, forms, stages, billing and the agent
lib/schema-v2.ts            newer tables and one-time upgrades of an existing database
..\FirmFlow-data\          database and uploads (created at runtime, outside the project; FIRMFLOW_DATA_DIR overrides)
public/samples/             sample files in every format, with known answers (lib/sample-files.ts lists them)
scripts/                    reset and sample generators
```

Database: Node's built-in SQLite (`node:sqlite`), so there is nothing extra to install. It prints an
"experimental" warning on start; that's expected.

---

## Limits (read before showing anyone)

- The default rules reflect the statutory calendar as of November 2026. Extensions are applied when someone
  records them on *Rules and extensions*; FirmFlow doesn't read CBDT / CBIC / MCA notifications itself. QRMP
  GSTR-3B uses the 22nd for all states. Director KYC is a yearly reminder, not tracked per director.
- The Agent has only been tested against a local stand-in for the Gemini API, not the real service; check its
  first real answers. Its figures come from the demo firm database, not from the client's books.
- No email or WhatsApp reminders yet; reminders are the dashboard and the compliance lists.

- **Not for real client data.** There's no encryption at rest, no backups, no audit of file access, and no
  security review. The PRD's data-handling items must be agreed and built before a real pilot.
- Users are added by an admin with a password; there's no email invite, password reset or 2FA.
- No department channels or direct messages yet; only per-engagement conversations.
- No WhatsApp/email, ERPNext or Tally integration; invoices, payouts and client reminders are drafts only and are
  never sent or paid. Payout TDS isn't worked out.
- No OCR for scans. Model extraction can still miss or misread figures; always check the cited pages.
- Single machine, single process. Not designed for many simultaneous users.
