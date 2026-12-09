import "server-only";
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { hashPassword } from "./password";
import { migrateV2 } from "./schema-v2";
import { migrateV4, SCHEMA_VERSION } from "./schema-v4";
import { migrateChat } from "./schema-chat";
import { migrateRoster } from "./schema-roster";
import { ROSTER } from "./roster";

/** Bumped when a migration is added, so a running dev server re-runs them on its open connection. */
const APP_SCHEMA = SCHEMA_VERSION * 100 + 4;

/**
 * Data lives beside the project (Desktop\FirmFlow-data), not inside it: the dev
 * server watches the project folder, and SQLite touching its files on every
 * read made pages reload in a loop. Override with FIRMFLOW_DATA_DIR.
 *
 * Hosted on Vercel there is no lasting disk: each server instance seeds its own copy in the temp folder,
 * and it is gone when the instance stops. That makes the hosted copy a demo that resets.
 */
export const HOSTED = Boolean(process.env.VERCEL);
export const DATA_DIR =
  process.env.FIRMFLOW_DATA_DIR || (HOSTED ? path.join(os.tmpdir(), "firmflow-data") : path.resolve(process.cwd(), "..", "FirmFlow-data"));
const LEGACY_DATA_DIR = path.join(process.cwd(), "data");

/** One-time move: copies an older ./data folder to the new location if that is still empty. */
function adoptLegacyData() {
  if (process.env.FIRMFLOW_DATA_DIR || HOSTED) return;
  if (fs.existsSync(path.join(DATA_DIR, "firmflow.db"))) return;
  if (!fs.existsSync(path.join(LEGACY_DATA_DIR, "firmflow.db"))) return;
  fs.cpSync(LEGACY_DATA_DIR, DATA_DIR, { recursive: true });
  console.log(`FirmFlow: copied existing data from ${LEGACY_DATA_DIR} to ${DATA_DIR}`);
}
export const UPLOAD_DIR = path.join(DATA_DIR, "uploads");

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('admin','partner','manager','staff')),
  title TEXT NOT NULL DEFAULT '',
  department TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  gstin TEXT NOT NULL DEFAULT '',
  contact TEXT NOT NULL DEFAULT ''
);

