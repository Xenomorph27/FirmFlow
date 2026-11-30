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
