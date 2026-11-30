/**
 * Standard automation rules: which recurring filings a client has, and when.
 * Pure functions (no database), so they are easy to check and change.
 *
 * Due dates are the usual statutory dates (as of November 2026). Government
 * extensions are not applied automatically; edit an item's due date if one is notified.
 * Financial year "fy" = the year in which it starts (2026 = FY 2026-27, April to March).
 */

export type Profile = {
  entity_type: "company" | "llp" | "firm" | "individual";
  gst_scheme: "none" | "monthly" | "qrmp" | "composition";
  gst_annual: number;
  gst_9c: number;
  gst_lut: number;
  tds: number;
  advance_tax: number;
  itr_type: "none" | "non_business" | "business" | "audit" | "tp";
  roc_deposits: number;
  roc_msme: number;
  payroll: number;
  accounting: number;
  statutory_audit: number;
  agm_date: string;
};

export type RuleItem = { code: string; title: string; area: Area; period: string; due: string };
export type Area = "GST" | "Income tax & TDS" | "ROC / MCA" | "Payroll" | "Accounting & audit";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** ISO date for year/month(1-12)/day, clamping the day to the month's length. */
export function ymd(y: number, m: number, d: number): string {
  const yy = y + Math.floor((m - 1) / 12);
  const mm = ((((m - 1) % 12) + 12) % 12) + 1;
  const last = new Date(yy, mm, 0).getDate();
  return `${yy}-${String(mm).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}
const addDays = (iso: string, n: number) => {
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

/** The 12 months of a financial year as [year, month]. */
const fyMonths = (fy: number) => Array.from({ length: 12 }, (_, i) => [fy + Math.floor((3 + i) / 12), ((3 + i) % 12) + 1] as const);
const monthLabel = (y: number, m: number) => `${MONTHS[m - 1]} ${y}`;
/** Quarters of a financial year: label and the [year, month] of its last month. */
const quarters = (fy: number) =>
  [
    ["Q1", fy, 6],
    ["Q2", fy, 9],
    ["Q3", fy, 12],
    ["Q4", fy + 1, 3],
  ] as const;

export function rulesFor(p: Profile, fy: number): RuleItem[] {
  const out: RuleItem[] = [];
  const FY = fyLabel(fy);
  const push = (code: string, title: string, area: Area, period: string, due: string) => out.push({ code, title, area, period, due });

  // ---------------------------------------------------------------- GST
  if (p.gst_scheme === "monthly") {
    for (const [y, m] of fyMonths(fy)) {
      const per = monthLabel(y, m);
      push("GSTR1", "GSTR-1 (outward supplies)", "GST", per, ymd(y, m + 1, 11));
      push("GST2B", "GSTR-2B ITC reconciliation", "GST", per, ymd(y, m + 1, 18));
      push("GSTR3B", "GSTR-3B (summary return and tax)", "GST", per, ymd(y, m + 1, 20));
    }
  }
  if (p.gst_scheme === "qrmp") {
    for (const [q, y, m] of quarters(fy)) {
      const per = `${q} ${FY}`;
      push("GSTR1Q", "GSTR-1 (quarterly, QRMP)", "GST", per, ymd(y, m + 1, 13));
      push("GST2BQ", "GSTR-2B ITC reconciliation (quarter)", "GST", per, ymd(y, m + 1, 18));
      push("GSTR3BQ", "GSTR-3B (quarterly, QRMP)", "GST", per, ymd(y, m + 1, 22));
      // PMT-06 for the first two months of the quarter
      for (const k of [2, 1]) {
        const [py, pm] = [y + Math.floor((m - k - 1) / 12), ((m - k - 1 + 12) % 12) + 1];
        push("PMT06", "PMT-06 (monthly tax payment, QRMP)", "GST", monthLabel(py, pm), ymd(py, pm + 1, 25));
      }
    }
  }
  if (p.gst_scheme === "composition") {
    for (const [q, y, m] of quarters(fy)) push("CMP08", "CMP-08 (composition tax statement)", "GST", `${q} ${FY}`, ymd(y, m + 1, 18));
    push("GSTR4", "GSTR-4 (composition annual return)", "GST", FY, ymd(fy + 1, 4, 30));
  }
  if (p.gst_scheme !== "none") {
    if (p.gst_annual && p.gst_scheme !== "composition") push("GSTR9", "GSTR-9 (annual return)", "GST", FY, ymd(fy + 1, 12, 31));
    if (p.gst_9c && p.gst_scheme !== "composition") push("GSTR9C", "GSTR-9C (reconciliation statement)", "GST", FY, ymd(fy + 1, 12, 31));
    if (p.gst_lut) push("LUT", "LUT renewal (RFD-11) for exports", "GST", fyLabel(fy + 1), ymd(fy + 1, 3, 31));
  }

  // ------------------------------------------------------- Income tax / TDS
  if (p.tds) {
    for (const [y, m] of fyMonths(fy)) {
      const due = y === fy + 1 && m === 3 ? ymd(fy + 1, 4, 30) : ymd(y, m + 1, 7);
      push("TDSPAY", "TDS / TCS deposit", "Income tax & TDS", monthLabel(y, m), due);
    }
    const tdsDue: Record<string, string> = { Q1: ymd(fy, 7, 31), Q2: ymd(fy, 10, 31), Q3: ymd(fy + 1, 1, 31), Q4: ymd(fy + 1, 5, 31) };
    for (const [q] of quarters(fy)) push("TDSRET", "TDS / TCS quarterly statements", "Income tax & TDS", `${q} ${FY}`, tdsDue[q]);
    push("FORM16", "Salary TDS certificates to employees", "Income tax & TDS", FY, ymd(fy + 1, 6, 15));
  }
  if (p.advance_tax) {
    const inst: [string, string][] = [
      ["1st instalment (15%)", ymd(fy, 6, 15)],
      ["2nd instalment (45%)", ymd(fy, 9, 15)],
      ["3rd instalment (75%)", ymd(fy, 12, 15)],
      ["4th instalment (100%)", ymd(fy + 1, 3, 15)],
    ];
    for (const [label, due] of inst) push("ADVTAX", `Advance tax: ${label}`, "Income tax & TDS", `${label.slice(0, 3)} ${FY}`, due);
  }
  const ay = fy + 1; // returns for FY fy are filed in the following year
  switch (p.itr_type) {
    case "non_business":
      push("ITR", "Income tax return (ITR-1 / ITR-2)", "Income tax & TDS", FY, ymd(ay, 7, 31));
      break;
    case "business":
      push("ITR", "Income tax return (non-audit business)", "Income tax & TDS", FY, ymd(ay, 8, 31));
      break;
    case "audit":
      push("TAXAUDIT", "Tax audit report", "Income tax & TDS", FY, ymd(ay, 9, 30));
      push("ITR", "Income tax return (audit case)", "Income tax & TDS", FY, ymd(ay, 10, 31));
      break;
    case "tp":
      push("TAXAUDIT", "Tax audit and transfer pricing reports", "Income tax & TDS", FY, ymd(ay, 10, 31));
      push("ITR", "Income tax return (transfer pricing case)", "Income tax & TDS", FY, ymd(ay, 11, 30));
      break;
  }

  // ------------------------------------------------------------- ROC / MCA
  if (p.entity_type === "company") {
    for (const [q, y, m] of quarters(fy)) push("BOARD", "Board meeting (at least one per quarter)", "ROC / MCA", `${q} ${FY}`, ymd(y, m, 31));
    const [am, ad] = (/^\d{2}-\d{2}$/.test(p.agm_date) ? p.agm_date : "09-30").split("-").map(Number);
    const agm = ymd(ay, am, ad);
    if (p.statutory_audit) push("STATAUDIT", "Statutory audit completion", "Accounting & audit", FY, addDays(agm, -21));
    push("AGM", "Annual General Meeting", "ROC / MCA", FY, agm);
    push("AOC4", "AOC-4 (financial statements)", "ROC / MCA", FY, addDays(agm, 30));
    push("MGT7", "MGT-7 / MGT-7A (annual return)", "ROC / MCA", FY, addDays(agm, 60));
    if (p.roc_deposits) push("DPT3", "DPT-3 (return of deposits)", "ROC / MCA", FY, ymd(ay, 6, 30));
    if (p.roc_msme) {
      push("MSME1", "MSME-1 (dues to micro/small enterprises), Oct-Mar", "ROC / MCA", `H2 ${FY}`, ymd(ay, 4, 30));
      push("MSME1", "MSME-1 (dues to micro/small enterprises), Apr-Sep", "ROC / MCA", `H1 ${FY}`, ymd(fy, 10, 31));
    }
    push("DIRKYC", "Director KYC cycle check (DIR-3-KYC-Web)", "ROC / MCA", FY, ymd(ay, 6, 30));
  }
  if (p.entity_type === "llp") {
    push("LLP11", "LLP Form 11 (annual return)", "ROC / MCA", FY, ymd(ay, 5, 30));
    push("LLP8", "LLP Form 8 (accounts and solvency)", "ROC / MCA", FY, ymd(ay, 10, 30));
  }

  // ------------------------------------------------------- payroll, books
  if (p.payroll) {
    for (const [y, m] of fyMonths(fy)) push("PFESI", "PF (ECR) and ESI contributions", "Payroll", monthLabel(y, m), ymd(y, m + 1, 15));
  }
  if (p.accounting) {
    for (const [y, m] of fyMonths(fy)) push("BOOKS", "Books, bank reconciliation and MIS", "Accounting & audit", monthLabel(y, m), ymd(y, m + 1, 10));
  }
  if (p.statutory_audit && p.entity_type !== "company") push("STATAUDIT", "Statutory audit completion", "Accounting & audit", FY, ymd(ay, 9, 10));

  return out;
}
