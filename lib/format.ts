/** Shared display helpers (safe on server and client). */

/** Indian-format rupees; negatives as "−₹1,234". */
export const inr = (n: number) =>
  (n < 0 ? "−₹" : "₹") +
  Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });

export const fmtDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

export const fmtTime = (ms: number) =>
  new Date(ms).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** Today's date in local time as YYYY-MM-DD. */
export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Days until an ISO date (negative = overdue). */
export const daysUntil = (iso: string) =>
  Math.round((new Date(`${iso}T00:00:00`).getTime() - new Date(`${today()}T00:00:00`).getTime()) / 86_400_000);

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

export const ROLE_LABEL: Record<string, string> = {
  admin: "Administrator",
  partner: "Partner",
  manager: "Manager",
  staff: "Staff",
};

export const ENGAGEMENT_STATUS: Record<string, { label: string; tone: Tone }> = {
  open: { label: "In progress", tone: "indigo" },
  partner_review: { label: "With partner", tone: "amber" },
  approved: { label: "Ready to bill", tone: "green" },
};

export const TASK_STATUS: Record<string, { label: string; tone: Tone }> = {
  todo: { label: "To do", tone: "slate" },
  in_progress: { label: "In progress", tone: "indigo" },
  submitted: { label: "Awaiting review", tone: "amber" },
  returned: { label: "Returned", tone: "red" },
  approved: { label: "Approved", tone: "green" },
};

export type Tone = "slate" | "indigo" | "amber" | "green" | "red";

export const EVENT_LABEL: Record<string, string> = {
  created: "Engagement created",
  task_assigned: "Task assigned",
  task_started: "Task started",
  task_submitted: "Work submitted",
  task_approved: "Task approved",
  task_returned: "Task returned",
  sent_to_partner: "Sent to partner",
  partner_approved: "Partner approved",
  partner_returned: "Partner returned",
  invoice_drafted: "Invoice drafted",
  document_uploaded: "Document uploaded",
};

export const ITEM_STATUS: Record<string, { label: string; tone: Tone }> = {
  pending: { label: "Not started", tone: "slate" },
  in_progress: { label: "In progress", tone: "indigo" },
  submitted: { label: "Awaiting review", tone: "amber" },
  returned: { label: "Returned", tone: "red" },
  approved: { label: "Approved, to file", tone: "indigo" },
  filed: { label: "Filed", tone: "green" },
  na: { label: "Not applicable", tone: "slate" },
};

export const TICKET_STATUS: Record<string, { label: string; tone: Tone }> = {
  open: { label: "Open", tone: "slate" },
  in_progress: { label: "In progress", tone: "indigo" },
  reported: { label: "Reported, to review", tone: "amber" },
  reopened: { label: "Reopened", tone: "red" },
  resolved: { label: "Resolved", tone: "green" },
};

export const PRIORITY: Record<string, { label: string; tone: Tone }> = {
  low: { label: "Low", tone: "slate" },
  normal: { label: "Normal", tone: "indigo" },
  high: { label: "High", tone: "amber" },
  urgent: { label: "Urgent", tone: "red" },
};

export const ENTITY_LABEL: Record<string, string> = {
  company: "Company",
  llp: "LLP",
  firm: "Partnership firm",
  individual: "Individual / HUF",
};
export const GST_LABEL: Record<string, string> = {
  none: "Not registered",
  monthly: "Monthly",
  qrmp: "Quarterly (QRMP)",
  composition: "Composition",
};

Object.assign(EVENT_LABEL, {
  item_started: "Work started",
  item_submitted: "Submitted for review",
  item_approved: "Approved",
  item_returned: "Returned",
  item_filed: "Filed",
  item_na: "Marked not applicable",
  item_reopened: "Reopened",
  item_reassigned: "Reassigned",
  item_redated: "Due date changed",
  ticket_raised: "Ticket raised",
  ticket_started: "Work started",
  ticket_reported: "Result reported",
  ticket_resolved: "Resolved",
  ticket_reopened: "Reopened",
  item_event: "Event recorded",
  stage_done: "Stage done",
  stage_undone: "Stage reopened",
  form_created: "Form started",
  form_submitted: "Form submitted",
  form_approved: "Form approved",
  form_returned: "Form returned",
  invoice_drafted_ticket: "Client invoice drafted",
  payout_drafted: "Worker payout drafted",
  payout_approved: "Payout approved",
  payout_paid: "Payout marked paid",
  ticket_terms: "Billing terms changed",
});

export const FREQUENCY_LABEL: Record<string, string> = {
  monthly: "Monthly",
  monthly_qrmp: "Monthly (QRMP)",
  quarterly: "Quarterly",
  half_yearly: "Half-yearly",
  annual: "Annual",
  agm: "From AGM date",
  event: "Event-based",
};