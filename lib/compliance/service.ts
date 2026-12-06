import "server-only";
import { db, now, plain, plainOne, tx } from "../db";
import type { User } from "../auth";
import { badRequest, forbidden, notFound } from "../http";
import { today } from "../format";
import { addDays, applies, fyOf, generate, parseApplies, type Profile, type Rule, type RuleItem } from "./rules";
import type { StageDef, StageRole } from "../blueprints";

/**
 * Standard automation: client compliance profiles, the generated calendar,
 * and the prepare → submit → approve → file workflow for each item.
 *
 * Who sees what:
 *   admin: everything · partner / manager: clients where they are the profile's partner / manager
 *   staff: items assigned to them
 */

export type ClientProfile = Profile & {
  client_id: number;
  partner_id: number | null;
  manager_id: number | null;
  staff_id: number | null;
  lead_days: number;
  calendar_from: string;
};

export type ComplianceItem = {
  id: number;
  client_id: number;
  client_name: string;
  code: string;
  title: string;
  area: string;
  period: string;
  due_date: string;
  assignee_id: number | null;
  assignee_name: string | null;
  manager_id: number | null;
  partner_id: number | null;
  lead_days: number;
  status: "pending" | "in_progress" | "submitted" | "returned" | "approved" | "filed" | "na";
  note: string;
  return_reason: string;
  ack_number: string;
  filed_on: string;
  updated_at: number;
  rule_key: string | null;
  source: "rule" | "event";
  due_locked: number;
  event_date: string;
};

const ITEM_SELECT = `
  SELECT ci.*, c.name AS client_name, u.name AS assignee_name,
         p.manager_id, p.partner_id, p.lead_days
  FROM compliance_items ci
  JOIN clients c ON c.id = ci.client_id
  JOIN client_profiles p ON p.client_id = ci.client_id
  LEFT JOIN users u ON u.id = ci.assignee_id`;

export function itemVisible(user: User): { sql: string; args: number[] } {
  switch (user.role) {
    case "admin":
      return { sql: "1 = 1", args: [] };
    case "partner":
      return { sql: "p.partner_id = ?", args: [user.id] };
    case "manager":
      return { sql: "p.manager_id = ?", args: [user.id] };
    case "staff":
      return { sql: "ci.assignee_id = ?", args: [user.id] };
  }
}

/** Partner, manager (of the client's profile) or admin: may review, file, reassign, mark not applicable. */
const canManage = (user: User, it: { manager_id: number | null; partner_id: number | null }) =>
  user.role === "admin" || it.manager_id === user.id || it.partner_id === user.id;

// ------------------------------------------------------------------ calendar

type GlobalCal = typeof globalThis & { __firmflowCalendarRun?: number };
type ProfileRow = ClientProfile & { gst_iff: number; sft: number; fema: number };

export function loadRules(): Rule[] {
  return plain<Rule>(db().prepare("SELECT * FROM compliance_rules ORDER BY sort, key").all());
}

/** Rule output with notified extensions applied. */
function expected(rules: Rule[], overrides: Map<string, string>, p: Profile, fy: number): RuleItem[] {
  return generate(rules, p, fy).map((it) => ({ ...it, due: overrides.get(`${it.rule_key}|${it.period}`) ?? it.due }));
}
const loadOverrides = () =>
  new Map(
    (db().prepare("SELECT rule_key, period, due_date FROM due_overrides").all() as { rule_key: string; period: string; due_date: string }[]).map(
      (o) => [`${o.rule_key}|${o.period}`, o.due_date],
    ),
  );

/**
 * Brings the calendar in line with the rules (idempotent):
 *   - adds missing items for the previous and current financial year
 *   - moves the due date of open items whose rule or extension changed, unless the date was set by hand
 *   - removes untouched, not-started items whose rule was switched off or no longer applies to the client
 * Runs at most every 10 minutes unless forced (after a rule, extension or profile change).
 * `by` is recorded in each moved item's history.
 */
