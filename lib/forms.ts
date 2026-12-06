import "server-only";
import { db, now, plain, plainOne, tx } from "./db";
import type { User } from "./auth";
import { badRequest, forbidden, notFound } from "./http";
import { getItem, listClients } from "./compliance/service";
import { findEntity } from "./firmdb";
import { CHECK_STATES, SERVICES, TEMPLATE, pendingItems, type Field, type FormData, type TemplateKey } from "./templates";

/**
 * Filled-in templates (form_records): draft → submitted → approved, or → returned (reason) → submitted again.
 *
 * Who can do what:
 *   see / edit a draft: anyone who can see the client (staff: clients they have work for)
 *   approve or return: the roles the template names (partner / admin; managers too for document checklists)
 *   reopen an approved form: partner or admin
 */

export type FormStatus = "draft" | "submitted" | "approved" | "returned";
export type FormRecord = {
  id: number;
  template: TemplateKey;
  client_id: number;
  client_name: string;
  compliance_id: number | null;
  item_title: string | null;
  item_period: string | null;
  title: string;
  period: string;
  data: FormData;
  status: FormStatus;
  return_reason: string;
  created_by: number;
  created_by_name: string;
  submitted_by_name: string | null;
  approved_by_name: string | null;
  approved_at: number | null;
  created_at: number;
  updated_at: number;
};

const SELECT = `
  SELECT f.*, c.name AS client_name, ci.title AS item_title, ci.period AS item_period,
         cu.name AS created_by_name, su.name AS submitted_by_name, au.name AS approved_by_name
  FROM form_records f
  JOIN clients c ON c.id = f.client_id
  LEFT JOIN compliance_items ci ON ci.id = f.compliance_id
  JOIN users cu ON cu.id = f.created_by
  LEFT JOIN users su ON su.id = f.submitted_by
  LEFT JOIN users au ON au.id = f.approved_by`;

type Row = Omit<FormRecord, "data"> & { data: string };
const parse = (r: Row): FormRecord => ({ ...r, data: JSON.parse(r.data || "{}") as FormData });

const visibleClients = (user: User) => new Set(listClients(user).map((c) => c.id));

export const canApprove = (user: User, template: TemplateKey) => (TEMPLATE[template].approvers as string[]).includes(user.role);

export function listForms(user: User, opts: { template?: string; clientId?: number; status?: string; complianceId?: number } = {}): FormRecord[] {
  const where: string[] = [];
  const args: (string | number)[] = [];
  if (opts.template) where.push("f.template = ?"), args.push(opts.template);
  if (opts.clientId) where.push("f.client_id = ?"), args.push(opts.clientId);
  if (opts.status) where.push("f.status = ?"), args.push(opts.status);
  if (opts.complianceId) where.push("f.compliance_id = ?"), args.push(opts.complianceId);
  const rows = plain<Row>(
    db()
      .prepare(`${SELECT} ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY f.updated_at DESC LIMIT 300`)
      .all(...args),
  );
  const ok = visibleClients(user);
  return rows.filter((r) => ok.has(r.client_id)).map(parse);
}

export function getForm(user: User, id: number): FormRecord {
  const row = plainOne<Row>(db().prepare(`${SELECT} WHERE f.id = ?`).get(id));
  if (!row || !visibleClients(user).has(row.client_id)) throw notFound("Form not found.");
  return parse(row);
}

// ------------------------------------------------------------------ create

type ClientFacts = { name: string; gstin: string; pan: string; cin: string; contact: string; entity_type?: string; gst_scheme?: string; itr_type?: string; tds?: number; advance_tax?: number; accounting?: number; payroll?: number; gst_annual?: number; statutory_audit?: number; fema?: number };

