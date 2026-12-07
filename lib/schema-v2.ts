import type { DatabaseSync } from "node:sqlite";
import { fyOf, rulesFor, type Profile } from "./compliance/rules";

/**
 * Schema version 2: client compliance profiles, the generated compliance
 * calendar (standard automation) and tickets (special automation).
 * Safe to run on every start: tables use IF NOT EXISTS and the demo data is
 * only added once, to a database that still has the original demo accounts.
 */
const V2_VERSION = 3; // later versions: schema-v4.ts

const SCHEMA_V2 = `
CREATE TABLE IF NOT EXISTS client_profiles (
  client_id INTEGER PRIMARY KEY REFERENCES clients(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL DEFAULT 'company',      -- company | llp | firm | individual
  gst_scheme TEXT NOT NULL DEFAULT 'monthly',       -- none | monthly | qrmp | composition
  gst_annual INTEGER NOT NULL DEFAULT 0,            -- GSTR-9 (turnover above 2 crore)
  gst_9c INTEGER NOT NULL DEFAULT 0,                -- GSTR-9C (turnover above 5 crore)
  gst_lut INTEGER NOT NULL DEFAULT 0,               -- exporter, LUT renewal
  tds INTEGER NOT NULL DEFAULT 0,
  advance_tax INTEGER NOT NULL DEFAULT 0,
  itr_type TEXT NOT NULL DEFAULT 'business',        -- none | non_business | business | audit | tp
  roc_deposits INTEGER NOT NULL DEFAULT 0,          -- DPT-3
  roc_msme INTEGER NOT NULL DEFAULT 0,              -- MSME-1
  payroll INTEGER NOT NULL DEFAULT 0,               -- PF / ESI
  accounting INTEGER NOT NULL DEFAULT 0,            -- monthly books and MIS
  statutory_audit INTEGER NOT NULL DEFAULT 0,
  agm_date TEXT NOT NULL DEFAULT '',                -- MM-DD; drives AOC-4 / MGT-7 (default 09-30)
  partner_id INTEGER REFERENCES users(id),
  manager_id INTEGER REFERENCES users(id),
  staff_id INTEGER REFERENCES users(id),
  lead_days INTEGER NOT NULL DEFAULT 10,            -- work opens this many days before the due date
  calendar_from TEXT NOT NULL,                      -- no items due before this date are generated
  updated_at INTEGER NOT NULL
);

-- status: pending | in_progress | submitted | returned | approved | filed | na
CREATE TABLE IF NOT EXISTS compliance_items (
  id INTEGER PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  title TEXT NOT NULL,
  area TEXT NOT NULL,
  period TEXT NOT NULL,
  due_date TEXT NOT NULL,
  assignee_id INTEGER REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'pending',
  note TEXT NOT NULL DEFAULT '',
  return_reason TEXT NOT NULL DEFAULT '',
  ack_number TEXT NOT NULL DEFAULT '',
  filed_on TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (client_id, code, period)
);
CREATE INDEX IF NOT EXISTS compliance_due ON compliance_items (due_date);

-- status: open | in_progress | reported | resolved | reopened
CREATE TABLE IF NOT EXISTS tickets (
  id INTEGER PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  raised_by INTEGER NOT NULL REFERENCES users(id),
  assignee_id INTEGER NOT NULL REFERENCES users(id),
  priority TEXT NOT NULL DEFAULT 'normal',          -- low | normal | high | urgent
  due_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  result TEXT NOT NULL DEFAULT '',
  minutes_spent INTEGER NOT NULL DEFAULT 0,
  reopen_reason TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  resolved_at INTEGER
);

CREATE TABLE IF NOT EXISTS ticket_messages (
  id INTEGER PRIMARY KEY,
  ticket_id INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
`;