-- status: open (work in progress) | partner_review | approved (ready to bill)
CREATE TABLE IF NOT EXISTS engagements (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  partner_id INTEGER NOT NULL REFERENCES users(id),
  manager_id INTEGER NOT NULL REFERENCES users(id),
  deadline TEXT NOT NULL,
  instructions TEXT NOT NULL DEFAULT '',
  fee INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'open',
  return_reason TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

-- status: todo | in_progress | submitted | returned | approved
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY,
  engagement_id INTEGER NOT NULL REFERENCES engagements(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  assignee_id INTEGER NOT NULL REFERENCES users(id),
  due_date TEXT NOT NULL,
  instructions TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'todo',
  return_reason TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);

-- Append-only history of significant actions (who, what, when).
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY,
  engagement_id INTEGER REFERENCES engagements(id) ON DELETE CASCADE,
  task_id INTEGER,
  user_id INTEGER NOT NULL REFERENCES users(id),
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY,
  engagement_id INTEGER NOT NULL REFERENCES engagements(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- A document belongs to an engagement, or (engagement_id NULL) to its uploader only.
-- status: queued | indexing | ready | failed
CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY,
  engagement_id INTEGER REFERENCES engagements(id) ON DELETE CASCADE,
  owner_id INTEGER NOT NULL REFERENCES users(id),
  filename TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  kind TEXT NOT NULL,
  page_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'queued',
  error TEXT NOT NULL DEFAULT '',
  patterns TEXT NOT NULL DEFAULT '',
  pattern_state TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

-- One row per page (or sheet / section). status: pending | done | failed
CREATE TABLE IF NOT EXISTS doc_pages (
  doc_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  page_no INTEGER NOT NULL,
  text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  error TEXT NOT NULL DEFAULT '',
  method TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (doc_id, page_no)
);

-- Figures the model found on each page. Arithmetic is done on these in code.
CREATE TABLE IF NOT EXISTS doc_items (
  id INTEGER PRIMARY KEY,
  doc_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  page_no INTEGER NOT NULL,
  kind TEXT NOT NULL,
  label TEXT NOT NULL,
  amount REAL NOT NULL,
  date TEXT NOT NULL DEFAULT '',
  party TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS doc_facts (
  doc_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  page_no INTEGER NOT NULL,
  field TEXT NOT NULL,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS assistant_messages (
  id INTEGER PRIMARY KEY,
  doc_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  role TEXT NOT NULL CHECK (role IN ('user','assistant')),
  content TEXT NOT NULL,
  meta TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);

-- Drafts only: FirmFlow never sends invoices.
CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY,
  engagement_id INTEGER NOT NULL UNIQUE REFERENCES engagements(id) ON DELETE CASCADE,
  number TEXT NOT NULL,
  amount INTEGER NOT NULL,
  gst_rate REAL NOT NULL DEFAULT 18,
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);
`;

type GlobalDb = typeof globalThis & { __firmflowDb?: DatabaseSync; __firmflowSchema?: number };

/** One shared connection per server process (survives dev hot reloads). */
export function db(): DatabaseSync {
  const g = globalThis as GlobalDb;
  if (g.__firmflowDb && g.__firmflowSchema === APP_SCHEMA) return g.__firmflowDb;
  let conn = g.__firmflowDb;
  if (!conn) {
    adoptLegacyData();
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    conn = new DatabaseSync(path.join(DATA_DIR, "firmflow.db"));
    // Wait for a lock instead of failing at once: build workers and the dev server can open the file together.
    conn.exec("PRAGMA busy_timeout = 10000");
    conn.exec(SCHEMA);
    upgrade(conn);
    const count = conn.prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number };
    if (count.n === 0) seed(conn);
  }
  // Newer tables (compliance calendar, tickets); also runs on an already-open connection after an update.
  migrateV2(conn);
  // CA automation rebuild: rules, templates, blueprints, ticket billing, agent.
  migrateV4(conn);
  // Team chat: channels, direct messages, read markers.
  migrateChat(conn);
  // The firm's people (renames the earlier demo people on an existing copy, once).
  migrateRoster(conn);
  // Sample files: marks which documents are the built-in samples (see lib/samples.ts).
  addColumn(conn, "documents", "sample", "INTEGER NOT NULL DEFAULT 0");
  g.__firmflowDb = conn;
  g.__firmflowSchema = APP_SCHEMA;
  return conn;
}

export const now = () => Date.now();

/**
 * node:sqlite returns rows with a null prototype, which React refuses to pass
 * to Client Components. Copy them into ordinary objects.
 */
export const plain = <T,>(rows: unknown[]): T[] => rows.map((r) => ({ ...(r as object) }) as T);
export const plainOne = <T,>(row: unknown): T | undefined => (row ? ({ ...(row as object) } as T) : undefined);

/** Adds columns introduced after a database was first created. */
function addColumn(conn: DatabaseSync, table: string, column: string, def: string) {
  const cols = conn.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (cols.some((c) => c.name === column)) return;
  try {
    conn.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${def}`);
  } catch (e) {
    // Another process (a parallel build worker) added it first.
    if (!/duplicate column/i.test(String((e as Error).message))) throw e;
  }
}

function upgrade(conn: DatabaseSync) {
  const add = (table: string, column: string, def: string) => addColumn(conn, table, column, def);
  add("documents", "patterns", "TEXT NOT NULL DEFAULT ''");
  add("documents", "pattern_state", "TEXT NOT NULL DEFAULT ''");
  add("doc_pages", "method", "TEXT NOT NULL DEFAULT ''");
}

/** Run fn inside a transaction. */
export function tx<T>(fn: () => T): T {
  const conn = db();
  conn.exec("BEGIN");
  try {
    const out = fn();
    conn.exec("COMMIT");
    return out;
  } catch (e) {
    conn.exec("ROLLBACK");
    throw e;
  }
}

/**
 * Shared login for every seeded account. Set FIRMFLOW_DEMO_PASSWORD to replace it; the hosted copy requires
 * that (the default is public in the repo), and without it gets a random password nobody knows.
 */
export const DEMO_PASSWORD_SET = Boolean(process.env.FIRMFLOW_DEMO_PASSWORD);
/**
 * One-click sign-in: the demo account cards on the sign-in page sign straight in, with no password typed.
 * On by default for demos; set FIRMFLOW_ONE_CLICK=off to make everyone type the password again.
 * The hosted copy also needs FIRMFLOW_DEMO_PASSWORD, which signs the session cookies.
 */
export const ONE_CLICK = process.env.FIRMFLOW_ONE_CLICK !== "off" && (!HOSTED || DEMO_PASSWORD_SET);
export const SEED_PASSWORD =
  process.env.FIRMFLOW_DEMO_PASSWORD || (HOSTED ? randomBytes(24).toString("base64url") : "firmflow-demo");

