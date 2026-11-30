/**
 * Line-level helpers for the "learn the layout once" fast path.
 *
 * Each text line becomes tokens. Numbers are recognised (Indian grouping,
 * brackets, trailing minus), dates are kept apart from numbers, and each line
 * gets a "signature" describing its shape:
 *   - table-like lines (3+ numbers): words collapse to W, e.g.  "D W # # # #"
 *   - other lines keep their literal words, e.g.  "page subtotal of net p/l: #"
 * Lines with the same signature on different pages are the same kind of line.
 */

export type Num = { value: number; money: boolean };
export type Line = { text: string; signature: string; nums: Num[]; words: string; date: string };

const DATE_RE = [
  /^\d{1,2}[-/][A-Za-z]{3,9}([-/]\d{2,4})?$/, // 01-Jul, 01-Jul-26
  /^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}$/, // 01/07/2026
  /^\d{4}-\d{2}(-\d{2})?$/, // 2026-07 or 2026-07-01
  /^\d{4}-\d{2}$/, // FY 2025-26 style
];
const NUM_RE = /^\(?[-+]?(?:₹|rs\.?)?\d[\d,]*(?:\.\d+)?\)?-?$/i;

export function parseNumber(token: string): Num | null {
  const t = token.replace(/[:;]$/, "");
  if (!NUM_RE.test(t)) return null;
  const digits = t.replace(/[^\d.]/g, "");
  if (!digits || digits === ".") return null;
  const groups = t.includes(",") && !/^\(?[-+]?(?:₹|rs\.?)?\d{1,3}(,\d{2,3})*(\.\d+)?\)?-?$/i.test(t) ? null : true;
  if (!groups) return null;
  let value = Number(digits);
  if (!Number.isFinite(value)) return null;
  const negative = t.startsWith("(") || t.startsWith("-") || (t.endsWith("-") && t.length > 1);
  if (negative) value = -value;
  const money = t.includes(",") || /\.\d{1,2}\)?-?$/.test(t) || /₹|rs/i.test(t);
  return { value: Math.round(value * 100) / 100, money };
}

const isDate = (t: string) => DATE_RE.some((re) => re.test(t.replace(/[,:;]$/, "")));

export function splitLines(pageText: string): Line[] {
  return pageText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map(toLine);
}

function toLine(text: string): Line {
  const tokens = text.split(/\s+/);
  const nums: Num[] = [];
  const shape: string[] = [];
  const words: string[] = [];
  let date = "";
  for (const tok of tokens) {
    if (isDate(tok)) {
      shape.push("D");
      if (!date) date = tok.replace(/[,:;]$/, "");
      continue;
    }
    const n = parseNumber(tok);
    if (n) {
      nums.push(n);
      shape.push("#");
      continue;
    }
    shape.push(tok.toLowerCase());
    words.push(tok);
  }
  const tableLike = nums.length >= 3;
  const signature = tableLike
    ? shape
        .map((s) => (s === "#" || s === "D" ? s : "W"))
        .join(" ")
        .replace(/W( W)+/g, "W")
    : shape.join(" ");
  return { text, signature, nums, words: words.join(" ").replace(/[:\s]+$/, ""), date };
}

export const hasMoney = (line: Line) => line.nums.some((n) => n.money);

/** Learned rule: lines with this signature carry one figure of this kind at this position. */
export type Pattern = { kind: string; posFromEnd: number };
export type Patterns = Record<string, Pattern>;

/** Signatures of every line on a page (used to remember shapes seen on the model-read pages). */
export const signaturesOf = (pageText: string) => splitLines(pageText).map((l) => l.signature);

/**
 * Learns patterns from one page the model has already read: each figure the
 * model reported is matched back to the line and number it came from.
 * Signatures that map inconsistently are dropped.
 */
export function learnPatterns(pageText: string, items: { kind: string; amount: number }[]): Patterns {
  const lines = splitLines(pageText);
  const used = new Set<number>();
  const learned: Record<string, Pattern | null> = {};
  for (const it of items) {
    const target = Math.round(it.amount * 100) / 100;
    const idx = lines.findIndex((l, i) => !used.has(i) && l.nums.some((n) => Math.abs(n.value - target) < 0.006));
    if (idx < 0) continue;
    used.add(idx);
    const line = lines[idx];
    let pos = -1;
    for (let k = line.nums.length - 1; k >= 0; k--) {
      if (Math.abs(line.nums[k].value - target) < 0.006) {
        pos = line.nums.length - 1 - k;
        break;
      }
    }
    const p = { kind: it.kind, posFromEnd: pos };
    const prev = learned[line.signature];
    if (prev === undefined) learned[line.signature] = p;
    else if (prev && (prev.kind !== p.kind || prev.posFromEnd !== p.posFromEnd)) learned[line.signature] = null;
  }
  return Object.fromEntries(Object.entries(learned).filter(([, v]) => v)) as Patterns;
}

export type PatternItem = { kind: string; label: string; amount: number; date: string };

/**
 * Reads a page with learned patterns. Returns null when the page has a money
 * line no pattern explains, or when its rows don't add up to a subtotal printed
 * on the page; such pages go to the model instead.
 */
export function applyPatterns(pageText: string, patterns: Patterns, seen?: Set<string>): PatternItem[] | null {
  const out: PatternItem[] = [];
  for (const line of splitLines(pageText)) {
    const p = patterns[line.signature];
    if (!p) {
      // Any money line, or any numeric line whose shape never appeared on the model-read pages,
      // might hold a figure: let the model read this page.
      if (hasMoney(line)) return null;
      if (line.nums.length && seen && !seen.has(line.signature)) return null;
      continue;
    }
    const n = line.nums[line.nums.length - 1 - p.posFromEnd];
    if (!n) return null;
    out.push({ kind: p.kind, label: line.words || line.text.slice(0, 80), amount: n.value, date: line.date });
  }
  // Self-check against a subtotal printed on the page, if there is exactly one.
  const subtotals = out.filter((i) => i.kind === "subtotal");
  const rowKinds = new Set(["line_item", "profit_loss", "income", "expense"]);
  const rows = out.filter((i) => rowKinds.has(i.kind));
  if (subtotals.length === 1 && rows.length > 1) {
    const sum = Math.round(rows.reduce((a, b) => a + b.amount, 0) * 100) / 100;
    if (Math.abs(sum - subtotals[0].amount) > 0.011) return null;
  }
  return out;
}

/** Same multiset of amounts (to the paisa)? Used to confirm patterns against a model read. */
export function sameAmounts(a: { amount: number }[], b: { amount: number }[]): boolean {
  if (a.length !== b.length) return false;
  const key = (xs: { amount: number }[]) =>
    xs
      .map((x) => Math.round(x.amount * 100))
      .sort((p, q) => p - q)
      .join(",");
  return key(a) === key(b);
}