export function migrateV2(conn: DatabaseSync) {
  conn.exec(SCHEMA_V2);
  const add = (table: string, column: string, def: string) => {
    const cols = conn.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    if (!cols.some((c) => c.name === column)) conn.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${def}`);
  };
  add("events", "compliance_id", "INTEGER");
  add("events", "ticket_id", "INTEGER");
  add("documents", "ticket_id", "INTEGER");
  const v = (conn.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
  if (v < 2) seedV2(conn);
  if (v < 3) markDemoHistory(conn);
  if (v < V2_VERSION) conn.exec(`PRAGMA user_version = ${V2_VERSION}`);
}

/** Demo profiles and tickets for the three demo clients (only if they exist and have no profile yet). */
function seedV2(conn: DatabaseSync) {
  const uid = (email: string) =>
    (conn.prepare("SELECT id FROM users WHERE email = ?").get(email) as { id: number } | undefined)?.id;
  const partner = uid("partner@firmflow.local");
  const manager = uid("manager@firmflow.local");
  const arjun = uid("hitesh@firmflow.local");
  const priya = uid("janvi@firmflow.local");
  if (!partner || !manager || !arjun || !priya) return;
  const cid = (like: string) =>
    (conn.prepare("SELECT id FROM clients WHERE name LIKE ?").get(`${like}%`) as { id: number } | undefined)?.id;
  const apex = cid("Apex Logistics");
  const zenith = cid("Zenith Supplies");
  const metro = cid("Metro Corp");
  const t = Date.now();
  const from = new Date(t - 40 * 86_400_000).toISOString().slice(0, 10);

  conn.exec("BEGIN");
  try {
    const addProfile = conn.prepare(
      `INSERT OR IGNORE INTO client_profiles (client_id, entity_type, gst_scheme, gst_annual, gst_9c, gst_lut, tds, advance_tax,
         itr_type, roc_deposits, roc_msme, payroll, accounting, statutory_audit, agm_date, partner_id, manager_id, staff_id,
         lead_days, calendar_from, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    );
    if (apex) addProfile.run(apex, "company", "monthly", 1, 1, 0, 1, 1, "audit", 1, 1, 1, 0, 1, "09-30", partner, manager, arjun, 10, from, t);
    if (zenith) addProfile.run(zenith, "firm", "qrmp", 1, 0, 1, 1, 1, "business", 0, 0, 0, 1, 0, "", partner, manager, priya, 10, from, t);
    if (metro) addProfile.run(metro, "company", "monthly", 1, 0, 0, 1, 1, "audit", 1, 0, 1, 0, 1, "09-30", partner, manager, arjun, 10, from, t);

    const addTicket = conn.prepare(
      `INSERT INTO tickets (client_id, title, description, raised_by, assignee_id, priority, due_date, status, result, minutes_spent, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    );
    const day = (n: number) => new Date(t + n * 86_400_000).toISOString().slice(0, 10);
    if (apex) {
      addTicket.run(apex, "Capital gain/loss on FY 2025-26 share portfolio",
        "Client wants the net short-term and long-term gain or loss from the broker P&L statements for FY 2025-26, net of brokerage and charges. Upload the broker statements to this ticket and use the document assistant.",
        manager, arjun, "high", day(5), "open", "", 0, t - 86_400_000, t - 86_400_000);
    }
    if (zenith) {
      addTicket.run(zenith, "Reply working for GST notice (ASMT-10) on ITC mismatch",
        "Notice flags an ITC difference between GSTR-3B and GSTR-2B for Q2. Prepare a reconciliation and draft reply points.",
        manager, priya, "urgent", day(2), "reported",
        "Difference of Rs 48,000 traced to two Zenith invoices booked in September but filed by the supplier in October. Reconciliation sheet and draft reply points attached in the notes; supplier confirmation still awaited.",
        150, t - 3 * 86_400_000, t - 3600_000);
    }
    conn.exec("COMMIT");
  } catch (e) {
    conn.exec("ROLLBACK");
    throw e;
  }
}

/**
 * Demo realism: the demo clients' filings that fell due before today are shown as already
 * filed (with a placeholder acknowledgement), except the two most recent, which stay overdue.
 * Only touches untouched items (no recorded actions) of the three demo clients.
 */
function markDemoHistory(conn: DatabaseSync) {
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const profiles = conn
    .prepare(
      `SELECT p.* FROM client_profiles p JOIN clients c ON c.id = p.client_id
       WHERE c.name LIKE 'Apex Logistics%' OR c.name LIKE 'Zenith Supplies%' OR c.name LIKE 'Metro Corp%'`,
    )
    .all() as (Profile & { client_id: number; staff_id: number | null; calendar_from: string })[];
  if (!profiles.length) return;
  const t = Date.now();
  const fy = fyOf(today);
  conn.exec("BEGIN");
  try {
    const insert = conn.prepare(
      `INSERT OR IGNORE INTO compliance_items (client_id, code, title, area, period, due_date, assignee_id, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
    );
    for (const p of profiles)
      for (const year of [fy - 1, fy])
        for (const r of rulesFor(p, year)) if (r.due >= p.calendar_from) insert.run(p.client_id, r.code, r.title, r.area, r.period, r.due, p.staff_id, t, t);
    const ids = profiles.map((p) => p.client_id);
    const past = conn
      .prepare(
        `SELECT id, client_id, due_date FROM compliance_items
         WHERE client_id IN (${ids.map(() => "?").join(",")}) AND status = 'pending' AND due_date < ?
           AND NOT EXISTS (SELECT 1 FROM events e WHERE e.compliance_id = compliance_items.id)
         ORDER BY due_date DESC, id DESC`,
      )
      .all(...ids, today) as { id: number; client_id: number; due_date: string }[];
    const file = conn.prepare("UPDATE compliance_items SET status = 'filed', ack_number = ?, filed_on = ?, updated_at = ? WHERE id = ?");
    past.slice(2).forEach((it, i) => {
      const filed = new Date(`${it.due_date}T00:00:00`);
      filed.setDate(filed.getDate() - 1 - (i % 3));
      const on = `${filed.getFullYear()}-${String(filed.getMonth() + 1).padStart(2, "0")}-${String(filed.getDate()).padStart(2, "0")}`;
      file.run(`DEMO-${it.client_id}${it.due_date.replace(/-/g, "")}${String(it.id).padStart(4, "0")}`, on, t, it.id);
    });
    conn.exec("COMMIT");
  } catch (e) {
    conn.exec("ROLLBACK");
    throw e;
  }
}