export function ensureCalendars(force = false, by?: User, onlyClient?: number) {
  const g = globalThis as GlobalCal;
  if (!force && g.__firmflowCalendarRun && Date.now() - g.__firmflowCalendarRun < 10 * 60_000) return;
  if (!onlyClient) g.__firmflowCalendarRun = Date.now();
  const rules = loadRules();
  const ruleByKey = new Map(rules.map((r) => [r.key, r]));
  const overrides = loadOverrides();
  const profiles = plain<ProfileRow>(
    db().prepare(`SELECT * FROM client_profiles ${onlyClient ? "WHERE client_id = ?" : ""}`).all(...(onlyClient ? [onlyClient] : [])),
  );
  const fy = fyOf(today());
  const insert = db().prepare(
    `INSERT OR IGNORE INTO compliance_items (client_id, rule_key, source, code, title, area, period, due_date, assignee_id, created_at, updated_at)
     VALUES (?,?, 'rule', ?,?,?,?,?,?,?,?)`,
  );
  const find = db().prepare(
    "SELECT id, due_date, status, due_locked, rule_key FROM compliance_items WHERE client_id = ? AND code = ? AND period = ?",
  );
  const move = db().prepare("UPDATE compliance_items SET due_date = ?, rule_key = ?, updated_at = ? WHERE id = ?");
  const relink = db().prepare("UPDATE compliance_items SET rule_key = ? WHERE id = ?");
  const untouchedOfClient = db().prepare(
    `SELECT id, rule_key FROM compliance_items ci WHERE client_id = ? AND source = 'rule' AND status = 'pending' AND rule_key IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM events e WHERE e.compliance_id = ci.id)
       AND NOT EXISTS (SELECT 1 FROM item_stages s WHERE s.compliance_id = ci.id AND s.done_at IS NOT NULL)`,
  );
  const del = db().prepare("DELETE FROM compliance_items WHERE id = ?");

  tx(() => {
    for (const p of profiles) {
      // Due-date updates look one year further back than inserts, so last year's annual returns still follow extensions.
      for (const year of [fy - 2, fy - 1, fy]) {
        for (const it of expected(rules, overrides, p, year)) {
          const row = find.get(p.client_id, it.code, it.period) as
            | { id: number; due_date: string; status: string; due_locked: number; rule_key: string | null }
            | undefined;
          if (!row) {
            if (year >= fy - 1 && it.due >= p.calendar_from)
              insert.run(p.client_id, it.rule_key, it.code, it.title, it.area, it.period, it.due, p.staff_id, now(), now());
            continue;
          }
          if (row.rule_key !== it.rule_key) relink.run(it.rule_key, row.id);
          if (row.due_date !== it.due && !row.due_locked && !["filed", "na"].includes(row.status)) {
            move.run(it.due, it.rule_key, now(), row.id);
            moveStages(row.id, it.due);
            if (by) log(by, row.id, "item_redated", `Due date ${row.due_date} → ${it.due} (rule or extension updated)`);
          }
        }
      }
      for (const it of untouchedOfClient.all(p.client_id) as { id: number; rule_key: string }[]) {
        const r = ruleByKey.get(it.rule_key);
        if (!r || !r.enabled || !applies(r, p)) del.run(it.id);
      }
    }
  });
  ensureStages();
}

/** After a profile change: untouched items follow the profile's default staff member, then re-sync this client. */
function resyncClient(clientId: number, by: User) {
  const p = plainOne<ClientProfile>(db().prepare("SELECT * FROM client_profiles WHERE client_id = ?").get(clientId));
  if (!p) return;
  db().prepare("UPDATE compliance_items SET assignee_id = ? WHERE client_id = ? AND status = 'pending'").run(p.staff_id, clientId);
  db()
    .prepare(
      `UPDATE item_stages SET assignee_id = ? WHERE role = 'preparer' AND done_at IS NULL
         AND compliance_id IN (SELECT id FROM compliance_items WHERE client_id = ? AND status = 'pending')`,
    )
    .run(p.staff_id, clientId);
  ensureCalendars(true, by, clientId);
}

// ------------------------------------------------------------------ rules (admin / partner)

export const canEditRules = (user: User) => user.role === "admin" || user.role === "partner";

export type RuleRow = Rule & { open_items: number; clients: number };

export function listRules(): RuleRow[] {
  return plain<RuleRow>(
    db()
      .prepare(
        `SELECT r.*,
           (SELECT COUNT(*) FROM compliance_items ci WHERE ci.rule_key = r.key AND ci.status NOT IN ('filed','na')) AS open_items,
           (SELECT COUNT(DISTINCT client_id) FROM compliance_items ci WHERE ci.rule_key = r.key) AS clients
         FROM compliance_rules r ORDER BY r.sort, r.key`,
      )
      .all(),
  );
}

const int = (v: unknown, min: number, max: number, field: string): number => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw badRequest(`${field} must be a whole number from ${min} to ${max}.`);
  return n;
};
const intOrNull = (v: unknown, min: number, max: number, field: string) => (v === null || v === undefined || v === "" ? null : int(v, min, max, field));

