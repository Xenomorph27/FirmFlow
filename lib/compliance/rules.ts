/**
 * Standard automation rules: which recurring filings a client has, and when they fall due.
 *
 * Due dates are DATA, not code: every rule below is copied into the `compliance_rules` table on
 * first start, and partners / admins edit them on the Rules page (and notify extensions there).
 * These defaults follow the usual statutory calendar as of November 2026; check them before relying
 * on them, since CBDT, CBIC and MCA change dates and forms.
 *
 * Financial year "fy" = the year in which it starts (2026 = FY 2026-27, April to March).
 * This file is pure (no database) so the date logic is easy to read and test.
 */

export type Profile = {
  entity_type: "company" | "llp" | "firm" | "individual";
  gst_scheme: "none" | "monthly" | "qrmp" | "composition";
  gst_annual: number;
  gst_9c: number;
  gst_lut: number;
  gst_iff: number;
  tds: number;
  advance_tax: number;
  sft: number;
  itr_type: "none" | "non_business" | "business" | "audit" | "tp";
  roc_deposits: number;
  roc_msme: number;
  payroll: number;
  accounting: number;
  statutory_audit: number;
  fema: number;
  agm_date: string;
};

export type Area = "GST" | "Income tax & TDS" | "ROC / MCA" | "Payroll" | "Accounting & audit" | "FEMA / RBI";
export const AREAS: Area[] = ["GST", "Income tax & TDS", "ROC / MCA", "Payroll", "Accounting & audit", "FEMA / RBI"];

/**
 * How a rule repeats:
 *   monthly       each month of the FY; due `due_day` of the month `due_months` after it
 *   monthly_qrmp  the first two months of each quarter only (PMT-06, IFF)
 *   quarterly     each quarter (Apr-Jun, …); due counted from the quarter's last month
 *   half_yearly   Apr-Sep and Oct-Mar; due counted from the half's last month
 *   annual        once per FY; due counted from March, the FY's last month
 *   agm           once per FY; due `agm_days` after the client's AGM date (negative = before)
 *   event         not generated: added when the user records the event; due `event_days` after it
 * `last_day` / `last_months`, when set, replace the due day / months for the FY's last period
 * (e.g. TDS deposit for March is due 30 April, not 7 April).
 */
export type Frequency = "monthly" | "monthly_qrmp" | "quarterly" | "half_yearly" | "annual" | "agm" | "event";
export const FREQUENCIES: Frequency[] = ["monthly", "monthly_qrmp", "quarterly", "half_yearly", "annual", "agm", "event"];

export type Rule = {
  key: string;
  code: string;
  title: string;
  area: Area;
  frequency: Frequency;
  applies: string;
  due_day: number;
  due_months: number;
  last_day: number | null;
  last_months: number | null;
  agm_days: number;
  event_days: number;
  event_label: string;
  labels: string;
  label_shift: number;
  enabled: number;
  notes: string;
  sort: number;
};

export type RuleItem = { rule_key: string; code: string; title: string; area: Area; period: string; due: string };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** ISO date for year/month(1-12)/day, clamping the day to the month's length. */
export function ymd(y: number, m: number, d: number): string {
  const yy = y + Math.floor((m - 1) / 12);
  const mm = ((((m - 1) % 12) + 12) % 12) + 1;
  const last = new Date(yy, mm, 0).getDate();
  return `${yy}-${String(mm).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}
export const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export const fyLabel = (fy: number) => `FY ${fy}-${String((fy + 1) % 100).padStart(2, "0")}`;
/** The financial year a date falls in. */
export const fyOf = (iso: string) => {
  const [y, m] = iso.split("-").map(Number);
  return m >= 4 ? y : y - 1;
};
const monthLabel = (y: number, m: number) => `${MONTHS[m - 1]} ${y}`;

// ------------------------------------------------------------------ applicability

/** Profile fields a rule's `applies` condition may test. */
export const CONDITION_FIELDS = [
  "entity_type", "gst_scheme", "itr_type", "gst_annual", "gst_9c", "gst_lut", "gst_iff", "tds", "advance_tax", "sft",
  "roc_deposits", "roc_msme", "payroll", "accounting", "statutory_audit", "fema",
] as const;

/**
 * `applies` is a list of conditions joined by "&", all of which must hold:
 *   tds                        the flag is ticked
 *   gst_scheme=monthly|qrmp    the field is one of these values
 *   entity_type!=company       the field is not this value
 * An empty condition applies to every client.
 */
export function parseApplies(applies: string): { field: string; op: "flag" | "=" | "!="; values: string[] }[] {
  return applies
    .split("&")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((part) => {
      const m = /^([a-z_0-9]+)\s*(!=|=)\s*([a-z_0-9|]+)$/.exec(part);
      const field = m ? m[1] : part;
      if (!(CONDITION_FIELDS as readonly string[]).includes(field)) throw new Error(`Unknown field "${field}" in condition.`);
      if (!m) {
        if (!/^[a-z_0-9]+$/.test(part)) throw new Error(`Can't read the condition "${part}".`);
        return { field, op: "flag" as const, values: [] };
      }
      return { field, op: m[2] as "=" | "!=", values: m[3].split("|").filter(Boolean) };
    });
}

