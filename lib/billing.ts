import "server-only";
import { db, now, plain, plainOne, tx } from "./db";
import type { User } from "./auth";
import { badRequest, forbidden, notFound } from "./http";

/**
 * Ticket billing (special automation). When a ticket is resolved, FirmFlow drafts:
 *   - a client invoice from the ticket's client terms (hourly rate × time logged, or a fixed fee), GST at 18%
 *   - a worker payout statement for the assignee (their hourly rate × time logged, or a fixed amount)
 * Drafts only: FirmFlow never sends an invoice or makes a payment. A partner or admin approves a payout
 * and records when and how it was paid outside FirmFlow.
 *
 * Who sees what: admin / partner see everything; managers see invoices for tickets they raised and
 * their own payouts; staff see only their own payouts.
 */

export type Basis = "hourly" | "fixed" | "none";
export const BASES: Basis[] = ["hourly", "fixed", "none"];
export const BASIS_LABEL: Record<Basis, string> = { hourly: "Per hour", fixed: "Fixed", none: "Not billed" };

const pad = (id: number) => String(id).padStart(4, "0");
export const invoiceNo = (ticketId: number) => `INV-T-${pad(ticketId)}`;
export const payoutNo = (ticketId: number) => `PAY-T-${pad(ticketId)}`;

/** ₹ for a basis: hourly rate × minutes (to the rupee), or the fixed amount. */
export const amountFor = (basis: string, rate: number, minutes: number) =>
  basis === "hourly" ? Math.round((rate * minutes) / 60) : basis === "fixed" ? rate : 0;

export const isFinance = (user: User) => user.role === "admin" || user.role === "partner";

type TicketTerms = {
  id: number;
  title: string;
  client_name: string;
  assignee_id: number;
  assignee_name: string;
  minutes_spent: number;
  client_billing: Basis;
  client_amount: number;
  worker_basis: Basis;
  worker_amount: number;
};

/**
 * Writes (or refreshes) the drafts for a ticket that has just been resolved. Call inside the resolve transaction.
 * A re-resolved ticket updates its invoice and its payout while the payout is still a draft.
 */
export function draftForTicket(user: User, ticketId: number) {
  const t = db()
    .prepare(
      `SELECT k.id, k.title, k.assignee_id, k.minutes_spent, k.client_billing, k.client_amount, k.worker_basis, k.worker_amount,
              c.name AS client_name, a.name AS assignee_name
       FROM tickets k JOIN clients c ON c.id = k.client_id JOIN users a ON a.id = k.assignee_id WHERE k.id = ?`,
    )
    .get(ticketId) as TicketTerms;
  const log = (action: string, detail: string) =>
    db()
      .prepare("INSERT INTO events (engagement_id, ticket_id, user_id, action, detail, created_at) VALUES (NULL,?,?,?,?,?)")
      .run(ticketId, user.id, action, detail, now());
  const hours = `${(t.minutes_spent / 60).toFixed(2).replace(/\.?0+$/, "")} h`;

  if (t.client_billing !== "none") {
    const amount = amountFor(t.client_billing, t.client_amount, t.minutes_spent);
    const description =
      t.client_billing === "hourly"
        ? `T-${pad(t.id)} ${t.title}: ${hours} at ₹${t.client_amount}/h`
        : `T-${pad(t.id)} ${t.title}: fixed fee`;
    db()
      .prepare(
        `INSERT INTO ticket_invoices (ticket_id, number, description, amount, created_by, created_at) VALUES (?,?,?,?,?,?)
         ON CONFLICT(ticket_id) DO UPDATE SET description = excluded.description, amount = excluded.amount`,
      )
      .run(t.id, invoiceNo(t.id), description, amount, user.id, now());
    log("invoice_drafted_ticket", `${invoiceNo(t.id)} · ₹${amount.toLocaleString("en-IN")} + GST`);
  }

  if (t.worker_basis !== "none") {
    const amount = amountFor(t.worker_basis, t.worker_amount, t.minutes_spent);
    const existing = db().prepare("SELECT status FROM worker_payouts WHERE ticket_id = ?").get(t.id) as { status: string } | undefined;
    if (existing && existing.status !== "draft") {
      log("payout_drafted", `${payoutNo(t.id)} already ${existing.status}; not changed`);
      return;
    }
    db()
      .prepare(
        `INSERT INTO worker_payouts (ticket_id, user_id, number, basis, minutes, rate, amount, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)
         ON CONFLICT(ticket_id) DO UPDATE SET user_id = excluded.user_id, basis = excluded.basis, minutes = excluded.minutes,
           rate = excluded.rate, amount = excluded.amount`,
      )
      .run(t.id, t.assignee_id, payoutNo(t.id), t.worker_basis, t.minutes_spent, t.worker_amount, amount, user.id, now());
    log("payout_drafted", `${payoutNo(t.id)} for ${t.assignee_name} · ₹${amount.toLocaleString("en-IN")}`);
  }
}

