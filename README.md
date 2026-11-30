# FirmFlow (local pilot build)

A workspace for CA, CS and compliance firms: client engagements, a staff → manager → partner approval chain,
job conversations, draft invoices, and a **document assistant** that answers questions about uploaded files
with page references. Built by LambTech from the *FirmFlow: product requirements and path to pilot* draft.

Everything runs on this PC: the app, the database, uploaded files, and the AI model (through Ollama).
**Use fictional data only.** This is a pilot build, not a production system (see "Limits" below).

---

## Run it

Prerequisites (already installed on this PC): Node.js 22+, and the Ollama app with the `qwen3.5:9b` model.

```bash
cd C:\Users\BARNAK\Desktop\FirmFlow
npm install        # first time only
npm run dev
```

Open **http://localhost:3100** and sign in. On first start the app creates its database in **`Desktop\FirmFlow-data`** (beside this folder) with
fictional users, clients and engagements.

| Account | Email | Role |
|---|---|---|
| Asha Verma | `admin@firmflow.local` | Administrator |
| Rohan Mehta | `partner@firmflow.local` | Partner |
| Neha Kapoor | `manager@firmflow.local` | Manager |
| Arjun Rao | `arjun@firmflow.local` | Staff |
| Priya Iyer | `priya@firmflow.local` | Staff |

All seeded accounts share the demo password set as `SEED_PASSWORD` in `lib/db.ts`; the sign-in page's
account shortcuts fill it in for you. Add more (fictional) people from the **Team** page.

Make sure the **Ollama app is running** before using the assistant; the assistant page shows a green
status when it can reach the model.

### Useful commands

| Command | What it does |
|---|---|
| `npm run dev` | Start FirmFlow at http://localhost:3100 |
| `npm run reset` | Delete the database and uploads (stop the app first); the next start re-seeds |
| `npm run sample` | Re-create `samples/trading-statement-fy26.pdf` and its expected answers |
| `npm run build` then `npm start` | Faster production mode, same port |

---

## How it works

### Standard automation: the compliance calendar

1. **Clients → Add client** (or open a client and *Edit profile*): entity type, GST filing (monthly, QRMP,
   composition), income tax return type, and ticks for GSTR-9/9C, LUT, TDS/TCS, advance tax, statutory audit,
   books/MIS, DPT-3, MSME-1, PF/ESI. Pick the partner, manager and default staff member.
2. FirmFlow generates every recurring filing for the previous and current financial year with its statutory due
   date (rules in `lib/compliance/rules.ts`). New years are added automatically.
3. Each item **opens for work** a set number of days before its due date (default 10) and appears in
   *Compliance → Open now* and on the assignee's dashboard.
4. Workflow per item: start → submit → manager approves or returns with a reason → **record filing** with the
   acknowledgement / ARN / SRN number. Managers can reassign, change a due date (e.g. when an extension is
   notified) or mark an item not applicable. Every step is recorded in the item's history.

### Special automation: tickets

A manager, partner or admin raises a ticket for a client (title, brief, assignee, priority, due date). The
assignee starts it, attaches the client's records (they can be questioned in the document assistant), and
**reports the result** with time spent. The person who raised it resolves it or reopens it with a reason. Notes
and history are kept on the ticket.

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

**Try it:** upload `samples/trading-statement-fy26.pdf` (20 pages, 240 trades) and ask *"What is the total gain
or loss?"*. The correct figures are in `samples/trading-statement-fy26.expected.json`.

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
    engagements/            list, new, and [id] detail (tasks, stages, chat, documents, invoice, history)
    assistant/              document assistant
    team/                   admin: members and roles
  api/                      JSON endpoints used by the pages (all permission-checked)
components/                 UI (styled like the LambTech website; reactbits/ = React Bits components)
lib/
  db.ts                     SQLite schema + fictional seed data
  auth.ts, password.ts      sessions (httpOnly cookie) and scrypt password hashes
  access.ts                 who can see which engagement
  workflow.ts               every state change + history
  documents.ts              uploads and document access
  docs/parse.ts             file → pages
  docs/indexer.ts           background page reading with the model
  docs/answer.ts            question answering (code does the maths)
  ai/provider.ts            Ollama / Anthropic connector
lib/compliance/rules.ts     statutory filing rules and due dates (edit here when the law changes)
lib/compliance/service.ts   client profiles, calendar generation, compliance workflow
lib/tickets.ts              tickets (special automation)
lib/schema-v2.ts            newer tables and one-time upgrades of an existing database
..\FirmFlow-data\          database and uploads (created at runtime, outside the project; FIRMFLOW_DATA_DIR overrides)
samples/                    test document with known answers
scripts/                    reset and sample generators
```

Database: Node's built-in SQLite (`node:sqlite`), so there is nothing extra to install. It prints an
"experimental" warning on start; that's expected.

---

## Limits (read before showing anyone)

- Due dates follow the statutory calendar as of November 2026; government extensions are not applied
  automatically (change the item's due date). QRMP GSTR-3B uses the 22nd for all states. Director KYC is a
  yearly reminder to check each director's three-year cycle, not tracked per director.
- No email or WhatsApp reminders yet; reminders are the dashboard and the compliance lists.

- **Not for real client data.** There's no encryption at rest, no backups, no audit of file access, and no
  security review. The PRD's data-handling items must be agreed and built before a real pilot.
- Users are added by an admin with a password; there's no email invite, password reset or 2FA.
- No department channels or direct messages yet; only per-engagement conversations.
- No WhatsApp/email, ERPNext or Tally integration; invoices are drafts only and are never sent.
- No OCR for scans. Model extraction can still miss or misread figures; always check the cited pages.
- Single machine, single process. Not designed for many simultaneous users.