/** Starting values so nobody retypes what FirmFlow already knows about the client. */
function prefill(template: TemplateKey, c: ClientFacts, item?: { assignee_name: string | null }): FormData {
  switch (template) {
    case "onboarding_kyc": {
      const services: Record<string, { s: string }> = {};
      const want = (svc: string, yes: unknown) => (services[svc] = { s: yes ? "done" : "na" });
      want(SERVICES[0], c.gst_scheme && c.gst_scheme !== "none");
      want(SERVICES[1], c.gst_annual);
      want(SERVICES[2], c.itr_type && c.itr_type !== "none");
      want(SERVICES[3], c.itr_type === "audit" || c.itr_type === "tp");
      want(SERVICES[4], c.tds);
      want(SERVICES[5], c.advance_tax);
      want(SERVICES[6], c.entity_type === "company" || c.entity_type === "llp");
      want(SERVICES[7], c.statutory_audit);
      want(SERVICES[8], c.accounting);
      want(SERVICES[9], c.payroll);
      want(SERVICES[10], c.fema);
      // Registrations from the firm's database where FirmFlow doesn't have them yet.
      const e = findEntity(c.gstin || c.pan || c.name);
      const match = e && ((c.gstin && e.gstin === c.gstin) || (c.pan && e.pan === c.pan) || e.name === c.name);
      return {
        legal_name: c.name,
        entity_type: c.entity_type === "individual" ? "individual" : (c.entity_type ?? "company"),
        pan: c.pan || (match ? e.pan : ""),
        gstin: c.gstin || (match ? e.gstin : ""),
        cin: c.cin || (match ? e.cin : ""),
        tan: match ? e.tan : "",
        incorporated_on: match ? e.incorporated_on : "",
        business: match ? e.business : "",
        contact_person: c.contact,
        risk: "low",
        dsc_custody: "client",
        ...(c.entity_type ? { services } : {}),
      };
    }
    case "engagement_letter": {
      const fees: Record<string, string | number>[] = [];
      const row = (service: string, frequency: string, fee: number, per_year: number) => fees.push({ service, frequency, fee, per_year });
      if (c.gst_scheme === "monthly") row("GST returns (GSTR-1, GSTR-3B)", "Monthly", 4000, 12);
      if (c.gst_scheme === "qrmp") row("GST returns (QRMP)", "Quarterly", 6000, 4);
      if (c.gst_scheme === "composition") row("GST composition (CMP-08, GSTR-4)", "Quarterly", 2500, 4);
      if (c.gst_annual) row("GST annual return (GSTR-9 / 9C)", "Annual", 15000, 1);
      if (c.tds) row("TDS / TCS returns", "Quarterly", 3500, 4);
      if (c.itr_type === "audit" || c.itr_type === "tp") row("Tax audit and ITR", "Annual", 45000, 1);
      else if (c.itr_type && c.itr_type !== "none") row("Income tax return", "Annual", 10000, 1);
      if (c.entity_type === "company" || c.entity_type === "llp") row("ROC / MCA annual filings", "Annual", 18000, 1);
      if (c.accounting) row("Accounting and MIS", "Monthly", 8000, 12);
      if (!fees.length) row("", "", 0, 1);
      return {
        fees,
        billing_frequency: "monthly",
        payment_terms: "Within 15 days of invoice",
        expenses: "actuals",
        in_scope: "Preparation and filing of the returns listed in the fee schedule, on the due dates notified from time to time.",
        out_of_scope: "Assessments, notices and appeals; registrations and amendments; certificates; representation before authorities.",
        client_duties: "Share complete records by the 3rd of each month; approve returns before filing; keep DSCs valid.",
      };
    }
    case "doc_checklist":
      return { client_contact: c.contact };
    case "filing_review":
      return { prepared_by: item?.assignee_name ?? "" };
  }
}

export function createForm(user: User, input: { template: string; clientId?: number; complianceId?: number; period?: string }): number {
  const t = TEMPLATE[input.template as TemplateKey];
  if (!t) throw badRequest("Unknown template.");
  let clientId = input.clientId ?? 0;
  let complianceId: number | null = null;
  let item: ReturnType<typeof getItem> | undefined;
  if (t.attach === "compliance") {
    if (!input.complianceId) throw badRequest("Open the review checklist from a filing.");
    item = getItem(user, input.complianceId);
    const existing = db().prepare("SELECT id FROM form_records WHERE template = ? AND compliance_id = ?").get(t.key, item.id) as { id: number } | undefined;
    if (existing) return existing.id;
    clientId = item.client_id;
    complianceId = item.id;
  }
  if (!clientId || !visibleClients(user).has(clientId)) throw notFound("Client not found.");
  const period = t.hasPeriod ? (input.period ?? "").trim().slice(0, 40) : (item?.period ?? "");
  if (t.hasPeriod && !period) throw badRequest("Say which period this covers (e.g. FY 2026-27, Nov 2026).");

  const facts = db()
    .prepare(
      `SELECT c.name, c.gstin, c.pan, c.cin, c.contact, p.* FROM clients c LEFT JOIN client_profiles p ON p.client_id = c.id WHERE c.id = ?`,
    )
    .get(clientId) as ClientFacts;
  const data = prefill(t.key, { ...facts }, item);
  const title = item ? `${t.short}: ${item.title} · ${item.period}` : `${t.short} · ${facts.name}${period ? ` · ${period}` : ""}`;
  return tx(() => {
    const id = Number(
      db()
        .prepare(
          `INSERT INTO form_records (template, client_id, compliance_id, title, period, data, status, created_by, created_at, updated_at)
           VALUES (?,?,?,?,?,?,'draft',?,?,?)`,
        )
        .run(t.key, clientId, complianceId, title, period, JSON.stringify(data), user.id, now(), now()).lastInsertRowid,
    );
    log(user, complianceId, "form_created", title);
    return id;
  });
}

