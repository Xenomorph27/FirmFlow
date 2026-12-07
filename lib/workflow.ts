import "server-only";
import { db, now, tx } from "./db";
import type { User } from "./auth";
import { badRequest, forbidden, notFound } from "./http";
import { getEngagement, isManagerOf, isPartnerOf, listTasks, type Task } from "./access";

/** Appends to the history table. Every state change goes through here. */
export function logEvent(user: User, engagementId: number, action: string, detail = "", taskId?: number) {
  db()
    .prepare("INSERT INTO events (engagement_id, task_id, user_id, action, detail, created_at) VALUES (?,?,?,?,?,?)")
    .run(engagementId, taskId ?? null, user.id, action, detail, now());
}

function userWithRole(userId: number, roles: string[]) {
  const row = db().prepare("SELECT id, name, role FROM users WHERE id = ? AND active = 1").get(userId) as
    | { id: number; name: string; role: string }
    | undefined;
  if (!row || !roles.includes(row.role)) throw badRequest("Pick a valid person for that role.");
  return row;
}

// ---------------------------------------------------------------- engagements

export function createEngagement(
  user: User,
  input: {
    title: string;
    clientName: string;
    clientGstin: string;
    managerId: number;
    partnerId?: number;
    deadline: string;
    fee: number;
    instructions: string;
  },
): number {
  if (user.role !== "partner" && user.role !== "admin") {
    throw forbidden("Only a partner or administrator can create an engagement.");
  }
  const partnerId = user.role === "partner" ? user.id : (input.partnerId ?? 0);
  userWithRole(partnerId, ["partner"]);
  const manager = userWithRole(input.managerId, ["manager"]);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.deadline)) throw badRequest("Deadline must be a date.");
  if (!Number.isFinite(input.fee) || input.fee < 0) throw badRequest("Fee must be zero or more.");

  return tx(() => {
    const existing = db().prepare("SELECT id FROM clients WHERE lower(name) = lower(?)").get(input.clientName) as
      | { id: number }
      | undefined;
    const clientId =
      existing?.id ??
      Number(
        db()
          .prepare("INSERT INTO clients (name, gstin) VALUES (?, ?)")
          .run(input.clientName, input.clientGstin).lastInsertRowid,
      );
    const engagementId = Number(
      db()
        .prepare(
          `INSERT INTO engagements (title, client_id, partner_id, manager_id, deadline, instructions, fee, status, created_at)
           VALUES (?,?,?,?,?,?,?, 'open', ?)`,
        )
        .run(input.title, clientId, partnerId, manager.id, input.deadline, input.instructions, Math.round(input.fee), now())
        .lastInsertRowid,
    );
    logEvent(user, engagementId, "created", `Engagement created and assigned to ${manager.name}`);
    return engagementId;
  });
}

/** Manager hands a finished engagement (all tasks approved) to the partner. */
export function sendToPartner(user: User, engagementId: number) {
  const e = getEngagement(user, engagementId);
  if (!isManagerOf(user, e)) throw forbidden("Only the engagement's manager can send it for partner review.");
  if (e.status !== "open") throw badRequest("This engagement is not in progress.");
  const tasks = listTasks(e.id);
  if (tasks.length === 0) throw badRequest("Add at least one task before sending for review.");
  const pending = tasks.filter((t) => t.status !== "approved");
  if (pending.length) throw badRequest(`${pending.length} task(s) still need your approval first.`);
  tx(() => {
    db().prepare("UPDATE engagements SET status = 'partner_review', return_reason = '' WHERE id = ?").run(e.id);
    logEvent(user, e.id, "sent_to_partner", "All tasks approved; sent for partner review");
  });
}

/** Partner's final decision. Approval makes the engagement ready to bill. */
export function partnerDecision(user: User, engagementId: number, decision: "approve" | "return", reason: string) {
  const e = getEngagement(user, engagementId);
  if (!isPartnerOf(user, e)) throw forbidden("Only the engagement's partner can give final approval.");
  if (e.status !== "partner_review") throw badRequest("This engagement isn't waiting for partner review.");
  if (decision === "return" && !reason) throw badRequest("Say why you're returning it.");
  tx(() => {
    if (decision === "approve") {
      db().prepare("UPDATE engagements SET status = 'approved', return_reason = '' WHERE id = ?").run(e.id);
      logEvent(user, e.id, "partner_approved", "Final approval given; ready to bill");
    } else {
      db().prepare("UPDATE engagements SET status = 'open', return_reason = ? WHERE id = ?").run(reason, e.id);
      logEvent(user, e.id, "partner_returned", reason);
    }
  });
}

// ---------------------------------------------------------------------- tasks

