import "server-only";
import { db, plain, plainOne } from "./db";
import type { User } from "./auth";
import { notFound } from "./http";

export type EngagementStatus = "open" | "partner_review" | "approved";
export type TaskStatus = "todo" | "in_progress" | "submitted" | "returned" | "approved";

export type Engagement = {
  id: number;
  title: string;
  client_id: number;
  client_name: string;
  client_gstin: string;
  partner_id: number;
  partner_name: string;
  manager_id: number;
  manager_name: string;
  deadline: string;
  instructions: string;
  fee: number;
  status: EngagementStatus;
  return_reason: string;
  created_at: number;
};

export type Task = {
  id: number;
  engagement_id: number;
  title: string;
  assignee_id: number;
  assignee_name: string;
  due_date: string;
  instructions: string;
  status: TaskStatus;
  return_reason: string;
  updated_at: number;
};

const ENGAGEMENT_SELECT = `
  SELECT e.*, c.name AS client_name, c.gstin AS client_gstin,
         p.name AS partner_name, m.name AS manager_name
  FROM engagements e
  JOIN clients c ON c.id = e.client_id
  JOIN users p ON p.id = e.partner_id
  JOIN users m ON m.id = e.manager_id`;

/**
 * SQL condition (on alias e) limiting engagements to those this user may see:
 * admins see all, partners and managers their own, staff those with a task assigned to them.
 */
export function visibleWhere(user: User): { sql: string; args: number[] } {
  switch (user.role) {
    case "admin":
      return { sql: "1 = 1", args: [] };
    case "partner":
      return { sql: "e.partner_id = ?", args: [user.id] };
    case "manager":
      return { sql: "e.manager_id = ?", args: [user.id] };
    case "staff":
      return {
        sql: "EXISTS (SELECT 1 FROM tasks t WHERE t.engagement_id = e.id AND t.assignee_id = ?)",
        args: [user.id],
      };
  }
}

export function listEngagements(user: User, opts: { q?: string; status?: string } = {}): Engagement[] {
  const v = visibleWhere(user);
  const where = [v.sql];
  const args: (string | number)[] = [...v.args];
  if (opts.q) {
    where.push("(e.title LIKE ? OR c.name LIKE ?)");
    args.push(`%${opts.q}%`, `%${opts.q}%`);
  }
  if (opts.status && ["open", "partner_review", "approved"].includes(opts.status)) {
    where.push("e.status = ?");
    args.push(opts.status);
  }
  return plain<Engagement>(
    db().prepare(`${ENGAGEMENT_SELECT} WHERE ${where.join(" AND ")} ORDER BY e.deadline ASC`).all(...args),
  );
}

/** Loads an engagement the user may see, or throws 404 (never reveals that it exists). */
export function getEngagement(user: User, engagementId: number): Engagement {
  const v = visibleWhere(user);
  const row = plainOne<Engagement>(
    db().prepare(`${ENGAGEMENT_SELECT} WHERE e.id = ? AND ${v.sql}`).get(engagementId, ...v.args),
  );
  if (!row) throw notFound("Engagement not found.");
  return row;
}

export function listTasks(engagementId: number): Task[] {
  return plain<Task>(
    db()
      .prepare(
        `SELECT t.*, u.name AS assignee_name FROM tasks t JOIN users u ON u.id = t.assignee_id
         WHERE t.engagement_id = ? ORDER BY t.id`,
      )
      .all(engagementId),
  );
}

export const isPartnerOf = (u: User, e: Engagement) => u.role === "admin" || e.partner_id === u.id;
export const isManagerOf = (u: User, e: Engagement) => u.role === "admin" || e.manager_id === u.id;
