/**
 * Template-specific forms, described as data and drawn by one form engine (components/forms.tsx).
 * Shared by server and browser: no database access here.
 *
 * Credentials: the onboarding form records WHO holds a DSC and WHETHER portal access is authorised,
 * never passwords. FirmFlow's database isn't encrypted, so passwords must not be typed into it.
 */

export type ChecklistStates = "collect" | "review";
export type Field =
  | { type: "text" | "textarea" | "date" | "number" | "email"; key: string; label: string; hint?: string; mono?: boolean; upper?: boolean; wide?: boolean; placeholder?: string }
  | { type: "select"; key: string; label: string; options: [string, string][]; hint?: string }
  | { type: "checklist"; key: string; label: string; items: string[]; states: ChecklistStates; hint?: string }
  | { type: "table"; key: string; label: string; columns: { key: string; label: string; type: "text" | "number" }[]; hint?: string };

export type Section = { title: string; description?: string; fields: Field[] };

export type Template = {
  key: TemplateKey;
  title: string;
  short: string;
  description: string;
  /** What a record is attached to besides the client. */
  attach: "client" | "compliance";
  hasPeriod: boolean;
  /** Who may approve (sign off) a submitted form. */
  approvers: ("admin" | "partner" | "manager")[];
  approveLabel: string;
  sections: Section[];
};

export type TemplateKey = "onboarding_kyc" | "engagement_letter" | "doc_checklist" | "filing_review";

/** Checklist item states. "collect" = documents from the client; "review" = checks done by the firm. */
export const CHECK_STATES: Record<ChecklistStates, { value: string; label: string; tone: "slate" | "green" | "amber" | "red" }[]> = {
  collect: [
    { value: "pending", label: "Pending", tone: "amber" },
    { value: "received", label: "Received", tone: "green" },
    { value: "na", label: "Not needed", tone: "slate" },
  ],
  review: [
    { value: "pending", label: "Open", tone: "amber" },
    { value: "done", label: "Done", tone: "green" },
    { value: "issue", label: "Issue", tone: "red" },
    { value: "na", label: "N/A", tone: "slate" },
  ],
};

export const SERVICES = [
  "GST returns (GSTR-1, GSTR-3B)",
  "GST annual return (GSTR-9 / 9C)",
  "Income tax return",
  "Tax audit",
  "TDS / TCS returns",
  "Advance tax computation",
  "ROC / MCA annual filings",
  "Statutory audit",
  "Accounting and MIS",
  "Payroll compliance (PF / ESI)",
  "FEMA / RBI filings",
];