export function applies(rule: Pick<Rule, "applies">, p: Profile): boolean {
  return parseApplies(rule.applies).every(({ field, op, values }) => {
    const v = (p as Record<string, unknown>)[field];
    if (op === "flag") return Boolean(Number(v));
    return op === "=" ? values.includes(String(v)) : !values.includes(String(v));
  });
}

// ------------------------------------------------------------------ generation

/** The client's AGM date for FY fy (held in the following year); default 30 September. */
function agmDate(p: Profile, fy: number) {
  const [am, ad] = (/^\d{2}-\d{2}$/.test(p.agm_date) ? p.agm_date : "09-30").split("-").map(Number);
  return ymd(fy + 1, am, ad);
}

/** Every item the rules produce for one client in one financial year (event rules excluded). */
export function generate(rules: Rule[], p: Profile, fy: number): RuleItem[] {
  const out: RuleItem[] = [];
  const FY = fyLabel(fy);
  for (const r of rules) {
    if (!r.enabled || r.frequency === "event" || !applies(r, p)) continue;
    const labels = r.labels.split(",").map((s) => s.trim()).filter(Boolean);
    const push = (period: string, due: string) =>
      out.push({ rule_key: r.key, code: r.code, title: r.title, area: r.area, period, due });
    const dueFrom = (y: number, m: number, last: boolean) =>
      ymd(y, m + (last && r.last_months !== null ? r.last_months : r.due_months), last && r.last_day !== null ? r.last_day : r.due_day);

    switch (r.frequency) {
      case "monthly":
      case "monthly_qrmp":
        for (let i = 0; i < 12; i++) {
          const y = fy + Math.floor((3 + i) / 12);
          const m = ((3 + i) % 12) + 1;
          if (r.frequency === "monthly_qrmp" && m % 3 === 0) continue; // quarter-end months are covered by the quarterly return
          push(monthLabel(y, m), dueFrom(y, m, i === 11));
        }
        break;
      case "quarterly":
        for (let q = 0; q < 4; q++) {
          const y = q === 3 ? fy + 1 : fy;
          const m = [6, 9, 12, 3][q];
          push(`${labels[q] ?? `Q${q + 1}`} ${FY}`, dueFrom(y, m, q === 3));
        }
        break;
      case "half_yearly":
        push(`${labels[0] ?? "H1"} ${FY}`, dueFrom(fy, 9, false));
        push(`${labels[1] ?? "H2"} ${FY}`, dueFrom(fy + 1, 3, true));
        break;
      case "annual":
        push(fyLabel(fy + r.label_shift), ymd(fy + 1, 3 + r.due_months, r.due_day));
        break;
      case "agm":
        push(FY, addDays(agmDate(p, fy), r.agm_days));
        break;
    }
  }
  return out;
}

