import "server-only";
import { db, now, plain, plainOne, tx } from "./db";
import type { User } from "./auth";
import { badRequest, forbidden, notFound } from "./http";
import { BASES, defaultTerms, draftForTicket, type Basis } from "./billing";

/**
 * Special automation: tickets.
 *   manager / partner / admin raises a ticket for a client and assigns it
 *   assignee: open/reopened → in_progress (start) → reported (result + time spent)
 *   raiser (or partner / admin): reported → resolved, or reported/resolved → reopened (reason)
 *
 * Visibility: admin and partners see all tickets; managers see tickets they raised or
 * are assigned; staff see tickets assigned to them.
 */

export type TicketStatus = "open" | "in_progress" | "reported" | "resolved" | "reopened";
export type Ticket = {
  id: number;
  client_id: number;
  client_name: string;
  title: string;
  description: string;
  raised_by: number;
  raised_by_name: string;
  assignee_id: number;
  assignee_name: string;
  priority: "low" | "normal" | "high" | "urgent";
  due_date: string;
  status: TicketStatus;
  result: string;
  minutes_spent: number;
  reopen_reason: string;
  created_at: number;
  updated_at: number;
  resolved_at: number | null;
  client_billing: Basis;
  client_amount: number;
  worker_basis: Basis;
  worker_amount: number;
};

const SELECT = `
  SELECT k.*, c.name AS client_name, r.name AS raised_by_name, a.name AS assignee_name
  FROM tickets k
  JOIN clients c ON c.id = k.client_id
  JOIN users r ON r.id = k.raised_by
  JOIN users a ON a.id = k.assignee_id`;

export function ticketVisible(user: User): { sql: string; args: number[] } {
  if (user.role === "admin" || user.role === "partner") return { sql: "1 = 1", args: [] };
  if (user.role === "manager") return { sql: "(k.raised_by = ? OR k.assignee_id = ?)", args: [user.id, user.id] };
  return { sql: "k.assignee_id = ?", args: [user.id] };
}

export const ticketNo = (id: number) => `T-${String(id).padStart(4, "0")}`;
export const canRaise = (user: User) => user.role !== "staff";
const canReview = (user: User, t: Ticket) => t.raised_by === user.id || user.role === "admin" || user.role === "partner";

export type TicketView = "open" | "mine" | "review" | "resolved" | "all";

export function listTickets(user: User, opts: { view?: TicketView; clientId?: number } = {}): Ticket[] {
  const v = ticketVisible(user);
  const where = [v.sql];
  const args: (string | number)[] = [...v.args];
  switch (opts.view ?? "open") {
    case "open":
      where.push("k.status != 'resolved'");
      break;
    case "mine":
      where.push("k.assignee_id = ? AND k.status IN ('open','in_progress','reopened')");
      args.push(user.id);
      break;
    case "review":
      where.push("k.status = 'reported' AND (k.raised_by = ? OR ? IN ('admin','partner'))");
      args.push(user.id, user.role);
      break;
    case "resolved":
      where.push("k.status = 'resolved'");
      break;
  }
  if (opts.clientId) {
    where.push("k.client_id = ?");
    args.push(opts.clientId);
  }
  return plain<Ticket>(
    db()
      .prepare(
        `${SELECT} WHERE ${where.join(" AND ")}
         ORDER BY CASE k.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END, k.due_date`,
      )
      .all(...args),
  );
}

export function getTicket(user: User, id: number): Ticket {
  const v = ticketVisible(user);
  const row = plainOne<Ticket>(db().prepare(`${SELECT} WHERE k.id = ? AND ${v.sql}`).get(id, ...v.args));
  if (!row) throw notFound("Ticket not found.");
  return row;
}

export function ticketMessages(id: number) {
  return plain<{ id: number; body: string; created_at: number; user_id: number; name: string; role: string }>(
    db()
      .prepare(
        `SELECT m.id, m.body, m.created_at, u.id AS user_id, u.name, u.role FROM ticket_messages m JOIN users u ON u.id = m.user_id
         WHERE m.ticket_id = ? ORDER BY m.created_at`,
      )
      .all(id),
  );
}