export const TEMPLATES: Template[] = [
  {
    key: "onboarding_kyc",
    title: "Client onboarding and KYC",
    short: "Onboarding / KYC",
    description: "Entity profile, PAN / GSTIN / CIN / LLPIN, DSC holders and portal authorisations, conflict and KYC checks, and the intake form.",
    attach: "client",
    hasPeriod: false,
    approvers: ["admin", "partner"],
    approveLabel: "Partner: accept the client",
    sections: [
      {
        title: "Entity profile",
        fields: [
          { type: "text", key: "legal_name", label: "Legal name", wide: true },
          { type: "text", key: "trade_name", label: "Trade name" },
          {
            type: "select",
            key: "entity_type",
            label: "Constitution",
            options: [["company", "Private / public company"], ["llp", "LLP"], ["firm", "Partnership firm"], ["individual", "Individual / HUF"], ["trust", "Trust / society"]],
          },
          { type: "date", key: "incorporated_on", label: "Date of incorporation / birth" },
          { type: "text", key: "business", label: "Nature of business" },
          { type: "textarea", key: "address", label: "Registered address", wide: true },
          { type: "text", key: "contact_person", label: "Contact person" },
          { type: "email", key: "contact_email", label: "Contact email" },
          { type: "text", key: "contact_phone", label: "Contact phone" },
        ],
      },
      {
        title: "Registrations",
        fields: [
          { type: "text", key: "pan", label: "PAN", mono: true, upper: true, placeholder: "AAAAA9999A" },
          { type: "text", key: "gstin", label: "GSTIN (main)", mono: true, upper: true },
          { type: "text", key: "other_gstins", label: "Other GSTINs (other states)", mono: true, upper: true },
          { type: "text", key: "cin", label: "CIN / LLPIN", mono: true, upper: true },
          { type: "text", key: "tan", label: "TAN", mono: true, upper: true },
          { type: "text", key: "udyam", label: "Udyam registration", mono: true, upper: true },
          { type: "text", key: "iec", label: "IEC (importer / exporter)", mono: true, upper: true },
        ],
      },
      {
        title: "DSC and portal authorisations",
        description: "Record who holds each DSC and whether portal access is authorised. Do not type passwords here.",
        fields: [
          { type: "textarea", key: "dsc_holders", label: "DSC holders (name, class, expiry)", wide: true, placeholder: "e.g. R. Shah, Class 3, expires 14/08/2027" },
          {
            type: "select",
            key: "dsc_custody",
            label: "DSC tokens kept",
            options: [["client", "With the client"], ["firm", "With the firm (safe custody register)"], ["mixed", "Some with each"]],
          },
          {
            type: "checklist",
            key: "portals",
            label: "Portal access",
            states: "review",
            items: [
              "Income tax e-filing: firm added as authorised representative",
              "GST portal: access arranged with the client",
              "MCA V3: business user login linked",
              "TRACES: deductor login available",
              "EPFO / ESIC: employer login available",
            ],
          },
        ],
      },
      {
        title: "Conflict and KYC check",
        fields: [
          {
            type: "checklist",
            key: "kyc_checks",
            label: "Checks",
            states: "review",
            items: [
              "Conflict check against existing clients",
              "No-objection from the previous auditor / CA (if changing)",
              "Identity and address proof of signatories",
              "Beneficial owners (over 10%) identified",
              "Sanctions / PEP screening done",
            ],
          },
          { type: "select", key: "risk", label: "Risk rating", options: [["low", "Low"], ["medium", "Medium"], ["high", "High"]] },
          { type: "textarea", key: "kyc_notes", label: "KYC notes", wide: true },
        ],
      },
      {
        title: "Intake",
        fields: [
          { type: "checklist", key: "services", label: "Services requested", states: "review", items: SERVICES, hint: "Mark each requested service Done; others N/A." },
          { type: "text", key: "referred_by", label: "Referred by" },
          { type: "date", key: "start_from", label: "Work starts from" },
          { type: "textarea", key: "intake_notes", label: "Notes from the first meeting", wide: true },
        ],
      },
    ],
  },
  {
    key: "engagement_letter",
    title: "Engagement letter and scope / fee sheet",
    short: "Engagement letter",
    description: "Services and fees, billing frequency and retainer, what is in and out of scope, and partner and client sign-off.",
    attach: "client",
    hasPeriod: true,
    approvers: ["admin", "partner"],
    approveLabel: "Partner: sign the letter",
    sections: [
      {
        title: "Services and fees",
        fields: [
          {
            type: "table",
            key: "fees",
            label: "Fee schedule",
            hint: "Fee per period in ₹, before GST.",
            columns: [
              { key: "service", label: "Service", type: "text" },
              { key: "frequency", label: "Frequency", type: "text" },
              { key: "fee", label: "Fee (₹)", type: "number" },
              { key: "per_year", label: "Times a year", type: "number" },
            ],
          },
        ],
      },
      {
        title: "Billing",
        fields: [
          {
            type: "select",
            key: "billing_frequency",
            label: "Invoice",
            options: [["monthly", "Monthly"], ["quarterly", "Quarterly"], ["per_filing", "Per filing"], ["annual", "Annually in advance"]],
          },
          { type: "number", key: "retainer", label: "Monthly retainer (₹, if any)" },
          { type: "text", key: "payment_terms", label: "Payment terms", placeholder: "Within 15 days of invoice" },
          {
            type: "select",
            key: "expenses",
            label: "Out-of-pocket expenses",
            options: [["actuals", "Billed at actuals"], ["included", "Included in the fee"]],
          },
        ],
      },
      {
        title: "Scope",
        fields: [
          { type: "textarea", key: "in_scope", label: "In scope", wide: true },
          { type: "textarea", key: "out_of_scope", label: "Out of scope (billed separately)", wide: true },
          { type: "textarea", key: "client_duties", label: "Client responsibilities", wide: true },
        ],
      },
      {
        title: "Client acceptance",
        description: "The partner signs off in FirmFlow; record when the client accepted the letter.",
        fields: [
          { type: "text", key: "client_signatory", label: "Client signatory" },
          { type: "date", key: "client_accepted_on", label: "Client accepted on" },
        ],
      },
    ],
  },
  {
    key: "doc_checklist",
    title: "Document collection / missing-items checklist",
    short: "Document checklist",
    description: "Period-wise documents needed from the client, with a status for each and a reminder drafted from what's still missing.",
    attach: "client",
    hasPeriod: true,
    approvers: ["admin", "partner", "manager"],
    approveLabel: "Manager: mark collection complete",
    sections: [
      {
        title: "Documents for the period",
        fields: [
          {
            type: "checklist",
            key: "documents",
            label: "Documents",
            states: "collect",
            items: [
              "Bank statements (all accounts)",
              "Sales register / sales invoices",
              "Purchase register / purchase invoices",
              "Expense vouchers and bills",
              "Payroll register and salary slips",
              "TDS challans paid",
              "GST challans and cash ledger",
              "Ledgers: debtors and creditors",
              "Previous returns filed",
              "Fixed asset additions and sale bills",
              "Loan and interest certificates",
            ],
          },
          { type: "date", key: "remind_on", label: "Remind the client on" },
          { type: "text", key: "client_contact", label: "Send reminders to" },
        ],
      },
    ],
  },
  {
    key: "filing_review",
    title: "Filing and audit review checklist",
    short: "Filing review",
    description: "Pre-filing reconciliation checks, working-paper sign-offs, UDIN and filing reference, and partner review approval. Opened from a filing.",
    attach: "compliance",
    hasPeriod: false,
    approvers: ["admin", "partner"],
    approveLabel: "Partner: approve for filing",
    sections: [
      {
        title: "Pre-filing reconciliation",
        fields: [
          {
            type: "checklist",
            key: "recon",
            label: "Checks",
            states: "review",
            items: [
              "Return figures agree with the books / trial balance",
              "Input tax credit matched with GSTR-2B (GST)",
              "26AS / AIS / TIS reviewed (income tax, TDS)",
              "Tax, interest and late fee computed and verified",
              "Challans matched to the return",
              "Previous-period adjustments and amendments considered",
              "Variances over the threshold explained",
            ],
          },
        ],
      },
      {
        title: "Working papers",
        fields: [
          { type: "text", key: "prepared_by", label: "Prepared by" },
          { type: "date", key: "prepared_on", label: "Prepared on" },
          { type: "text", key: "wp_location", label: "Working papers saved at", placeholder: "e.g. DMS / Apex / FY26 / GST / Nov" },
          { type: "textarea", key: "review_notes", label: "Reviewer notes", wide: true },
        ],
      },
      {
        title: "Filing references",
        fields: [
          { type: "text", key: "udin", label: "UDIN (if a certificate or report)", mono: true, upper: true },
          { type: "text", key: "filing_ref", label: "ARN / acknowledgement / SRN", mono: true, upper: true },
          { type: "date", key: "filed_on", label: "Filed on" },
        ],
      },
    ],
  },
];