// ------------------------------------------------------------------ save and workflow

const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/;

/** Keeps only fields the template defines, with values of the right shape. */
function clean(template: TemplateKey, raw: unknown): FormData {
  const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: FormData = {};
  const text = (v: unknown, max: number) => (typeof v === "string" || typeof v === "number" ? String(v).slice(0, max) : "");
  for (const section of TEMPLATE[template].sections)
    for (const f of section.fields) {
      const v = src[f.key];
      if (v === undefined || v === null) continue;
      out[f.key] = cleanField(f, v, text);
    }
  return out;
}

function cleanField(f: Field, v: unknown, text: (v: unknown, max: number) => string): unknown {
  switch (f.type) {
    case "checklist": {
      const allowed = new Set(CHECK_STATES[f.states].map((s) => s.value));
      const src = (v && typeof v === "object" ? v : {}) as Record<string, { s?: unknown; n?: unknown }>;
      const out: Record<string, { s: string; n?: string }> = {};
      for (const it of f.items) {
        const e = src[it];
        if (!e) continue;
        const s = typeof e.s === "string" && allowed.has(e.s) ? e.s : "pending";
        const n = text(e.n, 300);
        out[it] = n ? { s, n } : { s };
      }
      return out;
    }
    case "table": {
      const rows = Array.isArray(v) ? v.slice(0, 30) : [];
      return rows.map((r) => {
        const src = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
        return Object.fromEntries(
          f.columns.map((c) => [c.key, c.type === "number" ? Math.max(0, Math.min(1e9, Math.round(Number(src[c.key]) || 0))) : text(src[c.key], 200)]),
        );
      });
    }
    case "select":
      return f.options.some(([val]) => val === v) ? v : "";
    case "number": {
      const n = Number(v);
      return v === "" || !Number.isFinite(n) ? "" : Math.max(0, Math.min(1e9, n));
    }
    case "date":
      return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "";
    default: {
      const s = text(v, f.type === "textarea" ? 4000 : 300);
      return "upper" in f && f.upper ? s.toUpperCase().trim() : s;
    }
  }
}

/** Format checks run on submit, so a draft can be saved half-done. */
function checkForSubmit(template: TemplateKey, d: FormData) {
  const s = (k: string) => (typeof d[k] === "string" ? (d[k] as string) : "");
  if (template === "onboarding_kyc") {
    if (!s("legal_name")) throw badRequest("Enter the client's legal name.");
    if (!PAN.test(s("pan"))) throw badRequest("PAN should look like AAAAA9999A.");
    if (s("gstin") && !GSTIN.test(s("gstin"))) throw badRequest("The GSTIN doesn't look right (15 characters, e.g. 27AAAAA9999A1Z5).");
    if (s("gstin") && s("gstin").slice(2, 12) !== s("pan")) throw badRequest("The GSTIN should contain the PAN (characters 3 to 12).");
  }
  if (template === "engagement_letter") {
    const rows = (d.fees ?? []) as { service?: string; fee?: number }[];
    if (!rows.some((r) => r.service && r.fee)) throw badRequest("Add at least one service with a fee.");
  }
  if (template === "doc_checklist") {
    const t = TEMPLATE.doc_checklist.sections[0].fields[0] as Extract<Field, { type: "checklist" }>;
    const missing = pendingItems(t, d.documents).length;
    if (missing) throw badRequest(`${missing} document${missing === 1 ? " is" : "s are"} still pending. Mark each Received or Not needed before closing the checklist.`);
  }
  if (template === "filing_review") {
    const recon = (d.recon ?? {}) as Record<string, { s: string }>;
    const t = TEMPLATE.filing_review.sections[0].fields[0] as Extract<Field, { type: "checklist" }>;
    const open = t.items.filter((it) => (recon[it]?.s ?? "pending") === "pending");
    if (open.length) throw badRequest(`Finish every reconciliation check (mark N/A if it doesn't apply). Still open: ${open.length}.`);
    const recon2 = recon as Record<string, { s: string; n?: string }>;
    if (t.items.some((it) => recon2[it]?.s === "issue" && !recon2[it]?.n)) throw badRequest("Add a note to every check marked Issue.");
  }
}

