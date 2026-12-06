import type { DatabaseSync } from "node:sqlite";
import { DEFAULT_RULES, fyOf, generate, type Profile, type Rule } from "./compliance/rules";
import { DEFAULT_BLUEPRINTS } from "./blueprints";

/**
 * Schema version 4 (the CA automation rebuild):
 *   - due-date rules and notified extensions as data (compliance_rules, due_overrides)
 *   - template forms (form_records) and workflow blueprints with per-item stages
 *   - ticket billing: client invoice drafts and worker payout statements
 *   - the AI agent's conversation and its proposed actions
 * Runs on every start: tables use IF NOT EXISTS, columns are added only if missing,
 * and the one-time steps are guarded by PRAGMA user_version. Existing data is kept.
 */
export const SCHEMA_VERSION = 4;

const SCHEMA_V4 = `
CREATE TABLE IF NOT EXISTS compliance_rules (
  key TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  title TEXT NOT NULL,
  area TEXT NOT NULL,
  frequency TEXT NOT NULL,
  applies TEXT NOT NULL DEFAULT '',
  due_day INTEGER NOT NULL DEFAULT 1,
  due_months INTEGER NOT NULL DEFAULT 0,
  last_day INTEGER,
  last_months INTEGER,
  agm_days INTEGER NOT NULL DEFAULT 0,
  event_days INTEGER NOT NULL DEFAULT 0,
  event_label TEXT NOT NULL DEFAULT '',
  labels TEXT NOT NULL DEFAULT '',
  label_shift INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  notes TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 0,
  updated_by INTEGER REFERENCES users(id),
  updated_at INTEGER NOT NULL DEFAULT 0
);

-- A notified extension: one rule, one period, a new due date for every client.
CREATE TABLE IF NOT EXISTS due_overrides (
  id INTEGER PRIMARY KEY,
  rule_key TEXT NOT NULL REFERENCES compliance_rules(key) ON DELETE CASCADE,
  period TEXT NOT NULL,
  due_date TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  UNIQUE (rule_key, period)
);

-- Filled-in templates (onboarding / KYC, engagement letter, document checklist, filing review).
-- status: draft | submitted | approved | returned
CREATE TABLE IF NOT EXISTS form_records (
  id INTEGER PRIMARY KEY,
  template TEXT NOT NULL,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  compliance_id INTEGER REFERENCES compliance_items(id) ON DELETE SET NULL,
  engagement_id INTEGER REFERENCES engagements(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  period TEXT NOT NULL DEFAULT '',
  data TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'draft',
  return_reason TEXT NOT NULL DEFAULT '',
  created_by INTEGER NOT NULL REFERENCES users(id),
  submitted_by INTEGER REFERENCES users(id),
  approved_by INTEGER REFERENCES users(id),
  approved_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS form_records_client ON form_records (client_id, template);

-- Workflow blueprints: the stages a filing goes through, who does each, and when.
-- stages: JSON [{ "title": "...", "role": "preparer" | "reviewer" | "partner", "offset": -5 }]
CREATE TABLE IF NOT EXISTS blueprints (
  key TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  codes TEXT NOT NULL,
  stages TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS item_stages (
  id INTEGER PRIMARY KEY,
  compliance_id INTEGER NOT NULL REFERENCES compliance_items(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  title TEXT NOT NULL,
  role TEXT NOT NULL,
  offset_days INTEGER NOT NULL DEFAULT 0,
  assignee_id INTEGER REFERENCES users(id),
  due_date TEXT NOT NULL,
  done_by INTEGER REFERENCES users(id),
  done_at INTEGER,
  UNIQUE (compliance_id, seq)
);

-- Drafts only: FirmFlow never sends invoices or makes payments.
CREATE TABLE IF NOT EXISTS ticket_invoices (
  id INTEGER PRIMARY KEY,
  ticket_id INTEGER NOT NULL UNIQUE REFERENCES tickets(id) ON DELETE CASCADE,
  number TEXT NOT NULL,
  description TEXT NOT NULL,
  amount INTEGER NOT NULL,
  gst_rate REAL NOT NULL DEFAULT 18,
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);

-- status: draft | approved | paid
CREATE TABLE IF NOT EXISTS worker_payouts (
  id INTEGER PRIMARY KEY,
  ticket_id INTEGER NOT NULL UNIQUE REFERENCES tickets(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  number TEXT NOT NULL,
  basis TEXT NOT NULL,
  minutes INTEGER NOT NULL DEFAULT 0,
  rate INTEGER NOT NULL DEFAULT 0,
  amount INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  approved_by INTEGER REFERENCES users(id),
  paid_on TEXT NOT NULL DEFAULT '',
  pay_ref TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS agent_messages (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user','model')),
  content TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- What the agent wants to change. Nothing happens until the user confirms.
-- status: proposed | done | cancelled | failed
CREATE TABLE IF NOT EXISTS agent_actions (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message_id INTEGER REFERENCES agent_messages(id) ON DELETE SET NULL,
  tool TEXT NOT NULL,
  args TEXT NOT NULL,
  summary TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'proposed',
  result TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
`;