/** One-line description of when a rule falls due, for the Rules page. */
export function describeDue(r: Rule): string {
  const nth = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
  /** "of the same month" / "of the following month" / "of the 2nd month after the quarter". */
  const when = (months: number, what: "month" | "quarter" | "half-year") => {
    if (months === 0) return what === "month" ? "of the same month" : `of the ${what}'s last month`;
    if (months === 1) return what === "month" ? "of the following month" : `of the month after the ${what}`;
    return `of the ${nth(months)} month after the ${what}`;
  };
  const span = (what: "month" | "quarter" | "half-year") => {
    const main = `${nth(r.due_day)} ${when(r.due_months, what)}`;
    if (r.last_day === null && r.last_months === null) return main;
    return `${main}; last ${what} of the year: ${nth(r.last_day ?? r.due_day)} ${when(r.last_months ?? r.due_months, what)}`;
  };
  switch (r.frequency) {
    case "monthly":
      return span("month");
    case "monthly_qrmp":
      return `${span("month")} (first two months of each quarter)`;
    case "quarterly":
      return span("quarter");
    case "half_yearly":
      return span("half-year");
    case "annual":
      return `${r.due_day} ${MONTHS[(3 + r.due_months - 1) % 12]} after the financial year`;
    case "agm":
      return r.agm_days === 0 ? "On the AGM date" : `${Math.abs(r.agm_days)} days ${r.agm_days < 0 ? "before" : "after"} the AGM`;
    case "event":
      return `${r.event_days} days after: ${r.event_label || "the event"}`;
  }
}

// ------------------------------------------------------------------ defaults

type Def = Partial<Rule> & Pick<Rule, "key" | "title" | "area" | "frequency">;
const D = (r: Def): Rule => ({
  code: r.key,
  applies: "",
  due_day: 1,
  due_months: 0,
  last_day: null,
  last_months: null,
  agm_days: 0,
  event_days: 0,
  event_label: "",
  labels: "",
  label_shift: 0,
  enabled: 1,
  notes: "",
  sort: 0,
  ...r,
});