export type FormAction = "save" | "submit" | "approve" | "return" | "reopen";

export function actOnForm(user: User, id: number, action: FormAction, body: { data?: unknown; reason?: unknown } = {}) {
  const f = getForm(user, id);
  const t = TEMPLATE[f.template];
  const set = (fields: Record<string, string | number | null>, event?: string, detail = f.title) =>
    tx(() => {
      const keys = Object.keys(fields);
      db()
        .prepare(`UPDATE form_records SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`)
        .run(...keys.map((k) => fields[k]), now(), id);
      if (event) log(user, f.compliance_id, event, detail);
    });

  switch (action) {
    case "save":
    case "submit": {
      if (!["draft", "returned"].includes(f.status)) throw badRequest("This form is locked. Ask a partner to reopen it.");
      const data = body.data === undefined ? f.data : clean(f.template, body.data);
      if (action === "save") return set({ data: JSON.stringify(data) });
      // Keep what was typed even if the submit is refused.
      if (body.data !== undefined) set({ data: JSON.stringify(data) });
      checkForSubmit(f.template, data);
      return set({ data: JSON.stringify(data), status: "submitted", submitted_by: user.id, return_reason: "" }, "form_submitted");
    }
    case "approve":
      if (f.status !== "submitted") throw badRequest("Only a submitted form can be signed off.");
      if (!canApprove(user, f.template)) throw forbidden(`${t.approveLabel.split(":")[0]} signs this form off.`);
      return set({ status: "approved", approved_by: user.id, approved_at: now() }, "form_approved");
    case "return": {
      if (f.status !== "submitted") throw badRequest("Only a submitted form can be returned.");
      if (!canApprove(user, f.template)) throw forbidden("You can't return this form.");
      const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";
      if (!reason) throw badRequest("Say what needs fixing.");
      return set({ status: "returned", return_reason: reason }, "form_returned", `${f.title}: ${reason}`);
    }
    case "reopen":
      if (f.status !== "approved") throw badRequest("Only a signed-off form can be reopened.");
      if (user.role !== "admin" && user.role !== "partner") throw forbidden("Only a partner can reopen a signed-off form.");
      return set({ status: "draft", approved_by: null, approved_at: null }, "form_returned", `${f.title}: reopened`);
    default:
      throw badRequest("Unknown action.");
  }
}

export function deleteForm(user: User, id: number) {
  const f = getForm(user, id);
  if (f.status === "approved") throw badRequest("A signed-off form can't be deleted.");
  if (f.created_by !== user.id && user.role !== "admin" && user.role !== "partner") throw forbidden("Only whoever started the form, or a partner, can delete it.");
  db().prepare("DELETE FROM form_records WHERE id = ?").run(id);
}

function log(user: User, complianceId: number | null, action: string, detail: string) {
  db()
    .prepare("INSERT INTO events (engagement_id, compliance_id, user_id, action, detail, created_at) VALUES (NULL,?,?,?,?,?)")
    .run(complianceId, user.id, action, detail, now());
}

/** Counts for the Templates page: forms by template and status the user can see. */
export function formCounts(user: User): Record<string, { total: number; waiting: number }> {
  const out: Record<string, { total: number; waiting: number }> = {};
  for (const f of listForms(user)) {
    const c = (out[f.template] ??= { total: 0, waiting: 0 });
    c.total++;
    if (f.status === "submitted") c.waiting++;
  }
  return out;
}