// ------------------------------------------------------------------ queries

export type Invoice = {
  id: number;
  ticket_id: number;
  number: string;
  description: string;
  amount: number;
  gst_rate: number;
  created_at: number;
  client_id: number;
  client_name: string;
  client_gstin: string;
  ticket_title: string;
  raised_by: number;
  created_by_name: string;
};

export type Payout = {
  id: number;
  ticket_id: number;
  user_id: number;
  worker_name: string;
  worker_email: string;
  number: string;
  basis: Basis;
  minutes: number;
  rate: number;
  amount: number;
  status: "draft" | "approved" | "paid";
  created_at: number;
  approved_by_name: string | null;
  paid_on: string;
  pay_ref: string;
  client_name: string;
  ticket_title: string;
};

export const gstOf = (inv: { amount: number; gst_rate: number }) => Math.round((inv.amount * inv.gst_rate) / 100);

const INVOICE_SELECT = `
  SELECT i.*, c.id AS client_id, c.name AS client_name, c.gstin AS client_gstin, k.title AS ticket_title, k.raised_by,
         u.name AS created_by_name
  FROM ticket_invoices i JOIN tickets k ON k.id = i.ticket_id JOIN clients c ON c.id = k.client_id JOIN users u ON u.id = i.created_by`;

const PAYOUT_SELECT = `
  SELECT p.*, w.name AS worker_name, w.email AS worker_email, a.name AS approved_by_name, c.name AS client_name, k.title AS ticket_title
  FROM worker_payouts p JOIN users w ON w.id = p.user_id LEFT JOIN users a ON a.id = p.approved_by
  JOIN tickets k ON k.id = p.ticket_id JOIN clients c ON c.id = k.client_id`;

function invoiceScope(user: User): { sql: string; args: number[] } {
  if (isFinance(user)) return { sql: "1 = 1", args: [] };
  if (user.role === "manager") return { sql: "k.raised_by = ?", args: [user.id] };
  return { sql: "0 = 1", args: [] };
}
const payoutScope = (user: User): { sql: string; args: number[] } =>
  isFinance(user) ? { sql: "1 = 1", args: [] } : { sql: "p.user_id = ?", args: [user.id] };

export const canSeeInvoices = (user: User) => user.role !== "staff";

export function listInvoices(user: User): Invoice[] {
  const s = invoiceScope(user);
  return plain<Invoice>(db().prepare(`${INVOICE_SELECT} WHERE ${s.sql} ORDER BY i.created_at DESC`).all(...s.args));
}

export function getInvoice(user: User, id: number): Invoice {
  const s = invoiceScope(user);
  const row = plainOne<Invoice>(db().prepare(`${INVOICE_SELECT} WHERE i.id = ? AND ${s.sql}`).get(id, ...s.args));
  if (!row) throw notFound("Invoice not found.");
  return row;
}

export function listPayouts(user: User, status?: string): Payout[] {
  const s = payoutScope(user);
  const where = status ? `${s.sql} AND p.status = ?` : s.sql;
  return plain<Payout>(
    db()
      .prepare(`${PAYOUT_SELECT} WHERE ${where} ORDER BY CASE p.status WHEN 'draft' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, p.created_at DESC`)
      .all(...s.args, ...(status ? [status] : [])),
  );
}

export function getPayout(user: User, id: number): Payout {
  const s = payoutScope(user);
  const row = plainOne<Payout>(db().prepare(`${PAYOUT_SELECT} WHERE p.id = ? AND ${s.sql}`).get(id, ...s.args));
  if (!row) throw notFound("Payout not found.");
  return row;
}