/** Starting rules, copied into the database once. Edit them on the Rules page, not here. */
export const DEFAULT_RULES: Rule[] = [
  // ---------------------------------------------------------------- GST
  D({ key: "GSTR1", title: "GSTR-1 (outward supplies)", area: "GST", frequency: "monthly", applies: "gst_scheme=monthly", due_day: 11, due_months: 1 }),
  D({ key: "GST2B", title: "GSTR-2B ITC reconciliation", area: "GST", frequency: "monthly", applies: "gst_scheme=monthly", due_day: 18, due_months: 1, notes: "Internal step before GSTR-3B." }),
  D({ key: "GSTR3B", title: "GSTR-3B (summary return and tax)", area: "GST", frequency: "monthly", applies: "gst_scheme=monthly", due_day: 20, due_months: 1 }),
  D({ key: "IFF", title: "IFF (invoice furnishing facility, QRMP)", area: "GST", frequency: "monthly_qrmp", applies: "gst_scheme=qrmp & gst_iff", due_day: 13, due_months: 1, notes: "Optional for QRMP taxpayers." }),
  D({ key: "PMT06", title: "PMT-06 (monthly tax payment, QRMP)", area: "GST", frequency: "monthly_qrmp", applies: "gst_scheme=qrmp", due_day: 25, due_months: 1 }),
  D({ key: "GSTR1Q", title: "GSTR-1 (quarterly, QRMP)", area: "GST", frequency: "quarterly", applies: "gst_scheme=qrmp", due_day: 13, due_months: 1 }),
  D({ key: "GST2BQ", title: "GSTR-2B ITC reconciliation (quarter)", area: "GST", frequency: "quarterly", applies: "gst_scheme=qrmp", due_day: 18, due_months: 1 }),
  D({ key: "GSTR3BQ", title: "GSTR-3B (quarterly, QRMP)", area: "GST", frequency: "quarterly", applies: "gst_scheme=qrmp", due_day: 22, due_months: 1, notes: "22nd or 24th depending on the state; 22nd used for all." }),
  D({ key: "CMP08", title: "CMP-08 (composition tax statement)", area: "GST", frequency: "quarterly", applies: "gst_scheme=composition", due_day: 18, due_months: 1 }),
  D({ key: "GSTR4", title: "GSTR-4 (composition annual return)", area: "GST", frequency: "annual", applies: "gst_scheme=composition", due_day: 30, due_months: 1 }),
  D({ key: "GSTR9", title: "GSTR-9 (annual return)", area: "GST", frequency: "annual", applies: "gst_scheme=monthly|qrmp & gst_annual", due_day: 31, due_months: 9 }),
  D({ key: "GSTR9C", title: "GSTR-9C (reconciliation statement)", area: "GST", frequency: "annual", applies: "gst_scheme=monthly|qrmp & gst_9c", due_day: 31, due_months: 9 }),
  D({ key: "LUT", title: "LUT renewal (RFD-11) for exports", area: "GST", frequency: "annual", applies: "gst_scheme!=none & gst_lut", due_day: 31, due_months: 0, label_shift: 1, notes: "Filed by 31 March for the coming year." }),

  // ------------------------------------------------------- income tax / TDS
  D({ key: "TDSPAY", title: "TDS / TCS deposit (challan)", area: "Income tax & TDS", frequency: "monthly", applies: "tds", due_day: 7, due_months: 1, last_day: 30, last_months: 1, notes: "March deductions: 30 April." }),
  D({ key: "TDSRET", title: "TDS / TCS quarterly statements", area: "Income tax & TDS", frequency: "quarterly", applies: "tds", due_day: 31, due_months: 1, last_day: 31, last_months: 2, notes: "31 Jul, 31 Oct, 31 Jan, 31 May." }),
  D({ key: "FORM16", title: "TDS certificates (Form 16 / 16A)", area: "Income tax & TDS", frequency: "annual", applies: "tds", due_day: 15, due_months: 3 }),
  D({ key: "ADVTAX", title: "Advance tax instalment", area: "Income tax & TDS", frequency: "quarterly", applies: "advance_tax", due_day: 15, due_months: 0, labels: "1st,2nd,3rd,4th", notes: "15 Jun (15%), 15 Sep (45%), 15 Dec (75%), 15 Mar (100%)." }),
  D({ key: "SFT", title: "SFT (Form 61A, specified financial transactions)", area: "Income tax & TDS", frequency: "annual", applies: "sft", due_day: 31, due_months: 2 }),
  D({ key: "TAXAUDIT", title: "Tax audit report (Form 3CA / 3CB-3CD)", area: "Income tax & TDS", frequency: "annual", applies: "itr_type=audit|tp", due_day: 30, due_months: 6 }),
  D({ key: "TP3CEB", title: "Transfer pricing report (Form 3CEB)", area: "Income tax & TDS", frequency: "annual", applies: "itr_type=tp", due_day: 31, due_months: 7 }),
  D({ key: "ITR_NB", code: "ITR", title: "Income tax return (ITR-1 / ITR-2)", area: "Income tax & TDS", frequency: "annual", applies: "itr_type=non_business", due_day: 31, due_months: 4 }),
  D({ key: "ITR_BUS", code: "ITR", title: "Income tax return (non-audit business)", area: "Income tax & TDS", frequency: "annual", applies: "itr_type=business", due_day: 31, due_months: 5 }),
  D({ key: "ITR_AUD", code: "ITR", title: "Income tax return (audit case)", area: "Income tax & TDS", frequency: "annual", applies: "itr_type=audit", due_day: 31, due_months: 7 }),
  D({ key: "ITR_TP", code: "ITR", title: "Income tax return (transfer pricing case)", area: "Income tax & TDS", frequency: "annual", applies: "itr_type=tp", due_day: 30, due_months: 8 }),

  // ------------------------------------------------------------- ROC / MCA
  D({ key: "BOARD", title: "Board meeting (at least one per quarter)", area: "ROC / MCA", frequency: "quarterly", applies: "entity_type=company", due_day: 31, due_months: 0 }),
  D({ key: "STATAUDIT_CO", code: "STATAUDIT", title: "Statutory audit completion", area: "Accounting & audit", frequency: "agm", applies: "entity_type=company & statutory_audit", agm_days: -21 }),
  D({ key: "AGM", title: "Annual General Meeting", area: "ROC / MCA", frequency: "agm", applies: "entity_type=company", agm_days: 0 }),
  D({ key: "AOC4", title: "AOC-4 (financial statements)", area: "ROC / MCA", frequency: "agm", applies: "entity_type=company", agm_days: 30 }),
  D({ key: "MGT7", title: "MGT-7 / MGT-7A (annual return)", area: "ROC / MCA", frequency: "agm", applies: "entity_type=company", agm_days: 60 }),
  D({ key: "DPT3", title: "DPT-3 (return of deposits)", area: "ROC / MCA", frequency: "annual", applies: "entity_type=company & roc_deposits", due_day: 30, due_months: 3 }),
  D({ key: "MSME1", title: "MSME-1 (dues to micro / small enterprises)", area: "ROC / MCA", frequency: "half_yearly", applies: "entity_type=company & roc_msme", due_day: 31, due_months: 1, last_day: 30, last_months: 1, notes: "Apr-Sep by 31 Oct; Oct-Mar by 30 Apr." }),
  D({ key: "DIRKYC", title: "Director KYC cycle check (DIR-3 KYC)", area: "ROC / MCA", frequency: "annual", applies: "entity_type=company", due_day: 30, due_months: 3, notes: "Check each director's KYC cycle." }),
  D({ key: "LLP11", title: "LLP Form 11 (annual return)", area: "ROC / MCA", frequency: "annual", applies: "entity_type=llp", due_day: 30, due_months: 2 }),
  D({ key: "LLP8", title: "LLP Form 8 (accounts and solvency)", area: "ROC / MCA", frequency: "annual", applies: "entity_type=llp", due_day: 30, due_months: 7 }),
  D({ key: "DIR12", title: "DIR-12 (change in directors)", area: "ROC / MCA", frequency: "event", applies: "entity_type=company", event_days: 30, event_label: "Director appointed or resigned" }),
  D({ key: "ADT1", title: "ADT-1 (auditor appointment)", area: "ROC / MCA", frequency: "event", applies: "entity_type=company", event_days: 15, event_label: "Auditor appointed (meeting date)" }),
  D({ key: "PAS3", title: "PAS-3 (return of allotment)", area: "ROC / MCA", frequency: "event", applies: "entity_type=company", event_days: 30, event_label: "Shares allotted" }),
  D({ key: "CHG1", title: "CHG-1 (charge creation or modification)", area: "ROC / MCA", frequency: "event", applies: "entity_type=company", event_days: 30, event_label: "Charge created or modified" }),
  D({ key: "MGT14", title: "MGT-14 (filing of resolutions)", area: "ROC / MCA", frequency: "event", applies: "entity_type=company", event_days: 30, event_label: "Board / special resolution passed" }),

  // ------------------------------------------------------------- payroll
  D({ key: "PFESI", title: "PF (ECR) and ESIC contributions", area: "Payroll", frequency: "monthly", applies: "payroll", due_day: 15, due_months: 1 }),

  // ------------------------------------------------------- books and audit
  D({ key: "BOOKS", title: "Books, bank reconciliation and MIS", area: "Accounting & audit", frequency: "monthly", applies: "accounting", due_day: 10, due_months: 1 }),
  D({ key: "STATAUDIT_NC", code: "STATAUDIT", title: "Statutory audit completion", area: "Accounting & audit", frequency: "annual", applies: "entity_type!=company & statutory_audit", due_day: 10, due_months: 6 }),

  // ------------------------------------------------------------- FEMA / RBI
  D({ key: "FLA", title: "RBI FLA return (foreign liabilities and assets)", area: "FEMA / RBI", frequency: "annual", applies: "fema", due_day: 15, due_months: 3 }),
  D({ key: "FCGPR", title: "FC-GPR (shares issued to a foreign investor)", area: "FEMA / RBI", frequency: "event", applies: "fema", event_days: 30, event_label: "Shares issued to a non-resident" }),
  D({ key: "FCTRS", title: "FC-TRS (transfer between resident and non-resident)", area: "FEMA / RBI", frequency: "event", applies: "fema", event_days: 60, event_label: "Consideration received / paid on transfer" }),
].map((r, i) => ({ ...r, sort: i + 1 }));

/** Generation with the built-in defaults (used only to seed a brand-new demo database). */
export const rulesFor = (p: Profile, fy: number) => generate(DEFAULT_RULES, p, fy);
