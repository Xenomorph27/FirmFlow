import "server-only";
import { db, plain } from "./db";
import type { User } from "./auth";
import { listEngagements, visibleWhere, type Engagement } from "./access";
import { today } from "./format";
import { listItems } from "./compliance/service";
import { listTickets, ticketNo } from "./tickets";

export type WaitingItem = {
  kind: "task" | "engagement" | "compliance" | "ticket";
  /** Where the item opens; defaults to the engagement page. */
  href?: string;
  engagementId: number;
  engagementTitle: string;
  clientName: string;
  title: string;
  reason: string;
  due: string;
};

/** What needs this user's action next, depending on their role. */
export function waitingOn(user: User): WaitingItem[] {
  const out: WaitingItem[] = [];
  const taskRows = (where: string, args: (string | number)[]) =>
    db()
      .prepare(
        `SELECT t.title, t.status, t.due_date, e.id AS eid, e.title AS etitle, c.name AS client
         FROM tasks t JOIN engagements e ON e.id = t.engagement_id JOIN clients c ON c.id = e.client_id
         WHERE e.status = 'open' AND ${where} ORDER BY t.due_date`,
      )
      .all(...args) as { title: string; status: string; due_date: string; eid: number; etitle: string; client: string }[];

  // Assigned work (anyone can be an assignee).
  for (const t of taskRows("t.assignee_id = ? AND t.status IN ('todo','in_progress','returned')", [user.id])) {
    out.push({
      kind: "task",
      engagementId: t.eid,
      engagementTitle: t.etitle,
      clientName: t.client,
      title: t.title,
      reason: t.status === "returned" ? "Returned to you, needs rework" : "Assigned to you",
      due: t.due_date,
    });
  }
  // Managers (and admins) review submitted work.
  if (user.role === "manager" || user.role === "admin") {
    const mine = user.role === "admin" ? "1 = 1" : "e.manager_id = ?";
    for (const t of taskRows(`t.status = 'submitted' AND ${mine}`, user.role === "admin" ? [] : [user.id])) {
      out.push({
        kind: "task",
        engagementId: t.eid,
        engagementTitle: t.etitle,
        clientName: t.client,
        title: t.title,
        reason: "Submitted, waiting for your review",
        due: t.due_date,
      });
    }
    // Engagements where every task is approved: ready to send to the partner.
    for (const e of listEngagements(user, { status: "open" })) {
      const counts = db()
        .prepare("SELECT COUNT(*) AS n, SUM(status = 'approved') AS done FROM tasks WHERE engagement_id = ?")
        .get(e.id) as { n: number; done: number | null };
      if (counts.n > 0 && counts.n === (counts.done ?? 0) && (user.role === "admin" || e.manager_id === user.id)) {
        out.push({
          kind: "engagement",
          engagementId: e.id,
          engagementTitle: e.title,
          clientName: e.client_name,
          title: e.title,
          reason: "All tasks approved: send to the partner",
          due: e.deadline,
        });
      }
    }
  }
  // Partners (and admins) give final approval.
  if (user.role === "partner" || user.role === "admin") {
    for (const e of listEngagements(user, { status: "partner_review" })) {
      out.push({
        kind: "engagement",
        engagementId: e.id,
        engagementTitle: e.title,
        clientName: e.client_name,
        title: e.title,
        reason: "Waiting for your final approval",
        due: e.deadline,
      });
    }
  }
  // Standard automation: compliance work open for me, and submitted work I review.
  for (const it of listItems(user, { view: "mine" })) {
    out.push({
      kind: "compliance",
      href: `/compliance/${it.id}`,
      engagementId: 0,
      engagementTitle: it.period,
      clientName: it.client_name,
      title: it.title,
      reason: it.status === "returned" ? "Returned to you, needs rework" : it.status === "approved" ? "Approved: file it and record the acknowledgement" : "Compliance filing assigned to you",
      due: it.due_date,
    });
  }
  if (user.role !== "staff") {
    for (const it of listItems(user, { view: "review" })) {
      if (it.assignee_id === user.id) continue;
      out.push({
        kind: "compliance",
        href: `/compliance/${it.id}`,
        engagementId: 0,
        engagementTitle: it.period,
        clientName: it.client_name,
        title: it.title,
        reason: "Compliance work submitted, waiting for your review",
        due: it.due_date,
      });
    }
  }
  // Special automation: tickets assigned to me, and reported tickets I review.
  for (const k of listTickets(user, { view: "mine" })) {
    out.push({
      kind: "ticket",
      href: `/tickets/${k.id}`,
      engagementId: 0,
      engagementTitle: ticketNo(k.id),
      clientName: k.client_name,
      title: k.title,
      reason: k.status === "reopened" ? "Returned to you, needs rework" : "Ticket assigned to you",
      due: k.due_date,
    });
  }
  if (user.role !== "staff") {
    for (const k of listTickets(user, { view: "review" })) {
      out.push({
        kind: "ticket",
        href: `/tickets/${k.id}`,
        engagementId: 0,
        engagementTitle: ticketNo(k.id),
        clientName: k.client_name,
        title: k.title,
        reason: "Ticket result reported, waiting for your review",
        due: k.due_date,
      });
    }
  }
  return out.sort((a, b) => a.due.localeCompare(b.due));
}

export function overdueTasks(user: User) {
  const v = visibleWhere(user);
  const staffOnly = user.role === "staff" ? " AND t.assignee_id = ?" : "";
  return db()
    .prepare(
      `SELECT t.id, t.title, t.due_date, u.name AS assignee, e.id AS eid, e.title AS etitle
       FROM tasks t JOIN engagements e ON e.id = t.engagement_id JOIN users u ON u.id = t.assignee_id
       WHERE ${v.sql} AND e.status = 'open' AND t.status != 'approved' AND t.due_date < ?${staffOnly}
       ORDER BY t.due_date`,
    )
    .all(...v.args, today(), ...(user.role === "staff" ? [user.id] : [])) as {
    id: number;
    title: string;
    due_date: string;
    assignee: string;
    eid: number;
    etitle: string;
  }[];
}

export function readyToBill(user: User): (Engagement & { invoice_number: string | null })[] {
  return listEngagements(user, { status: "approved" }).map((e) => {
    const inv = db().prepare("SELECT number FROM invoices WHERE engagement_id = ?").get(e.id) as { number: string } | undefined;
    return { ...e, invoice_number: inv?.number ?? null };
  });
}

export function recentActivity(user: User, limit = 8) {
  const v = visibleWhere(user);
  return db()
    .prepare(
      `SELECT ev.action, ev.detail, ev.created_at, u.name AS who, e.id AS eid, e.title AS etitle
       FROM events ev JOIN engagements e ON e.id = ev.engagement_id JOIN users u ON u.id = ev.user_id
       WHERE ${v.sql} ORDER BY ev.created_at DESC LIMIT ?`,
    )
    .all(...v.args, limit) as { action: string; detail: string; created_at: number; who: string; eid: number; etitle: string }[];
}

export function people(role?: string) {
  return plain<{
    id: number;
    name: string;
    role: string;
    title: string;
    department: string;
    email: string;
    active: number;
    pay_rate: number;
  }>(
    db()
      .prepare(`SELECT id, name, role, title, department, email, active, pay_rate FROM users ${role ? "WHERE role = ? AND active = 1" : ""} ORDER BY name`)
      .all(...(role ? [role] : [])),
  );
}