/** Edits a rule's due-date settings, applicability or on/off switch, then moves every affected open item. */
export function updateRule(user: User, key: string, b: Record<string, unknown>) {
  if (!canEditRules(user)) throw forbidden("Only partners and admins can change filing rules.");
  const r = plainOne<Rule>(db().prepare("SELECT * FROM compliance_rules WHERE key = ?").get(key));
  if (!r) throw notFound("Rule not found.");
  const appliesText = typeof b.applies === "string" ? b.applies.trim().slice(0, 300) : r.applies;
  try {
    parseApplies(appliesText);
  } catch (e) {
    throw badRequest((e as Error).message);
  }
  const next = {
    title: typeof b.title === "string" && b.title.trim() ? b.title.trim().slice(0, 160) : r.title,
    applies: appliesText,
    due_day: b.due_day === undefined ? r.due_day : int(b.due_day, 1, 31, "Due day"),
    due_months: b.due_months === undefined ? r.due_months : int(b.due_months, 0, 12, "Months after the period"),
    last_day: b.last_day === undefined ? r.last_day : intOrNull(b.last_day, 1, 31, "Last-period due day"),
    last_months: b.last_months === undefined ? r.last_months : intOrNull(b.last_months, 0, 12, "Last-period months"),
    agm_days: b.agm_days === undefined ? r.agm_days : int(b.agm_days, -365, 365, "Days from AGM"),
    event_days: b.event_days === undefined ? r.event_days : int(b.event_days, 0, 365, "Days after the event"),
    enabled: b.enabled === undefined ? r.enabled : b.enabled ? 1 : 0,
    notes: typeof b.notes === "string" ? b.notes.trim().slice(0, 500) : r.notes,
  };
  const cols = Object.keys(next) as (keyof typeof next)[];
  db()
    .prepare(`UPDATE compliance_rules SET ${cols.map((c) => `${c} = ?`).join(", ")}, updated_by = ?, updated_at = ? WHERE key = ?`)
    .run(...cols.map((c) => next[c]), user.id, now(), key);
  if (next.title !== r.title)
    db().prepare("UPDATE compliance_items SET title = ? WHERE rule_key = ? AND status NOT IN ('filed','na')").run(next.title, key);
  ensureCalendars(true, user);
}

export type Override = { id: number; rule_key: string; rule_title: string; period: string; due_date: string; reason: string; by: string; created_at: number };

export function listOverrides(): Override[] {
  return plain<Override>(
    db()
      .prepare(
        `SELECT o.*, r.title AS rule_title, u.name AS by FROM due_overrides o
         JOIN compliance_rules r ON r.key = o.rule_key JOIN users u ON u.id = o.created_by ORDER BY o.created_at DESC`,
      )
      .all(),
  );
}

/** Periods of a rule that still have open items: the choices when notifying an extension. */
export function openPeriods(ruleKey: string): string[] {
  return (
    db()
      .prepare(
        `SELECT period FROM compliance_items WHERE rule_key = ? AND status NOT IN ('filed','na')
         GROUP BY period ORDER BY MIN(due_date)`,
      )
      .all(ruleKey) as { period: string }[]
  ).map((r) => r.period);
}