export const TEMPLATE = Object.fromEntries(TEMPLATES.map((t) => [t.key, t])) as Record<TemplateKey, Template>;

export const FORM_STATUS: Record<string, { label: string; tone: "slate" | "indigo" | "amber" | "green" | "red" }> = {
  draft: { label: "Draft", tone: "slate" },
  submitted: { label: "Awaiting sign-off", tone: "amber" },
  returned: { label: "Returned", tone: "red" },
  approved: { label: "Signed off", tone: "green" },
};

export type ChecklistValue = Record<string, { s: string; n?: string }>;
export type FormData = Record<string, unknown>;

/** Items of a checklist field that are still pending. */
export function pendingItems(field: Extract<Field, { type: "checklist" }>, value: unknown): string[] {
  const v = (value ?? {}) as ChecklistValue;
  return field.items.filter((it) => (v[it]?.s ?? "pending") === "pending");
}

/** Total yearly fee from an engagement letter's fee table. */
export function annualFee(data: FormData): number {
  const rows = (data.fees ?? []) as Record<string, unknown>[];
  return rows.reduce((sum, r) => sum + (Number(r.fee) || 0) * (Number(r.per_year) || 0), 0);
}

/** Polite reminder listing the documents still missing (a draft to copy; FirmFlow never sends it). */
export function reminderText(data: FormData, clientName: string, period: string, signer = "Your CA team"): string {
  const t = TEMPLATE.doc_checklist.sections[0].fields[0] as Extract<Field, { type: "checklist" }>;
  const missing = pendingItems(t, data.documents);
  if (!missing.length) return "";
  return [
    `Dear ${String(data.client_contact || clientName)},`,
    "",
    `To complete your compliance work for ${period || "this period"}, we still need:`,
    ...missing.map((m) => `  • ${m}`),
    "",
    `Please share these at the earliest so we can file on time.`,
    "",
    `Regards,`,
    signer,
  ].join("\n");
}
