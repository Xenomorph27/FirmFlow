import "server-only";
import { db, now } from "./db";
import type { User } from "./auth";
import { actOnForm, createForm, getForm } from "./forms";
import { actOnTicket, createTicket } from "./tickets";
import { actOnPayout, ticketBilling } from "./billing";
import { TEMPLATE, type Field } from "./templates";

/*
 * Demo content beyond the base seed, so a fresh copy (the hosted demo starts fresh on every server instance)
 * shows filled-in forms, resolved tickets, invoices and payouts instead of zeros. Everything is created
 * through the app's own functions, as the demo people would have done it, so it follows the same rules.
 *
 * Runs once per database: skipped if the flag is set, or if the database already has forms or invoices
 * (a copy that has been used by hand).
 */

const FLAG = "demo-content-v5";
type G = typeof globalThis & { __firmflowDemo?: boolean };

export function ensureDemoContent() {
  const g = globalThis as G;
  if (g.__firmflowDemo) return;
  g.__firmflowDemo = true;
  const conn = db();
  conn.exec("CREATE TABLE IF NOT EXISTS app_flags (key TEXT PRIMARY KEY, set_at INTEGER NOT NULL)");
  if (conn.prepare("SELECT 1 FROM app_flags WHERE key = ?").get(FLAG)) return;
  // Mark first: a half-finished run must never add a second set of everything.
  conn.prepare("INSERT INTO app_flags (key, set_at) VALUES (?, ?)").run(FLAG, now());
  const used =
    (conn.prepare("SELECT COUNT(*) n FROM form_records").get() as { n: number }).n +
    (conn.prepare("SELECT COUNT(*) n FROM ticket_invoices").get() as { n: number }).n;
  if (used > 0) return;
  try {
    seedDemoContent();
  } catch (e) {
    console.error("FirmFlow: demo content stopped part-way:", e);
  }
}

function person(email: string): User | null {
  const r = db().prepare("SELECT id, name, email, role, title, department FROM users WHERE email = ? AND active = 1").get(email) as User | undefined;
  return r ? { ...r } : null;
}
const clientId = (prefix: string) => (db().prepare("SELECT id FROM clients WHERE name LIKE ?").get(`${prefix}%`) as { id: number } | undefined)?.id;
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const fy = () => {
  const d = new Date();
  const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  return `FY ${y}-${String(y + 1).slice(2)}`;
};
const month = (offset: number) => {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() + offset);
  return d.toLocaleDateString("en-IN", { month: "short", year: "numeric" });
};
const checklist = (template: "doc_checklist" | "filing_review", key: string, state: (item: string, i: number) => string, note?: (item: string) => string | undefined) => {
  const f = TEMPLATE[template].sections.flatMap((s) => s.fields).find((x) => x.key === key) as Extract<Field, { type: "checklist" }>;
  return Object.fromEntries(f.items.map((it, i) => [it, { s: state(it, i), ...(note?.(it) ? { n: note(it) } : {}) }]));
};