/** A notified extension: every client's open item for this rule and period moves to the new date. */
export function setOverride(user: User, input: { ruleKey: string; period: string; dueDate: string; reason: string }) {
  if (!canEditRules(user)) throw forbidden("Only partners and admins can record extensions.");
  if (!db().prepare("SELECT 1 FROM compliance_rules WHERE key = ?").get(input.ruleKey)) throw badRequest("Pick a filing.");
  if (!input.period) throw badRequest("Pick the period the extension covers.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)) throw badRequest("Pick the new due date.");
  if (!input.reason) throw badRequest("Add the notification or circular reference.");
  db()
    .prepare(
      `INSERT INTO due_overrides (rule_key, period, due_date, reason, created_by, created_at) VALUES (?,?,?,?,?,?)
       ON CONFLICT (rule_key, period) DO UPDATE SET due_date = excluded.due_date, reason = excluded.reason,
         created_by = excluded.created_by, created_at = excluded.created_at`,
    )
    .run(input.ruleKey, input.period, input.dueDate, input.reason, user.id, now());
  ensureCalendars(true, user);
}

/** Withdraws an extension: open items go back to the rule's date. */
export function removeOverride(user: User, id: number) {
  if (!canEditRules(user)) throw forbidden("Only partners and admins can change extensions.");
  db().prepare("DELETE FROM due_overrides WHERE id = ?").run(id);
  ensureCalendars(true, user);
}

// ------------------------------------------------------------------ event-based filings

/** Event rules that apply to this client (DIR-12, PAS-3, FC-GPR, …). */
export function eventRulesFor(clientId: number): Rule[] {
  const p = plainOne<ProfileRow>(db().prepare("SELECT * FROM client_profiles WHERE client_id = ?").get(clientId));
  if (!p) return [];
  return loadRules().filter((r) => r.enabled && r.frequency === "event" && applies(r, p));
}

/** Records an event (e.g. a director resigned on a date) and creates the filing it triggers. */
export function recordEvent(user: User, input: { clientId: number; ruleKey: string; eventDate: string; note: string }): number {
  if (!canEditProfiles(user)) throw forbidden("Only partners, managers and admins can record events.");
  const r = eventRulesFor(input.clientId).find((x) => x.key === input.ruleKey);
  if (!r) throw badRequest("That filing doesn't apply to this client.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.eventDate)) throw badRequest("Pick the date of the event.");
  const p = plainOne<ClientProfile>(db().prepare("SELECT * FROM client_profiles WHERE client_id = ?").get(input.clientId))!;
  let period = `Event ${input.eventDate}`;
  for (let n = 2; db().prepare("SELECT 1 FROM compliance_items WHERE client_id = ? AND code = ? AND period = ?").get(input.clientId, r.code, period); n++)
    period = `Event ${input.eventDate} (${n})`;
  const due = addDays(input.eventDate, r.event_days);
  return tx(() => {
    const id = Number(
      db()
        .prepare(
          `INSERT INTO compliance_items (client_id, rule_key, source, code, title, area, period, due_date, event_date, assignee_id, note, created_at, updated_at)
           VALUES (?,?, 'event', ?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(input.clientId, r.key, r.code, r.title, r.area, period, due, input.eventDate, p.staff_id, input.note.slice(0, 1000), now(), now())
        .lastInsertRowid,
    );
    log(user, id, "item_event", `${r.event_label || "Event"} on ${input.eventDate}${input.note ? `: ${input.note}` : ""}`);
    return id;
  });
}

// ------------------------------------------------------------------ blueprint stages

export type Stage = {
  id: number;
  compliance_id: number;
  seq: number;
  title: string;
  role: StageRole;
  offset_days: number;
  assignee_id: number | null;
  assignee_name: string | null;
  due_date: string;
  done_by: number | null;
  done_by_name: string | null;
  done_at: number | null;
};

type BlueprintRow = { key: string; title: string; codes: string; stages: string; enabled: number };

export function loadBlueprints(): (Omit<BlueprintRow, "stages"> & { stages: StageDef[] })[] {
  return plain<BlueprintRow & { sort: number }>(db().prepare("SELECT * FROM blueprints ORDER BY sort, key").all()).map((b) => ({
    ...b,
    stages: JSON.parse(b.stages) as StageDef[],
  }));
}

/** Lays out blueprint stages for open items due in the next 45 days that don't have them yet. */
export function ensureStages(itemId?: number) {
  const byCode = new Map<string, StageDef[]>();
  for (const b of loadBlueprints()) if (b.enabled) for (const c of b.codes.split(",")) byCode.set(c.trim(), b.stages);
  if (!byCode.size) return;
  const horizon = addDays(today(), 45);
  const items = db()
    .prepare(
      `SELECT ci.id, ci.code, ci.due_date, ci.assignee_id, p.manager_id, p.partner_id FROM compliance_items ci
       JOIN client_profiles p ON p.client_id = ci.client_id
       WHERE ci.status NOT IN ('filed','na') AND NOT EXISTS (SELECT 1 FROM item_stages s WHERE s.compliance_id = ci.id)
         AND ${itemId ? "ci.id = ?" : "ci.due_date <= ?"}`,
    )
    .all(itemId ?? horizon) as { id: number; code: string; due_date: string; assignee_id: number | null; manager_id: number | null; partner_id: number | null }[];
  const ins = db().prepare(
    "INSERT OR IGNORE INTO item_stages (compliance_id, seq, title, role, offset_days, assignee_id, due_date) VALUES (?,?,?,?,?,?,?)",
  );
  tx(() => {
    for (const it of items) {
      const stages = byCode.get(it.code);
      if (!stages) continue;
      stages.forEach((s, i) => {
        const who = s.role === "preparer" ? it.assignee_id : s.role === "reviewer" ? it.manager_id : it.partner_id;
        ins.run(it.id, i + 1, s.title, s.role, s.offset, who, addDays(it.due_date, s.offset));
      });
    }
  });
}

/**
 * Saves a blueprint's stages. Open filings that haven't ticked any stage yet are re-laid out with the new stages;
 * filings already under way keep the stages they started with.
 */
export function updateBlueprint(user: User, key: string, b: Record<string, unknown>) {
  if (!canEditRules(user)) throw forbidden("Only partners and admins can change workflow blueprints.");
  const bp = loadBlueprints().find((x) => x.key === key);
  if (!bp) throw notFound("Blueprint not found.");
  const enabled = b.enabled === undefined ? bp.enabled : b.enabled ? 1 : 0;
  let stages = bp.stages;
  if (b.stages !== undefined) {
    if (!Array.isArray(b.stages) || !b.stages.length || b.stages.length > 12) throw badRequest("A blueprint needs 1 to 12 stages.");
    stages = b.stages.map((s: Record<string, unknown>, i: number) => {
      const title = typeof s.title === "string" ? s.title.trim().slice(0, 120) : "";
      if (!title) throw badRequest(`Stage ${i + 1} needs a name.`);
      if (!["preparer", "reviewer", "partner"].includes(s.role as string)) throw badRequest(`Stage ${i + 1}: pick who does it.`);
      const offset = Number(s.offset);
      if (!Number.isInteger(offset) || offset < -90 || offset > 30) throw badRequest(`Stage ${i + 1}: days from the due date must be between -90 and 30.`);
      return { title, role: s.role as StageRole, offset };
    });
  }
  const codes = bp.codes.split(",").map((c) => c.trim());
  tx(() => {
    db().prepare("UPDATE blueprints SET stages = ?, enabled = ?, updated_at = ? WHERE key = ?").run(JSON.stringify(stages), enabled, now(), key);
    db()
      .prepare(
        `DELETE FROM item_stages WHERE compliance_id IN (
           SELECT ci.id FROM compliance_items ci WHERE ci.code IN (${codes.map(() => "?").join(",")}) AND ci.status NOT IN ('filed','na')
             AND NOT EXISTS (SELECT 1 FROM item_stages d WHERE d.compliance_id = ci.id AND d.done_at IS NOT NULL))`,
      )
      .run(...codes);
  });
  ensureStages();
}

function moveStages(itemId: number, due: string) {
  for (const s of db().prepare("SELECT id, offset_days FROM item_stages WHERE compliance_id = ? AND done_at IS NULL").all(itemId) as { id: number; offset_days: number }[])
    db().prepare("UPDATE item_stages SET due_date = ? WHERE id = ?").run(addDays(due, s.offset_days), s.id);
}

export function itemStages(itemId: number): Stage[] {
  ensureStages(itemId);
  return plain<Stage>(
    db()
      .prepare(
        `SELECT s.*, a.name AS assignee_name, d.name AS done_by_name FROM item_stages s
         LEFT JOIN users a ON a.id = s.assignee_id LEFT JOIN users d ON d.id = s.done_by
         WHERE s.compliance_id = ? ORDER BY s.seq`,
      )
      .all(itemId),
  );
}

/** Ticks a stage done (or undoes it). The stage's owner or the client's manager / partner may do this. */
export function toggleStage(user: User, stageId: number, done: boolean) {
  const s = plainOne<Stage>(db().prepare("SELECT * FROM item_stages WHERE id = ?").get(stageId));
  if (!s) throw notFound("Stage not found.");
  const it = getItem(user, s.compliance_id);
  if (s.assignee_id !== user.id && !canManage(user, it)) throw forbidden("Only the stage owner or the client's manager can update it.");
  if (["filed", "na"].includes(it.status)) throw badRequest("This filing is closed.");
  tx(() => {
    db().prepare("UPDATE item_stages SET done_by = ?, done_at = ? WHERE id = ?").run(done ? user.id : null, done ? now() : null, stageId);
    if (done && it.status === "pending") db().prepare("UPDATE compliance_items SET status = 'in_progress', updated_at = ? WHERE id = ?").run(now(), it.id);
    log(user, it.id, done ? "stage_done" : "stage_undone", s.title);
  });
}

/** Open stages assigned to this user, soonest first (dashboard). */
export function myStages(user: User, limit = 8) {
  return plain<Stage & { client_name: string; item_title: string; period: string }>(
    db()
      .prepare(
        `SELECT s.*, c.name AS client_name, ci.title AS item_title, ci.period FROM item_stages s
         JOIN compliance_items ci ON ci.id = s.compliance_id JOIN clients c ON c.id = ci.client_id
         WHERE s.assignee_id = ? AND s.done_at IS NULL AND ci.status NOT IN ('filed','na')
           AND NOT EXISTS (SELECT 1 FROM item_stages e WHERE e.compliance_id = s.compliance_id AND e.seq < s.seq AND e.done_at IS NULL)
         ORDER BY s.due_date LIMIT ?`,
      )
      .all(user.id, limit),
  );
}


// ------------------------------------------------------------------ queries

export type ItemView = "due" | "overdue" | "mine" | "review" | "filed" | "all";

export function listItems(user: User, opts: { view?: ItemView; clientId?: number; area?: string; q?: string } = {}): ComplianceItem[] {
  ensureCalendars();
  const v = itemVisible(user);
  const where = [v.sql];
  const args: (string | number)[] = [...v.args];
  const t = today();
  switch (opts.view ?? "due") {
    case "due": // work window open (due within lead days) or overdue, not done
      where.push("ci.status NOT IN ('filed','na') AND date(ci.due_date, '-' || p.lead_days || ' days') <= ?");
      args.push(t);
      break;
    case "overdue":
      where.push("ci.status NOT IN ('filed','na') AND ci.due_date < ?");
      args.push(t);
      break;
    case "mine":
      where.push("ci.assignee_id = ? AND ci.status NOT IN ('filed','na') AND date(ci.due_date, '-' || p.lead_days || ' days') <= ?");
      args.push(user.id, t);
      break;
    case "review":
      where.push("ci.status = 'submitted'");
      break;
    case "filed":
      where.push("ci.status IN ('filed','na')");
      break;
    case "all":
      break;
  }
  if (opts.clientId) {
    where.push("ci.client_id = ?");
    args.push(opts.clientId);
  }
  if (opts.area) {
    where.push("ci.area = ?");
    args.push(opts.area);
  }
  if (opts.q) {
    where.push("(ci.title LIKE ? OR c.name LIKE ? OR ci.period LIKE ?)");
    args.push(`%${opts.q}%`, `%${opts.q}%`, `%${opts.q}%`);
  }
  const order = opts.view === "filed" ? "ci.due_date DESC" : "ci.due_date ASC, c.name";
  return plain<ComplianceItem>(
    db().prepare(`${ITEM_SELECT} WHERE ${where.join(" AND ")} ORDER BY ${order} LIMIT 500`).all(...args),
  );
}

export function getItem(user: User, id: number): ComplianceItem {
  const v = itemVisible(user);
  const row = plainOne<ComplianceItem>(db().prepare(`${ITEM_SELECT} WHERE ci.id = ? AND ${v.sql}`).get(id, ...v.args));
  if (!row) throw notFound("Compliance item not found.");
  return row;
}

export function itemHistory(id: number) {
  return plain<{ action: string; detail: string; created_at: number; who: string }>(
    db()
      .prepare(
        `SELECT ev.action, ev.detail, ev.created_at, u.name AS who FROM events ev JOIN users u ON u.id = ev.user_id
         WHERE ev.compliance_id = ? ORDER BY ev.created_at DESC`,
      )
      .all(id),
  );
}

// ------------------------------------------------------------------ actions

export type ItemAction = "start" | "submit" | "approve" | "return" | "file" | "na" | "reopen" | "reassign" | "redate";

function log(user: User, itemId: number, action: string, detail = "") {
  db()
    .prepare("INSERT INTO events (engagement_id, compliance_id, user_id, action, detail, created_at) VALUES (NULL,?,?,?,?,?)")
    .run(itemId, user.id, action, detail, now());
}

/**
 * Item workflow:
 *   assignee (or manager): pending/returned → in_progress (start); → submitted (submit)
 *   manager / partner / admin: submitted → approved | returned (reason)
 *   approved → filed (acknowledgement number required)
 *   manager: mark not applicable (reason), reopen a filed/NA item, reassign, change due date
 */
export function actOnItem(
  user: User,
  id: number,
  action: ItemAction,
  input: { reason?: string; note?: string; ack?: string; filedOn?: string; assigneeId?: number; dueDate?: string },
) {
  const it = getItem(user, id);
  const isAssignee = it.assignee_id === user.id;
  const manage = canManage(user, it);
  const set = (fields: Record<string, string | number | null>, event: string, detail = "") =>
    tx(() => {
      const cols = Object.keys(fields);
      db()
        .prepare(`UPDATE compliance_items SET ${cols.map((c) => `${c} = ?`).join(", ")}, updated_at = ? WHERE id = ?`)
        .run(...cols.map((c) => fields[c]), now(), id);
      log(user, id, event, detail);
    });

  switch (action) {
    case "start":
      if (!isAssignee && !manage) throw forbidden("Only the assignee or the client's manager can start this.");
      if (!["pending", "returned"].includes(it.status)) throw badRequest("This item can't be started now.");
      return set({ status: "in_progress" }, "item_started");
    case "submit":
      if (!isAssignee && !manage) throw forbidden("Only the assignee can submit this.");
      if (!["pending", "in_progress", "returned"].includes(it.status)) throw badRequest("This item can't be submitted now.");
      return set({ status: "submitted", note: input.note ?? it.note, return_reason: "" }, "item_submitted", input.note ?? "");
    case "approve":
      if (!manage) throw forbidden("Only the client's manager or partner can approve.");
      if (it.status !== "submitted") throw badRequest("Only submitted work can be approved.");
      if (isAssignee && user.role === "staff") throw forbidden("You can't approve your own work.");
      return set({ status: "approved" }, "item_approved");
    case "return":
      if (!manage) throw forbidden("Only the client's manager or partner can return work.");
      if (it.status !== "submitted") throw badRequest("Only submitted work can be returned.");
      if (!input.reason) throw badRequest("Say why you're returning it.");
      return set({ status: "returned", return_reason: input.reason }, "item_returned", input.reason);
    case "file": {
      if (!isAssignee && !manage) throw forbidden("Only the assignee or the client's manager can record the filing.");
      if (it.status !== "approved") throw badRequest("Approve the work before recording it as filed.");
      const ack = (input.ack ?? "").trim();
      if (ack.length < 4) throw badRequest("Enter the acknowledgement / ARN / SRN number from the portal.");
      const filedOn = input.filedOn && /^\d{4}-\d{2}-\d{2}$/.test(input.filedOn) ? input.filedOn : today();
      return set({ status: "filed", ack_number: ack.slice(0, 60), filed_on: filedOn }, "item_filed", `Ack ${ack} on ${filedOn}`);
    }
    case "na":
      if (!manage) throw forbidden("Only the client's manager or partner can mark this not applicable.");
      if (it.status === "filed") throw badRequest("This item is already filed.");
      if (!input.reason) throw badRequest("Say why it doesn't apply.");
      return set({ status: "na", note: input.reason }, "item_na", input.reason);
    case "reopen":
      if (!manage) throw forbidden("Only the client's manager or partner can reopen.");
      if (!["filed", "na", "approved"].includes(it.status)) throw badRequest("Only approved, filed or not-applicable items can be reopened.");
      return set({ status: "in_progress", ack_number: "", filed_on: "" }, "item_reopened", input.reason ?? "");
    case "reassign": {
      if (!manage) throw forbidden("Only the client's manager or partner can reassign.");
      const to = db().prepare("SELECT id, name FROM users WHERE id = ? AND active = 1 AND role IN ('staff','manager')").get(input.assigneeId ?? 0) as
        | { id: number; name: string }
        | undefined;
      if (!to) throw badRequest("Pick a staff member or manager.");
      set({ assignee_id: to.id }, "item_reassigned", `Assigned to ${to.name}`);
      db().prepare("UPDATE item_stages SET assignee_id = ? WHERE compliance_id = ? AND role = 'preparer' AND done_at IS NULL").run(to.id, id);
      return;
    }
    case "redate":
      // A hand-set date is kept even if the rule or an extension changes later (due_locked).
      if (!manage) throw forbidden("Only the client's manager or partner can change the due date.");
      if (!input.dueDate || !/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)) throw badRequest("Pick a valid date.");
      set({ due_date: input.dueDate, due_locked: 1 }, "item_redated", `Due date ${it.due_date} → ${input.dueDate}${input.reason ? ` (${input.reason})` : ""}`);
      moveStages(id, input.dueDate);
      return;
    default:
      throw badRequest("Unknown action.");
  }
}

// ------------------------------------------------------------------ clients

export type ClientRow = {
  id: number;
  name: string;
  gstin: string;
  contact: string;
  has_profile: number;
  entity_type: string | null;
  gst_scheme: string | null;
  manager_name: string | null;
  staff_name: string | null;
  open_items: number;
  overdue_items: number;
  open_tickets: number;
};

/** Admin, partners and managers see every client; staff see clients where they have items or tickets. */
export function listClients(user: User): ClientRow[] {
  ensureCalendars();
  const t = today();
  const staffOnly =
    user.role === "staff"
      ? "WHERE EXISTS (SELECT 1 FROM compliance_items x WHERE x.client_id = c.id AND x.assignee_id = ?) OR EXISTS (SELECT 1 FROM tickets k WHERE k.client_id = c.id AND k.assignee_id = ?)"
      : "";
  return plain<ClientRow>(
    db()
      .prepare(
        `SELECT c.id, c.name, c.gstin, c.contact, (p.client_id IS NOT NULL) AS has_profile, p.entity_type, p.gst_scheme,
           m.name AS manager_name, s.name AS staff_name,
           (SELECT COUNT(*) FROM compliance_items x WHERE x.client_id = c.id AND x.status NOT IN ('filed','na')
              AND date(x.due_date, '-' || p.lead_days || ' days') <= ?) AS open_items,
           (SELECT COUNT(*) FROM compliance_items x WHERE x.client_id = c.id AND x.status NOT IN ('filed','na') AND x.due_date < ?) AS overdue_items,
           (SELECT COUNT(*) FROM tickets k WHERE k.client_id = c.id AND k.status != 'resolved') AS open_tickets
         FROM clients c
         LEFT JOIN client_profiles p ON p.client_id = c.id
         LEFT JOIN users m ON m.id = p.manager_id
         LEFT JOIN users s ON s.id = p.staff_id
         ${staffOnly}
         ORDER BY c.name`,
      )
      .all(t, t, ...(user.role === "staff" ? [user.id, user.id] : [])),
  );
}

export function getClient(user: User, clientId: number) {
  const row = listClients(user).find((c) => c.id === clientId);
  if (!row) throw notFound("Client not found.");
  const profile = plainOne<ClientProfile>(db().prepare("SELECT * FROM client_profiles WHERE client_id = ?").get(clientId)) ?? null;
  return { client: row, profile };
}

export const canEditProfiles = (user: User) => user.role !== "staff";

const flag = (v: unknown) => (v === true || v === 1 || v === "1" || v === "on" ? 1 : 0);
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], field: string): T => {
  if (!allowed.includes(v as T)) throw badRequest(`Invalid ${field}.`);
  return v as T;
};

/** Creates a client (if clientId is absent) and saves its compliance profile, then refreshes its calendar. */
export function saveClientProfile(user: User, clientId: number | null, b: Record<string, unknown>): number {
  if (!canEditProfiles(user)) throw forbidden("Only partners, managers and admins can set up clients.");
  const person = (id: unknown, roles: string[], label: string) => {
    if (id === undefined || id === null || id === "") return null;
    const row = db().prepare("SELECT id, role FROM users WHERE id = ? AND active = 1").get(Number(id)) as { id: number; role: string } | undefined;
    if (!row || !roles.includes(row.role)) throw badRequest(`Pick a valid ${label}.`);
    return row.id;
  };
  const profile = {
    entity_type: oneOf(b.entity_type, ["company", "llp", "firm", "individual"] as const, "entity type"),
    gst_scheme: oneOf(b.gst_scheme, ["none", "monthly", "qrmp", "composition"] as const, "GST scheme"),
    gst_annual: flag(b.gst_annual),
    gst_9c: flag(b.gst_9c),
    gst_lut: flag(b.gst_lut),
    gst_iff: flag(b.gst_iff),
    sft: flag(b.sft),
    fema: flag(b.fema),
    tds: flag(b.tds),
    advance_tax: flag(b.advance_tax),
    itr_type: oneOf(b.itr_type, ["none", "non_business", "business", "audit", "tp"] as const, "income tax return type"),
    roc_deposits: flag(b.roc_deposits),
    roc_msme: flag(b.roc_msme),
    payroll: flag(b.payroll),
    accounting: flag(b.accounting),
    statutory_audit: flag(b.statutory_audit),
    agm_date: typeof b.agm_date === "string" && /^\d{2}-\d{2}$/.test(b.agm_date) ? b.agm_date : "",
    partner_id: person(b.partner_id, ["partner"], "partner"),
    manager_id: person(b.manager_id, ["manager"], "manager"),
    staff_id: person(b.staff_id, ["staff", "manager"], "staff member"),
    lead_days: Math.min(60, Math.max(1, Number(b.lead_days) || 10)),
  };
  if (!profile.manager_id) throw badRequest("Pick the client's manager.");
  if (!profile.staff_id) throw badRequest("Pick the default staff member.");

  const id = tx(() => {
    let cid = clientId;
    if (!cid) {
      const name = typeof b.name === "string" ? b.name.trim().slice(0, 200) : "";
      if (!name) throw badRequest("Client name is required.");
      if (db().prepare("SELECT 1 FROM clients WHERE lower(name) = lower(?)").get(name)) throw badRequest("A client with that name already exists.");
      const gstin = typeof b.gstin === "string" ? b.gstin.trim().toUpperCase().slice(0, 15) : "";
      const contact = typeof b.contact === "string" ? b.contact.trim().slice(0, 200) : "";
      const pan = typeof b.pan === "string" ? b.pan.trim().toUpperCase().slice(0, 10) : "";
      const cin = typeof b.cin === "string" ? b.cin.trim().toUpperCase().slice(0, 21) : "";
      cid = Number(db().prepare("INSERT INTO clients (name, gstin, contact, pan, cin) VALUES (?,?,?,?,?)").run(name, gstin, contact, pan, cin).lastInsertRowid);
    } else if (!db().prepare("SELECT 1 FROM clients WHERE id = ?").get(cid)) {
      throw notFound("Client not found.");
    }
    const exists = db().prepare("SELECT calendar_from FROM client_profiles WHERE client_id = ?").get(cid) as { calendar_from: string } | undefined;
    const cols = Object.keys(profile) as (keyof typeof profile)[];
    if (exists) {
      db()
        .prepare(`UPDATE client_profiles SET ${cols.map((c) => `${c} = ?`).join(", ")}, updated_at = ? WHERE client_id = ?`)
        .run(...cols.map((c) => profile[c]), now(), cid);
    } else {
      db()
        .prepare(`INSERT INTO client_profiles (client_id, ${cols.join(", ")}, calendar_from, updated_at) VALUES (?, ${cols.map(() => "?").join(", ")}, ?, ?)`)
        .run(cid, ...cols.map((c) => profile[c]), today(), now());
    }
    return cid;
  });
  resyncClient(id, user);
  return id;
}