export function ticketHistory(id: number) {
  return plain<{ action: string; detail: string; created_at: number; who: string }>(
    db()
      .prepare(
        `SELECT ev.action, ev.detail, ev.created_at, u.name AS who FROM events ev JOIN users u ON u.id = ev.user_id
         WHERE ev.ticket_id = ? ORDER BY ev.created_at DESC`,
      )
      .all(id),
  );
}

function log(user: User, ticketId: number, action: string, detail = "") {
  db()
    .prepare("INSERT INTO events (engagement_id, ticket_id, user_id, action, detail, created_at) VALUES (NULL,?,?,?,?,?)")
    .run(ticketId, user.id, action, detail, now());
}

export function createTicket(
  user: User,
  input: { clientId: number; title: string; description: string; assigneeId: number; priority: string; dueDate: string; terms?: Record<string, unknown> },
): number {
  if (!canRaise(user)) throw forbidden("Only managers, partners and admins can raise tickets.");
  if (!db().prepare("SELECT 1 FROM clients WHERE id = ?").get(input.clientId)) throw badRequest("Pick a client.");
  const a = db().prepare("SELECT id, name FROM users WHERE id = ? AND active = 1 AND role IN ('staff','manager')").get(input.assigneeId) as
    | { id: number; name: string }
    | undefined;
  if (!a) throw badRequest("Assign the ticket to a staff member or manager.");
  if (!["low", "normal", "high", "urgent"].includes(input.priority)) throw badRequest("Pick a priority.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)) throw badRequest("Pick a due date.");
  const terms = cleanTerms(input.terms ?? {}, defaultTerms(a.id));
  return tx(() => {
    const id = Number(
      db()
        .prepare(
          `INSERT INTO tickets (client_id, title, description, raised_by, assignee_id, priority, due_date, status, created_at, updated_at,
             client_billing, client_amount, worker_basis, worker_amount)
           VALUES (?,?,?,?,?,?,?, 'open', ?, ?, ?,?,?,?)`,
        )
        .run(input.clientId, input.title, input.description, user.id, a.id, input.priority, input.dueDate, now(), now(),
          terms.client_billing, terms.client_amount, terms.worker_basis, terms.worker_amount).lastInsertRowid,
    );
    log(user, id, "ticket_raised", `Assigned to ${a.name}`);
    return id;
  });
}

export type TicketAction = "start" | "report" | "resolve" | "reopen";

export function actOnTicket(user: User, id: number, action: TicketAction, input: { result?: string; minutes?: number; reason?: string }) {
  const t = getTicket(user, id);
  const isAssignee = t.assignee_id === user.id;
  const set = (fields: Record<string, string | number | null>, event: string, detail = "", after?: () => void) =>
    tx(() => {
      const cols = Object.keys(fields);
      db()
        .prepare(`UPDATE tickets SET ${cols.map((c) => `${c} = ?`).join(", ")}, updated_at = ? WHERE id = ?`)
        .run(...cols.map((c) => fields[c]), now(), id);
      log(user, id, event, detail);
      after?.();
    });
  switch (action) {
    case "start":
      if (!isAssignee) throw forbidden("Only the assignee can start this ticket.");
      if (!["open", "reopened"].includes(t.status)) throw badRequest("This ticket can't be started now.");
      return set({ status: "in_progress" }, "ticket_started");
    case "report": {
      if (!isAssignee) throw forbidden("Only the assignee can report results.");
      if (!["open", "in_progress", "reopened"].includes(t.status)) throw badRequest("This ticket can't be reported now.");
      const result = (input.result ?? "").trim();
      if (result.length < 10) throw badRequest("Write the result (what you found or did) before reporting.");
      const minutes = Math.max(0, Math.min(100_000, Math.round(Number(input.minutes) || 0)));
      return set(
        { status: "reported", result: result.slice(0, 8000), minutes_spent: t.minutes_spent + minutes },
        "ticket_reported",
        minutes ? `${minutes} min logged` : "",
      );
    }
    case "resolve":
      if (!canReview(user, t)) throw forbidden("Only the person who raised the ticket (or a partner) can resolve it.");
      if (t.status !== "reported") throw badRequest("The assignee hasn't reported a result yet.");
      if (isAssignee) throw forbidden("You can't resolve a ticket you worked on; whoever raised it (or a partner) reviews it.");
      return set({ status: "resolved", resolved_at: now(), reopen_reason: "" }, "ticket_resolved", "", () => draftForTicket(user, id));
    case "reopen":
      if (!canReview(user, t)) throw forbidden("Only the person who raised the ticket (or a partner) can reopen it.");
      if (!["reported", "resolved"].includes(t.status)) throw badRequest("Only reported or resolved tickets can be reopened.");
      if (!input.reason) throw badRequest("Say what still needs doing.");
      return set({ status: "reopened", reopen_reason: input.reason, resolved_at: null }, "ticket_reopened", input.reason);
    default:
      throw badRequest("Unknown action.");
  }
}

export function postTicketMessage(user: User, id: number, body: string) {
  const t = getTicket(user, id);
  db().prepare("INSERT INTO ticket_messages (ticket_id, user_id, body, created_at) VALUES (?,?,?,?)").run(t.id, user.id, body, now());
}

type Terms = { client_billing: Basis; client_amount: number; worker_basis: Basis; worker_amount: number };

/** Billing terms from a form body, falling back to the given defaults. Amounts are whole rupees. */
function cleanTerms(b: Record<string, unknown>, fallback: Terms): Terms {
  const basis = (v: unknown, d: Basis, label: string): Basis => {
    if (v === undefined || v === "") return d;
    if (!BASES.includes(v as Basis)) throw badRequest(`Pick how the ${label} is worked out.`);
    return v as Basis;
  };
  const amount = (v: unknown, d: number, label: string) => {
    if (v === undefined || v === "") return d;
    const n = Math.round(Number(v));
    if (!Number.isFinite(n) || n < 0 || n > 10_000_000) throw badRequest(`Enter the ${label} in rupees.`);
    return n;
  };
  const t: Terms = {
    client_billing: basis(b.client_billing, fallback.client_billing, "client charge"),
    client_amount: amount(b.client_amount, fallback.client_amount, "client charge"),
    worker_basis: basis(b.worker_basis, fallback.worker_basis, "worker payout"),
    worker_amount: amount(b.worker_amount, fallback.worker_amount, "worker payout"),
  };
  if (t.client_billing !== "none" && !t.client_amount) throw badRequest("Enter the client charge, or choose Not billed.");
  if (t.worker_basis !== "none" && !t.worker_amount) throw badRequest("Enter the worker payout, or choose Not paid separately.");
  return t;
}

/** The raiser (or a partner / admin) may change billing terms until the ticket is resolved. */
export function updateTerms(user: User, id: number, b: Record<string, unknown>) {
  const t = getTicket(user, id);
  if (!canReview(user, t)) throw forbidden("Only the person who raised the ticket (or a partner) can change its billing.");
  if (t.status === "resolved") throw badRequest("This ticket is resolved; its invoice and payout are already drafted.");
  const terms = cleanTerms(b, t);
  tx(() => {
    db()
      .prepare("UPDATE tickets SET client_billing = ?, client_amount = ?, worker_basis = ?, worker_amount = ?, updated_at = ? WHERE id = ?")
      .run(terms.client_billing, terms.client_amount, terms.worker_basis, terms.worker_amount, now(), id);
    log(user, id, "ticket_terms", `Client ${terms.client_billing} ₹${terms.client_amount} · worker ${terms.worker_basis} ₹${terms.worker_amount}`);
  });
}