export function migrateV4(conn: DatabaseSync) {
  conn.exec(SCHEMA_V4);
  const add = (table: string, column: string, def: string) => {
    const cols = conn.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    if (!cols.some((c) => c.name === column)) conn.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${def}`);
  };
  add("compliance_items", "rule_key", "TEXT");
  add("compliance_items", "source", "TEXT NOT NULL DEFAULT 'rule'"); // rule | event
  add("compliance_items", "due_locked", "INTEGER NOT NULL DEFAULT 0"); // 1 = due date set by hand; rules leave it alone
  add("compliance_items", "event_date", "TEXT NOT NULL DEFAULT ''");
  add("client_profiles", "gst_iff", "INTEGER NOT NULL DEFAULT 0");
  add("client_profiles", "sft", "INTEGER NOT NULL DEFAULT 0");
  add("client_profiles", "fema", "INTEGER NOT NULL DEFAULT 0");
  add("clients", "pan", "TEXT NOT NULL DEFAULT ''");
  add("clients", "cin", "TEXT NOT NULL DEFAULT ''"); // CIN or LLPIN
  add("users", "pay_rate", "INTEGER NOT NULL DEFAULT 0"); // ₹ per hour, default for ticket payouts
  add("tickets", "client_billing", "TEXT NOT NULL DEFAULT 'hourly'"); // hourly | fixed | none
  add("tickets", "client_amount", "INTEGER NOT NULL DEFAULT 0"); // ₹ per hour, or the fixed fee
  add("tickets", "worker_basis", "TEXT NOT NULL DEFAULT 'hourly'"); // hourly | fixed | none
  add("tickets", "worker_amount", "INTEGER NOT NULL DEFAULT 0"); // ₹ per hour, or the fixed payout

  const v = (conn.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
  if (v >= SCHEMA_VERSION) return;
  conn.exec("BEGIN");
  try {
    seedRules(conn);
    seedBlueprints(conn);
    backfillRuleKeys(conn);
    seedDemoBilling(conn);
    conn.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
    conn.exec("COMMIT");
  } catch (e) {
    conn.exec("ROLLBACK");
    throw e;
  }
}

const RULE_COLS = [
  "key", "code", "title", "area", "frequency", "applies", "due_day", "due_months", "last_day", "last_months",
  "agm_days", "event_days", "event_label", "labels", "label_shift", "enabled", "notes", "sort",
] as const;

function seedRules(conn: DatabaseSync) {
  const ins = conn.prepare(
    `INSERT OR IGNORE INTO compliance_rules (${RULE_COLS.join(", ")}, updated_at) VALUES (${RULE_COLS.map(() => "?").join(", ")}, ?)`,
  );
  for (const r of DEFAULT_RULES) ins.run(...RULE_COLS.map((c) => r[c] as string | number | null), Date.now());
}

function seedBlueprints(conn: DatabaseSync) {
  const ins = conn.prepare("INSERT OR IGNORE INTO blueprints (key, title, codes, stages, sort, updated_at) VALUES (?,?,?,?,?,?)");
  DEFAULT_BLUEPRINTS.forEach((b, i) => ins.run(b.key, b.title, b.codes.join(","), JSON.stringify(b.stages), i + 1, Date.now()));
}

/** Links existing calendar items to the rule that produced them, so rule edits and extensions reach them. */
function backfillRuleKeys(conn: DatabaseSync) {
  const rules = conn.prepare("SELECT * FROM compliance_rules").all() as Rule[];
  const profiles = conn.prepare("SELECT * FROM client_profiles").all() as (Profile & { client_id: number })[];
  const d = new Date();
  const fy = fyOf(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`);
  const set = conn.prepare("UPDATE compliance_items SET rule_key = ? WHERE client_id = ? AND code = ? AND period = ? AND rule_key IS NULL");
  for (const p of profiles)
    for (const year of [fy - 1, fy])
      for (const it of generate(rules, p, year)) set.run(it.rule_key, p.client_id, it.code, it.period);
}

/** Demo hourly rates and ticket billing terms for the fictional accounts. */
function seedDemoBilling(conn: DatabaseSync) {
  const rate = conn.prepare("UPDATE users SET pay_rate = ? WHERE email = ? AND pay_rate = 0");
  rate.run(450, "arjun@firmflow.local");
  rate.run(650, "priya@firmflow.local");
  rate.run(1200, "manager@firmflow.local");
  conn.exec(`UPDATE tickets SET client_billing = 'hourly', client_amount = 2500,
               worker_basis = 'hourly', worker_amount = COALESCE((SELECT pay_rate FROM users u WHERE u.id = tickets.assignee_id), 0)
             WHERE client_amount = 0 AND worker_amount = 0`);
}
