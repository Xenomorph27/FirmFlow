import "server-only";
import { db, now, plain, plainOne, tx } from "../db";
import type { User } from "../auth";
import { badRequest, forbidden, notFound } from "../http";
import { today } from "../format";
import { fyOf, rulesFor, type Profile } from "./rules";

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

/**
 * Creates any missing calendar items for every client profile, for the
 * previous and current financial year. Idempotent; runs at most every 10 minutes
 * unless forced (after a profile is saved).
 */
export function ensureCalendars(force = false) {
  const g = globalThis as GlobalCal;
  if (!force && g.__firmflowCalendarRun && Date.now() - g.__firmflowCalendarRun < 10 * 60_000) return;
  g.__firmflowCalendarRun = Date.now();
  const profiles = plain<ClientProfile>(db().prepare("SELECT * FROM client_profiles").all());
  const fy = fyOf(today());
  const insert = db().prepare(
    `INSERT OR IGNORE INTO compliance_items (client_id, code, title, area, period, due_date, assignee_id, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?)`,
  );
  tx(() => {
    for (const p of profiles) {
      for (const year of [fy - 1, fy]) {
        for (const r of rulesFor(p, year)) {
          if (r.due < p.calendar_from) continue;
          insert.run(p.client_id, r.code, r.title, r.area, r.period, r.due, p.staff_id, now(), now());
        }
      }
    }
  });
}

/** Re-syncs one client's open items after its profile changed: removes items no longer applicable, adds new ones. */
function resyncClient(clientId: number) {
  const p = plainOne<ClientProfile>(db().prepare("SELECT * FROM client_profiles WHERE client_id = ?").get(clientId));
  if (!p) return;
  const fy = fyOf(today());
  const wanted = new Set(
    [fy - 1, fy].flatMap((y) => rulesFor(p, y).filter((r) => r.due >= p.calendar_from).map((r) => `${r.code}|${r.period}`)),
  );
  const open = db()
    .prepare("SELECT id, code, period FROM compliance_items WHERE client_id = ? AND status = 'pending'")
    .all(clientId) as { id: number; code: string; period: string }[];
  const del = db().prepare("DELETE FROM compliance_items WHERE id = ?");
  for (const it of open) if (!wanted.has(`${it.code}|${it.period}`)) del.run(it.id);
  // Untouched items follow the profile's default staff member.
  db().prepare("UPDATE compliance_items SET assignee_id = ? WHERE client_id = ? AND status = 'pending'").run(p.staff_id, clientId);
  ensureCalendars(true);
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
      return set({ assignee_id: to.id }, "item_reassigned", `Assigned to ${to.name}`);
    }
    case "redate":
      if (!manage) throw forbidden("Only the client's manager or partner can change the due date.");
      if (!input.dueDate || !/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)) throw badRequest("Pick a valid date.");
      return set({ due_date: input.dueDate }, "item_redated", `Due date ${it.due_date} → ${input.dueDate}${input.reason ? ` (${input.reason})` : ""}`);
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
      cid = Number(db().prepare("INSERT INTO clients (name, gstin, contact) VALUES (?,?,?)").run(name, gstin, contact).lastInsertRowid);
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
  resyncClient(id);
  return id;
}
