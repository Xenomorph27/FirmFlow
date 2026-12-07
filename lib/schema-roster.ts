import type { DatabaseSync } from "node:sqlite";
import { RENAMED, ROSTER, ROSTER_VERSION } from "./roster";

/**
 * Brings a database up to the firm's current roster (lib/roster.ts), once:
 *  - the earlier demo people are renamed in place (same accounts and history, new name, title and email),
 *    and their old names are replaced in activity entries, messages, chat and form data;
 *  - anyone on the roster who isn't in the database yet is added, with the same password as the seeded
 *    accounts, and active or not as the roster says.
 * A fresh database is seeded from the roster directly, so this finds nothing to do there.
 */
const FLAG = "roster-v1";

export function migrateRoster(conn: DatabaseSync) {
  conn.exec("CREATE TABLE IF NOT EXISTS app_flags (key TEXT PRIMARY KEY, set_at INTEGER NOT NULL)");
  renameDemoPeople(conn);
  syncRoster(conn);
}

/**
 * When lib/roster.ts changes someone's access, title or active flag (and ROSTER_VERSION goes up), copy those
 * onto the existing accounts once. Names, emails, passwords and history are left alone.
 */
function syncRoster(conn: DatabaseSync) {
  const key = `roster-sync-${ROSTER_VERSION}`;
  if (conn.prepare("SELECT 1 FROM app_flags WHERE key = ?").get(key)) return;
  if (!conn.prepare("SELECT 1 FROM users WHERE email = 'admin@firmflow.local'").get()) return;
  const set = conn.prepare("UPDATE users SET role = ?, title = ?, active = ? WHERE email = ?");
  conn.exec("BEGIN");
  try {
    for (const r of ROSTER) set.run(r.role, r.title, r.active ? 1 : 0, r.email);
    conn.prepare("INSERT INTO app_flags (key, set_at) VALUES (?, ?)").run(key, Date.now());
    conn.exec("COMMIT");
  } catch (e) {
    conn.exec("ROLLBACK");
    throw e;
  }
}

function renameDemoPeople(conn: DatabaseSync) {
  if (conn.prepare("SELECT 1 FROM app_flags WHERE key = ?").get(FLAG)) return;
  const seeded = conn.prepare("SELECT password_hash FROM users WHERE email = 'admin@firmflow.local'").get() as
    | { password_hash: string }
    | undefined;
  if (!seeded) return; // not a FirmFlow demo database (or not seeded yet)

  const byEmail = new Map(ROSTER.map((r) => [r.email, r]));
  conn.exec("BEGIN");
  try {
    // 1. Rename the earlier demo people, and collect text replacements (full names first, then first names).
    const swaps: [RegExp, string][] = [];
    const firstNames: [RegExp, string][] = [];
    const rename = conn.prepare("UPDATE users SET name = ?, email = ?, title = ?, department = '' WHERE email = ? AND name = ?");
    for (const [oldName, oldEmail, newEmail] of RENAMED) {
      const r = byEmail.get(newEmail)!;
      if (rename.run(r.name, r.email, r.title, oldEmail, oldName).changes === 0) continue;
      swaps.push([new RegExp(`\\b${oldName}\\b`, "g"), r.name]);
      firstNames.push([new RegExp(`\\b${oldName.split(" ")[0]}\\b`, "g"), r.name.split(" ")[0]]);
    }
    const all = [...swaps, ...firstNames];
    if (all.length) {
      const fix = (s: string) => all.reduce((t, [re, to]) => t.replace(re, to), s);
      for (const [table, column] of [
        ["events", "detail"],
        ["messages", "body"],
        ["chat_messages", "body"],
        ["form_records", "data"],
      ] as const) {
        const exists = conn.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
        if (!exists) continue;
        const rows = conn.prepare(`SELECT rowid AS id, ${column} AS v FROM ${table}`).all() as { id: number; v: unknown }[];
        const up = conn.prepare(`UPDATE ${table} SET ${column} = ? WHERE rowid = ?`);
        for (const row of rows) {
          if (typeof row.v !== "string") continue;
          const next = fix(row.v);
          if (next !== row.v) up.run(next, row.id);
        }
      }
    }

    // 2. Add everyone else on the roster.
    const add = conn.prepare(
      "INSERT OR IGNORE INTO users (name, email, role, title, department, password_hash, active) VALUES (?,?,?,?, '', ?, ?)",
    );
    for (const r of ROSTER) add.run(r.name, r.email, r.role, r.title, seeded.password_hash, r.active ? 1 : 0);

    conn.prepare("INSERT INTO app_flags (key, set_at) VALUES (?, ?)").run(FLAG, Date.now());
    conn.exec("COMMIT");
  } catch (e) {
    conn.exec("ROLLBACK");
    throw e;
  }
}
