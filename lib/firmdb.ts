import "server-only";
import { existsSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { DATA_DIR } from "./db";

/**
 * Stand-in for the firm's own database (books, registrations, GST and TDS figures), which FirmFlow
 * will connect to later. Until then this is a separate SQLite file of FICTIONAL entities, created once
 * and then opened read-only: FirmFlow and the agent read it and can never write to it.
 *
 * To connect the real database later, replace the functions in this module; nothing else reads the file.
 * Holds no DSC, password or portal-credential data.
 */

const FILE = path.join(DATA_DIR, "firm-source.db");

type G = typeof globalThis & { __firmSource?: DatabaseSync };

function source(): DatabaseSync {
  const g = globalThis as G;
  if (g.__firmSource) return g.__firmSource;
  if (!existsSync(FILE)) seed();
  g.__firmSource = new DatabaseSync(FILE, { readOnly: true });
  return g.__firmSource;
}

const rows = <T,>(sql: string, ...args: (string | number)[]) => source().prepare(sql).all(...args).map((r) => ({ ...(r as object) }) as T);
const row = <T,>(sql: string, ...args: (string | number)[]) => {
  const r = source().prepare(sql).get(...args);
  return r ? ({ ...(r as object) } as T) : undefined;
};

// ------------------------------------------------------------------ reads

export type Entity = {
  id: number;
  name: string;
  constitution: string;
  pan: string;
  gstin: string;
  cin: string;
  tan: string;
  state: string;
  incorporated_on: string;
  business: string;
  books_closed_to: string;
};

/** Every entity in the firm's database (master data only). */
export function sourceEntities(): Entity[] {
  return rows<Entity>("SELECT * FROM entities ORDER BY name");
}

/** Finds an entity by PAN, GSTIN, CIN or (part of) its name. */
export function findEntity(query: string): Entity | undefined {
  const q = query.trim();
  if (!q) return undefined;
  const up = q.toUpperCase();
  return (
    row<Entity>("SELECT * FROM entities WHERE pan = ? OR gstin = ? OR cin = ?", up, up, up) ??
    row<Entity>("SELECT * FROM entities WHERE lower(name) LIKE ? ORDER BY length(name) LIMIT 1", `%${q.toLowerCase().replace(/\s*\(fictional\)\s*/, "")}%`)
  );
}

export function entityDetail(e: Entity) {
  return {
    ...e,
    directors: rows<{ name: string; din: string; designation: string }>("SELECT name, din, designation FROM directors WHERE entity_id = ? ORDER BY name", e.id),
    financials: rows<{ fy: string; turnover: number; profit_before_tax: number; total_assets: number }>(
      "SELECT fy, turnover, profit_before_tax, total_assets FROM financials WHERE entity_id = ? ORDER BY fy DESC",
      e.id,
    ),
    gst_periods_on_file: rows<{ period: string }>("SELECT period FROM gst_monthly WHERE entity_id = ? ORDER BY period", e.id).map((r) => r.period),
  };
}

/**
 * GSTR-3B working for one month, computed in code from the books:
 * ITC claimable is the lower of the books and GSTR-2B; cash payable is output tax less that ITC.
 */
export function gstWorking(e: Entity, period: string) {
  const g = row<{ taxable_sales: number; exempt_sales: number; output_tax: number; itc_books: number; itc_2b: number; rcm_tax: number }>(
    "SELECT * FROM gst_monthly WHERE entity_id = ? AND period = ?",
    e.id,
    period,
  );
  if (!g) return null;
  const itcClaimable = Math.min(g.itc_books, g.itc_2b);
  return {
    entity: e.name,
    gstin: e.gstin,
    period,
    taxable_sales: g.taxable_sales,
    exempt_sales: g.exempt_sales,
    output_tax: g.output_tax,
    reverse_charge_tax: g.rcm_tax,
    itc_as_per_books: g.itc_books,
    itc_as_per_gstr2b: g.itc_2b,
    itc_claimable: itcClaimable,
    itc_not_in_2b: Math.max(0, g.itc_books - g.itc_2b),
    cash_payable: Math.max(0, g.output_tax + g.rcm_tax - itcClaimable),
    note: "ITC limited to the lower of books and GSTR-2B. Reverse-charge tax is paid in cash.",
  };
}

/** TDS for a quarter: deducted vs deposited, and the shortfall. */
export function tdsWorking(e: Entity, fy: string, quarter: string) {
  const t = row<{ deducted: number; deposited: number; deductees: number; late_deposits: number }>(
    "SELECT * FROM tds_quarterly WHERE entity_id = ? AND fy = ? AND quarter = ?",
    e.id,
    fy,
    quarter,
  );
  if (!t) return null;
  return { entity: e.name, tan: e.tan, fy, quarter, ...t, shortfall: Math.max(0, t.deducted - t.deposited) };
}

// ------------------------------------------------------------------ seed (runs once, fictional data)

function seed() {
  const w = new DatabaseSync(FILE);
  w.exec(`
    CREATE TABLE entities (id INTEGER PRIMARY KEY, name TEXT, constitution TEXT, pan TEXT, gstin TEXT, cin TEXT, tan TEXT,
      state TEXT, incorporated_on TEXT, business TEXT, books_closed_to TEXT);
    CREATE TABLE directors (entity_id INTEGER, name TEXT, din TEXT, designation TEXT);
    CREATE TABLE financials (entity_id INTEGER, fy TEXT, turnover INTEGER, profit_before_tax INTEGER, total_assets INTEGER);
    CREATE TABLE gst_monthly (entity_id INTEGER, period TEXT, taxable_sales INTEGER, exempt_sales INTEGER, output_tax INTEGER,
      itc_books INTEGER, itc_2b INTEGER, rcm_tax INTEGER, PRIMARY KEY (entity_id, period));
    CREATE TABLE tds_quarterly (entity_id INTEGER, fy TEXT, quarter TEXT, deducted INTEGER, deposited INTEGER, deductees INTEGER,
      late_deposits INTEGER, PRIMARY KEY (entity_id, fy, quarter));
  `);
  // [name, constitution, pan, gstin, cin, tan, state, incorporated, business, monthly sales ₹, gst rate, directors]
  const E: [string, string, string, string, string, string, string, string, string, number, number, [string, string, string][]][] = [
    ["Apex Logistics Ltd (fictional)", "Public company", "AABCA1234F", "29AABCA1234F1Z5", "U63000KA2011PLC000001", "BLRA00001A", "Karnataka", "2011-04-18", "Freight and warehousing", 9_200_000, 18,
      [["Ravi Shah (fictional)", "09000001", "Managing Director"], ["Anita Shah (fictional)", "09000002", "Director"], ["K. Menon (fictional)", "09000003", "Independent Director"]]],
    ["Zenith Supplies (fictional)", "Private company", "AAACZ9876B", "27AAACZ9876B1Z2", "U51000MH2016PTC000002", "MUMZ00002B", "Maharashtra", "2016-09-02", "Industrial supplies trading", 4_100_000, 18,
      [["Sunil Kapoor (fictional)", "09000004", "Director"], ["Rekha Kapoor (fictional)", "09000005", "Director"]]],
    ["Metro Corp (fictional)", "Private company", "AAACM4567C", "07AAACM4567C1Z9", "U74999DL2014PTC000003", "DELM00003C", "Delhi", "2014-01-20", "Facility management services", 6_300_000, 18,
      [["Vikram Bedi (fictional)", "09000006", "Managing Director"], ["Nisha Bedi (fictional)", "09000007", "Director"]]],
    ["Kaveri Textiles LLP (fictional)", "LLP", "AAKFK2468D", "33AAKFK2468D1Z7", "AAB-0004", "CHEK00004D", "Tamil Nadu", "2018-06-11", "Cotton fabric manufacturing", 3_400_000, 5,
      [["S. Raman (fictional)", "09000008", "Designated Partner"], ["L. Raman (fictional)", "09000009", "Designated Partner"]]],
    ["Nilgiri Foods Pvt Ltd (fictional)", "Private company", "AADCN1357E", "32AADCN1357E1Z3", "U15400KL2019PTC000005", "TVDN00005E", "Kerala", "2019-03-14", "Packaged spices and tea", 2_700_000, 5,
      [["Thomas George (fictional)", "09000010", "Director"], ["Mary George (fictional)", "09000011", "Director"]]],
    ["Saffron Exports Pvt Ltd (fictional)", "Private company (foreign shareholding)", "AAFCS8642G", "24AAFCS8642G1Z1", "U52000GJ2020PTC000006", "AHMS00006G", "Gujarat", "2020-11-05", "Handicraft exports (LUT)", 5_200_000, 0,
      [["Harsh Patel (fictional)", "09000012", "Director"], ["Elena Rossi (fictional)", "09000013", "Nominee Director"]]],
    ["Rao & Sons (fictional)", "Partnership firm", "AAJFR9753H", "36AAJFR9753H1Z4", "", "HYDR00007H", "Telangana", "2009-07-01", "Hardware retail", 1_600_000, 18,
      [["Mohan Rao (fictional)", "", "Partner"], ["Kiran Rao (fictional)", "", "Partner"]]],
    ["Dr. Meera Iyer (fictional)", "Individual (professional)", "ABCPI1122K", "", "", "", "Karnataka", "", "Medical consultancy", 900_000, 0, []],
  ];
  // Deterministic pseudo-random numbers so every install has the same figures.
  let s = 20261206;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const wobble = (n: number, pct: number) => Math.round(n * (1 + (rnd() * 2 - 1) * pct));

  const insE = w.prepare("INSERT INTO entities VALUES (?,?,?,?,?,?,?,?,?,?,?)");
  const insD = w.prepare("INSERT INTO directors VALUES (?,?,?,?)");
  const insF = w.prepare("INSERT INTO financials VALUES (?,?,?,?,?)");
  const insG = w.prepare("INSERT INTO gst_monthly VALUES (?,?,?,?,?,?,?,?)");
  const insT = w.prepare("INSERT INTO tds_quarterly VALUES (?,?,?,?,?,?,?)");
  w.exec("BEGIN");
  E.forEach(([name, cons, pan, gstin, cin, tan, state, inc, biz, monthly, rate, dirs], i) => {
    const id = i + 1;
    insE.run(id, name, cons, pan, gstin, cin, tan, state, inc, biz, "2026-11-30");
    for (const [n, din, des] of dirs) insD.run(id, n, din, des);
    for (const [fy, f] of [["2023-24", 0.78], ["2024-25", 0.89], ["2025-26", 1]] as const) {
      const turnover = wobble(monthly * 12 * f, 0.04);
      insF.run(id, fy, turnover, Math.round(turnover * (0.06 + rnd() * 0.08)), Math.round(turnover * (0.5 + rnd() * 0.4)));
    }
    if (gstin) {
      for (let m = 0; m < 12; m++) {
        const d = new Date(2025, 11 + m, 1); // Dec 2025 … Nov 2026
        const period = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
        const sales = wobble(monthly, 0.18);
        const exempt = rate === 0 ? sales : Math.round(sales * rnd() * 0.03);
        const outTax = rate === 0 ? 0 : Math.round(((sales - exempt) * rate) / 100);
        const itcBooks = rate === 0 ? wobble(monthly * 0.09, 0.2) : Math.round(outTax * (0.55 + rnd() * 0.3));
        // Most months GSTR-2B is close to the books; some months a supplier hasn't filed yet.
        const itc2b = rnd() < 0.3 ? Math.round(itcBooks * (0.82 + rnd() * 0.12)) : Math.round(itcBooks * (0.985 + rnd() * 0.015));
        insG.run(id, period, rate === 0 ? 0 : sales - exempt, exempt, outTax, itcBooks, itc2b, rnd() < 0.25 ? wobble(18_000, 0.5) : 0);
      }
    }
    if (tan) {
      for (const [fy, q] of [["2025-26", "Q3"], ["2025-26", "Q4"], ["2026-27", "Q1"], ["2026-27", "Q2"]]) {
        const deducted = wobble(monthly * 0.028 * 3, 0.15);
        const short = rnd() < 0.2 ? wobble(deducted * 0.06, 0.5) : 0;
        insT.run(id, fy, q, deducted, deducted - short, 8 + Math.floor(rnd() * 40), short ? 1 + Math.floor(rnd() * 2) : 0);
      }
    }
  });
  w.exec("COMMIT");
  w.close();
}