function seed(conn: DatabaseSync) {
  const t = Date.now();
  const day = 86_400_000;
  const iso = (offsetDays: number) => new Date(t + offsetDays * day).toISOString().slice(0, 10);
  const hash = hashPassword(SEED_PASSWORD);

  conn.exec("BEGIN");
  const addUser = conn.prepare(
    "INSERT INTO users (name, email, role, title, department, password_hash, active) VALUES (?,?,?,?, '', ?, ?)",
  );
  const ids = new Map(ROSTER.map((u) => [u.email, Number(addUser.run(u.name, u.email, u.role, u.title, hash, u.active ? 1 : 0).lastInsertRowid)]));
  const id = (email: string) => ids.get(email)!;
  const partner = id("partner@firmflow.local");
  const manager = id("manager@firmflow.local");
  const arjun = id("hitesh@firmflow.local");
  const priya = id("janvi@firmflow.local");
  const managerName = ROSTER.find((u) => u.email === "manager@firmflow.local")!.name;

  const addClient = conn.prepare("INSERT INTO clients (name, gstin, contact) VALUES (?,?,?)");
  const c1 = Number(addClient.run("Apex Logistics Ltd", "29AABCA1234F1Z5", "accounts@apex.example").lastInsertRowid);
  const c2 = Number(addClient.run("Zenith Supplies", "27AAACZ9876B1Z2", "finance@zenith.example").lastInsertRowid);
  const c3 = Number(addClient.run("Metro Corp", "07AAACM4567C1Z9", "cfo@metro.example").lastInsertRowid);

  const addEng = conn.prepare(
    "INSERT INTO engagements (title, client_id, partner_id, manager_id, deadline, instructions, fee, status, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
  );
  const e1 = Number(addEng.run("GST annual return FY 2025-26", c1, partner, manager, iso(9),
    "Reconcile GSTR-2B with the purchase register before filing GSTR-9.", 45000, "open", t - 6 * day).lastInsertRowid);
  const e2 = Number(addEng.run("Statutory audit support", c2, partner, manager, iso(-2),
    "Vouching for Q3 and fixed-asset schedule.", 120000, "open", t - 20 * day).lastInsertRowid);
  const e3 = Number(addEng.run("ROC annual filing (AOC-4, MGT-7)", c3, partner, manager, iso(4),
    "Collect board resolutions and director KYC.", 30000, "partner_review", t - 12 * day).lastInsertRowid);

  const addTask = conn.prepare(
    "INSERT INTO tasks (engagement_id, title, assignee_id, due_date, instructions, status, updated_at) VALUES (?,?,?,?,?,?,?)",
  );
  addTask.run(e1, "Download GSTR-2B JSON for all months", arjun, iso(2), "", "submitted", t - day);
  addTask.run(e1, "Match purchase register to 2B", arjun, iso(5), "Flag mismatches above ₹1,000.", "in_progress", t - day);
  addTask.run(e1, "Draft GSTR-9 tables 4-8", priya, iso(7), "", "todo", t - 2 * day);
  addTask.run(e2, "Vouch Q3 expense ledger", priya, iso(-3), "", "in_progress", t - 4 * day);
  addTask.run(e2, "Fixed-asset register roll-forward", arjun, iso(-1), "", "returned", t - 2 * day);
  conn.prepare("UPDATE tasks SET return_reason = ? WHERE title = ?")
    .run("Depreciation for additions after 30 Sep should be half-rate. Please redo.", "Fixed-asset register roll-forward");
  addTask.run(e3, "Prepare AOC-4 attachments", priya, iso(1), "", "approved", t - 3 * day);
  addTask.run(e3, "Prepare MGT-7 and director list", arjun, iso(1), "", "approved", t - 3 * day);

  const addEvent = conn.prepare(
    "INSERT INTO events (engagement_id, user_id, action, detail, created_at) VALUES (?,?,?,?,?)",
  );
  addEvent.run(e1, partner, "created", `Engagement created and assigned to ${managerName}`, t - 6 * day);
  addEvent.run(e1, arjun, "task_submitted", "Download GSTR-2B JSON for all months", t - day);
  addEvent.run(e2, partner, "created", `Engagement created and assigned to ${managerName}`, t - 20 * day);
  addEvent.run(e2, manager, "task_returned", "Fixed-asset register roll-forward: half-rate depreciation", t - 2 * day);
  addEvent.run(e3, partner, "created", `Engagement created and assigned to ${managerName}`, t - 12 * day);
  addEvent.run(e3, manager, "sent_to_partner", "All tasks approved; sent for partner review", t - 3 * day);

  const addMsg = conn.prepare("INSERT INTO messages (engagement_id, user_id, body, created_at) VALUES (?,?,?,?)");
  addMsg.run(e1, manager, "Hitesh, please start with April to June. Client sent the purchase register yesterday.", t - 5 * day);
  addMsg.run(e1, arjun, "Done for Q1. Two invoices from Zenith look off by ₹2,000, flagged in the sheet.", t - day);
  addMsg.run(e2, priya, "Q3 vouching is about 60% done; waiting on bank statements for December.", t - 2 * day);

  conn.exec("COMMIT");
}