export function addTask(
  user: User,
  engagementId: number,
  input: { title: string; assigneeId: number; dueDate: string; instructions: string },
) {
  const e = getEngagement(user, engagementId);
  if (!isManagerOf(user, e)) throw forbidden("Only the engagement's manager can add tasks.");
  if (e.status !== "open") throw badRequest("Tasks can only be added while the engagement is in progress.");
  const assignee = userWithRole(input.assigneeId, ["staff", "manager"]);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)) throw badRequest("Due date must be a date.");
  tx(() => {
    const taskId = Number(
      db()
        .prepare(
          "INSERT INTO tasks (engagement_id, title, assignee_id, due_date, instructions, status, updated_at) VALUES (?,?,?,?,?, 'todo', ?)",
        )
        .run(e.id, input.title, assignee.id, input.dueDate, input.instructions, now()).lastInsertRowid,
    );
    logEvent(user, e.id, "task_assigned", `${input.title} → ${assignee.name}`, taskId);
  });
}

export type TaskAction = "start" | "submit" | "approve" | "return";

/**
 * Task state machine:
 *   assignee: todo/returned → in_progress (start); todo/in_progress/returned → submitted (submit)
 *   manager:  submitted → approved | returned (with a reason)
 */
export function actOnTask(user: User, taskId: number, action: TaskAction, reason: string) {
  const task = db().prepare("SELECT * FROM tasks WHERE id = ?").get(taskId) as Task | undefined;
  if (!task) throw notFound("Task not found.");
  const e = getEngagement(user, task.engagement_id); // 404s if the user can't see it
  if (e.status !== "open") throw badRequest("This engagement is no longer in progress.");

  const isAssignee = task.assignee_id === user.id;
  let next: Task["status"];
  let event: string;
  switch (action) {
    case "start":
      if (!isAssignee) throw forbidden("Only the assignee can start this task.");
      if (!["todo", "returned"].includes(task.status)) throw badRequest("This task can't be started now.");
      next = "in_progress";
      event = "task_started";
      break;
    case "submit":
      if (!isAssignee) throw forbidden("Only the assignee can submit this task.");
      if (!["todo", "in_progress", "returned"].includes(task.status)) throw badRequest("This task can't be submitted now.");
      next = "submitted";
      event = "task_submitted";
      break;
    case "approve":
    case "return":
      if (!isManagerOf(user, e)) throw forbidden("Only the engagement's manager can review tasks.");
      if (task.status !== "submitted") throw badRequest("Only submitted work can be reviewed.");
      if (action === "approve" && isAssignee) throw forbidden("You can't approve your own work.");
      if (action === "return" && !reason) throw badRequest("Say why you're returning it.");
      next = action === "approve" ? "approved" : "returned";
      event = action === "approve" ? "task_approved" : "task_returned";
      break;
    default:
      throw badRequest("Unknown action.");
  }
  tx(() => {
    db()
      .prepare("UPDATE tasks SET status = ?, return_reason = ?, updated_at = ? WHERE id = ?")
      .run(next, action === "return" ? reason : action === "approve" ? "" : task.return_reason, now(), task.id);
    logEvent(user, e.id, event, action === "return" ? `${task.title}: ${reason}` : task.title, task.id);
  });
}

// ------------------------------------------------------------ messages, bills

export function postMessage(user: User, engagementId: number, body: string) {
  const e = getEngagement(user, engagementId);
  db()
    .prepare("INSERT INTO messages (engagement_id, user_id, body, created_at) VALUES (?,?,?,?)")
    .run(e.id, user.id, body, now());
}

/** Prepares a draft invoice for an approved engagement. Nothing is ever sent. */
export function draftInvoice(user: User, engagementId: number) {
  const e = getEngagement(user, engagementId);
  if (!isPartnerOf(user, e) && !isManagerOf(user, e)) throw forbidden("Only the partner or manager can draft the invoice.");
  if (e.status !== "approved") throw badRequest("Only approved engagements can be billed.");
  const exists = db().prepare("SELECT id FROM invoices WHERE engagement_id = ?").get(e.id);
  if (exists) throw badRequest("A draft invoice already exists.");
  const year = new Date().getFullYear();
  const seq = (db().prepare("SELECT COUNT(*) AS n FROM invoices").get() as { n: number }).n + 1;
  tx(() => {
    db()
      .prepare("INSERT INTO invoices (engagement_id, number, amount, created_by, created_at) VALUES (?,?,?,?,?)")
      .run(e.id, `FF/${year}/${String(seq).padStart(4, "0")}`, e.fee, user.id, now());
    logEvent(user, e.id, "invoice_drafted", `Draft invoice for ₹${e.fee.toLocaleString("en-IN")} (not sent)`);
  });
}