function seedDemoContent() {
  const admin = person("admin@firmflow.local");
  const partner = person("partner@firmflow.local");
  const manager = person("manager@firmflow.local");
  const arjun = person("maulik@firmflow.local");
  const priya = person("janvi@firmflow.local");
  const apex = clientId("Apex Logistics");
  const zenith = clientId("Zenith Supplies");
  const metro = clientId("Metro Corp");
  if (!admin || !partner || !manager || !arjun || !priya || !apex || !zenith || !metro) return;

  // ---------------------------------------------------------------- forms, one of each template

  // Onboarding / KYC for Apex: filled from the firm database, submitted by the manager, signed off by the partner.
  const kyc = createForm(manager, { template: "onboarding_kyc", clientId: apex });
  const kycData = getForm(manager, kyc).data;
  actOnForm(manager, kyc, "submit", {
    data: {
      ...kycData,
      legal_name: kycData.legal_name || "Apex Logistics Ltd",
      trade_name: "Apex Logistics",
      address: "4th Floor, Prestige Meridian, MG Road, Bengaluru 560001",
      contact_person: "Ravi Shah",
      contact_email: "accounts@apex.example",
      contact_phone: "+91 80 4000 1100",
      dsc_holders: "Ravi Shah, Class 3, expires 14/08/2027\nAnita Shah, Class 3, expires 02/03/2027",
      risk: "low",
      kyc_notes: "Long-standing client; KYC refreshed from MCA master data and GST portal.",
      referred_by: "Existing client",
    },
  });
  actOnForm(partner, kyc, "approve");

  // Engagement letter for Zenith: fees filled from the profile, waiting for the partner.
  const letter = createForm(manager, { template: "engagement_letter", clientId: zenith, period: fy() });
  const letterData = getForm(manager, letter).data;
  const fees = Array.isArray(letterData.fees) && (letterData.fees as { service?: string; fee?: number }[]).some((r) => r.service && r.fee)
    ? letterData.fees
    : [
        { service: "GST returns (QRMP)", frequency: "Quarterly", fee: 6000, per_year: 4 },
        { service: "TDS returns", frequency: "Quarterly", fee: 4500, per_year: 4 },
        { service: "Income tax return (business)", frequency: "Annual", fee: 18000, per_year: 1 },
      ];
  actOnForm(manager, letter, "submit", {
    data: {
      ...letterData,
      fees,
      billing_frequency: "quarterly",
      payment_terms: "Within 15 days of invoice",
      in_scope: "Recurring GST, TDS and income tax compliance listed above.",
      out_of_scope: "Notices, assessments and representation, billed separately at ₹2,500 per hour.",
      client_signatory: "Sunil Kapoor, Director",
    },
  });

  // Document checklist for Metro: some documents in, some still awaited (draft, reminders ready).
  const docs = createForm(arjun, { template: "doc_checklist", clientId: metro, period: month(-1) });
  actOnForm(arjun, docs, "save", {
    data: {
      ...getForm(arjun, docs).data,
      documents: checklist("doc_checklist", "documents", (_it, i) => (i % 3 === 2 ? "pending" : i % 5 === 4 ? "na" : "received")),
      remind_on: day(2),
    },
  });

  // Filing review on Apex's most recent filed return: prepared, checked and signed off.
  const filed = db()
    .prepare("SELECT id FROM compliance_items WHERE client_id = ? AND status = 'filed' ORDER BY due_date DESC LIMIT 1")
    .get(apex) as { id: number } | undefined;
  if (filed) {
    const review = createForm(arjun, { template: "filing_review", complianceId: filed.id });
    actOnForm(arjun, review, "submit", {
      data: {
        ...getForm(arjun, review).data,
        recon: checklist("filing_review", "recon", (_it, i) => (i === 3 ? "na" : "done")),
        prepared_on: day(-6),
        wp_location: "DMS / Apex / GST / returns",
        review_notes: "Books, GSTR-1 and 2B agree; RCM on freight checked.",
      },
    });
    actOnForm(partner, review, "approve");
  }

  // ---------------------------------------------------------------- special work: tickets, invoices, payouts

  const done = (t: { by: User; to: User; client: number; title: string; desc: string; priority: string; due: number; result: string; minutes: number }) => {
    const id = createTicket(t.by, { clientId: t.client, title: t.title, description: t.desc, assigneeId: t.to.id, priority: t.priority, dueDate: day(t.due) });
    actOnTicket(t.to, id, "start", {});
    actOnTicket(t.to, id, "report", { result: t.result, minutes: t.minutes });
    actOnTicket(t.by, id, "resolve", {});
    return id;
  };

  const tdsNotice = done({
    by: manager,
    to: arjun,
    client: metro,
    title: "TRACES short-deduction notice, Q4 FY 2025-26",
    desc: "Default notice shows short deduction under 194J on two vendor payments. Check the challans and file a correction statement if needed.",
    priority: "high",
    due: -4,
    result: "Short deduction traced to a PAN typo on one deductee. Correction statement filed; the demand drops from ₹18,400 to nil once TRACES processes it.",
    minutes: 210,
  });
  const lut = done({
    by: manager,
    to: priya,
    client: zenith,
    title: "LUT renewal for export of services",
    desc: "File the Letter of Undertaking (RFD-11) for the coming year before the first export invoice.",
    priority: "normal",
    due: -2,
    result: "RFD-11 filed and acknowledged; ARN noted on the client profile. LUT valid for the full year.",
    minutes: 75,
  });

  // The partner approves both payouts and pays the first.
  const pay1 = ticketBilling(partner, tdsNotice).payout;
  const pay2 = ticketBilling(partner, lut).payout;
  if (pay1) {
    actOnPayout(partner, pay1.id, "approve");
    actOnPayout(partner, pay1.id, "paid", { paidOn: day(-1), ref: "NEFT N2026120412" });
  }
  if (pay2) actOnPayout(partner, pay2.id, "approve");

  // A third, still waiting for the partner, so "Payouts to approve" isn't empty.
  done({
    by: manager,
    to: priya,
    client: apex,
    title: "ITC reversal working under Rule 42 / 43",
    desc: "Work out the common-credit reversal for exempt warehousing income for the year so far.",
    priority: "normal",
    due: -1,
    result: "Reversal of ₹27,640 worked out month by month; GSTR-3B Table 4(B)(1) figures and the working sheet are in the notes.",
    minutes: 120,
  });

  // ---------------------------------------------------------------- an engagement signed off and ready to bill

  const t = now();
  const ago = (days: number) => t - days * 86_400_000;
  const eng = Number(
    db()
      .prepare(
        "INSERT INTO engagements (title, client_id, partner_id, manager_id, deadline, instructions, fee, status, created_at) VALUES (?,?,?,?,?,?,?, 'approved', ?)",
      )
      .run("Tax audit FY 2025-26 (Form 3CA-3CD)", zenith, partner.id, manager.id, day(-3), "Clause-by-clause 3CD with the books; UDIN before upload.", 65000, ago(28))
      .lastInsertRowid,
  );
  const task = db().prepare("INSERT INTO tasks (engagement_id, title, assignee_id, due_date, instructions, status, updated_at) VALUES (?,?,?,?,?, 'approved', ?)");
  task.run(eng, "Verify clause 44 expenditure break-up", priya.id, day(-12), "", ago(10));
  task.run(eng, "Reconcile turnover with GSTR-9", priya.id, day(-9), "", ago(8));
  task.run(eng, "Draft 3CD and notes to the partner", arjun.id, day(-6), "", ago(5));
  const ev = db().prepare("INSERT INTO events (engagement_id, task_id, user_id, action, detail, created_at) VALUES (?, NULL, ?, ?, ?, ?)");
  ev.run(eng, partner.id, "created", `Engagement created and assigned to ${manager.name}`, ago(28));
  ev.run(eng, manager.id, "sent_to_partner", "All tasks approved; sent for partner review", ago(4));
  ev.run(eng, partner.id, "partner_approved", "Signed off; ready to bill", ago(3));

  // One more in progress, so every column of the work list has something in it.
  const recon = createTicket(manager, {
    clientId: apex,
    title: "26AS / AIS vs books reconciliation",
    description: "Match TDS credits in 26AS and AIS against the books before the advance-tax estimate.",
    assigneeId: arjun.id,
    priority: "normal",
    dueDate: day(6),
  });
  actOnTicket(arjun, recon, "start", {});
}