/** Billing documents for one ticket, as far as this user may see them. */
export function ticketBilling(user: User, ticketId: number) {
  const inv = invoiceScope(user);
  const pay = payoutScope(user);
  return {
    invoice: plainOne<Invoice>(db().prepare(`${INVOICE_SELECT} WHERE i.ticket_id = ? AND ${inv.sql}`).get(ticketId, ...inv.args)) ?? null,
    payout: plainOne<Payout>(db().prepare(`${PAYOUT_SELECT} WHERE p.ticket_id = ? AND ${pay.sql}`).get(ticketId, ...pay.args)) ?? null,
  };
}

export function billingTotals(user: User) {
  const inv = listInvoices(user);
  const pay = listPayouts(user);
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  return {
    invoiced: sum(inv.map((i) => i.amount)),
    invoices: inv.length,
    toApprove: sum(pay.filter((p) => p.status === "draft").map((p) => p.amount)),
    toPay: sum(pay.filter((p) => p.status === "approved").map((p) => p.amount)),
    paid: sum(pay.filter((p) => p.status === "paid").map((p) => p.amount)),
  };
}

// ------------------------------------------------------------------ payout workflow

export type PayoutAction = "adjust" | "approve" | "paid" | "unapprove";

/** draft → approved → paid. Partners and admins only; nobody approves their own payout. */
export function actOnPayout(user: User, id: number, action: PayoutAction, b: { amount?: unknown; paidOn?: unknown; ref?: unknown } = {}) {
  if (!isFinance(user)) throw forbidden("Only partners and admins handle payouts.");
  const p = getPayout(user, id);
  if (p.user_id === user.id && action !== "adjust") throw forbidden("Someone else has to approve or pay your own payout.");
  const log = (event: string, detail: string) =>
    db()
      .prepare("INSERT INTO events (engagement_id, ticket_id, user_id, action, detail, created_at) VALUES (NULL,?,?,?,?,?)")
      .run(p.ticket_id, user.id, event, detail, now());
  tx(() => {
    switch (action) {
      case "adjust": {
        if (p.status !== "draft") throw badRequest("Only a draft payout can be changed.");
        const amount = Math.round(Number(b.amount));
        if (!Number.isFinite(amount) || amount < 0 || amount > 10_000_000) throw badRequest("Enter an amount in rupees.");
        db().prepare("UPDATE worker_payouts SET amount = ? WHERE id = ?").run(amount, id);
        return log("payout_drafted", `${p.number} changed to ₹${amount.toLocaleString("en-IN")}`);
      }
      case "approve":
        if (p.status !== "draft") throw badRequest("Only a draft payout can be approved.");
        db().prepare("UPDATE worker_payouts SET status = 'approved', approved_by = ? WHERE id = ?").run(user.id, id);
        return log("payout_approved", `${p.number} · ₹${p.amount.toLocaleString("en-IN")}`);
      case "unapprove":
        if (p.status !== "approved") throw badRequest("Only an approved, unpaid payout can go back to draft.");
        db().prepare("UPDATE worker_payouts SET status = 'draft', approved_by = NULL WHERE id = ?").run(id);
        return log("payout_drafted", `${p.number} back to draft`);
      case "paid": {
        if (p.status !== "approved") throw badRequest("Approve the payout first.");
        const paidOn = typeof b.paidOn === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.paidOn) ? b.paidOn : "";
        if (!paidOn) throw badRequest("Enter the date it was paid.");
        const ref = typeof b.ref === "string" ? b.ref.trim().slice(0, 80) : "";
        if (!ref) throw badRequest("Enter the payment reference (UTR, cheque no. or 'cash').");
        db().prepare("UPDATE worker_payouts SET status = 'paid', paid_on = ?, pay_ref = ? WHERE id = ?").run(paidOn, ref, id);
        return log("payout_paid", `${p.number} · paid ${paidOn} · ${ref}`);
      }
      default:
        throw badRequest("Unknown action.");
    }
  });
}

/** Default billing terms for a new ticket: the firm's standard hourly rate and the assignee's own rate. */
export function defaultTerms(assigneeId: number) {
  const rate = (db().prepare("SELECT pay_rate FROM users WHERE id = ?").get(assigneeId) as { pay_rate: number } | undefined)?.pay_rate ?? 0;
  return { client_billing: "hourly" as Basis, client_amount: 2500, worker_basis: (rate ? "hourly" : "none") as Basis, worker_amount: rate };
}
