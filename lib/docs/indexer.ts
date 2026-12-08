import "server-only";
import { db } from "../db";
import { chatJson, AiUnavailable } from "../ai/provider";
import { applyPatterns, learnPatterns, sameAmounts, signaturesOf, splitLines, type Patterns } from "./lines";

/** Stored per document: learned patterns plus every line shape seen on the model-read pages. */
type Layout = { p: Patterns; s: string[] };
const readLayout = (json: string): Layout => {
  const v = JSON.parse(json || "{}") as Partial<Layout>;
  return { p: v.p ?? {}, s: v.s ?? [] };
};

/**
 * Background indexer: turns each page into rows of figures (doc_items) and facts (doc_facts).
 *
 * Output tokens are the slow part of a local model, so FirmFlow avoids making
 * the model retype every row:
 *   1. The model reads page 1 (compact output) and FirmFlow learns the layout:
 *      which kind of line holds which figure, at which position.
 *   2. The model also reads page 2; the learned layout must reproduce exactly
 *      the same figures, or the layout is discarded and every page uses the model.
 *   3. Remaining pages are read by code with that layout. A page with an
 *      unexplained money line, or whose rows don't add up to its printed
 *      subtotal, goes to the model instead.
 * Every page records whether it was read by the model or by the learned layout.
 */

export const ITEM_KINDS = [
  "line_item",
  "subtotal",
  "total",
  "tax",
  "charge",
  "discount",
  "payment",
  "income",
  "expense",
  "profit_loss",
  "balance",
  "other",
] as const;

const PAGE_CHAR_LIMIT = 16_000; // keeps prompt + output inside the 8k-token context

const EXTRACT_SCHEMA = {
  type: "object",
  properties: {
    i: {
      type: "array",
      items: {
        type: "array",
        prefixItems: [{ type: "string", enum: [...ITEM_KINDS] }, { type: "string" }, { type: "number" }, { type: "string" }],
        minItems: 4,
        maxItems: 4,
      },
    },
    f: {
      type: "array",
      items: { type: "array", prefixItems: [{ type: "string" }, { type: "string" }], minItems: 2, maxItems: 2 },
    },
  },
  required: ["i", "f"],
};

const EXTRACT_PROMPT = `You read ONE page of a business document (invoice, receipt, statement, contract note, ledger, certificate, return) and list what is on it. Do not calculate anything.
"i": every monetary amount on the page as [kind, label, amount, date].
 kind: line_item (an item/service/transaction row), subtotal, total (grand/invoice/statement total), tax (GST, TDS, VAT, cess), charge (brokerage, fees, shipping), discount, payment, income, expense, profit_loss (a gain/loss or net P/L figure), balance (opening/closing), other.
 Page totals, subtotals and carried/brought-forward amounts are subtotal or total, never line_item or profit_loss.
 For a table of trades or transactions: one entry per row using its final/net amount; if that column is a profit/loss use profit_loss, and put the item/script/name in label.
 amount: plain number, no commas; negative only if shown negative, in brackets, as a loss, or Dr. date: as written on that row, else "".
"f": non-monetary facts as [field, value]: names, addresses, GSTIN, PAN, CIN, director names, invoice number, dates, period, account numbers.
If there is nothing, return empty arrays. Output JSON only.`;

type Row = { kind: string; label: string; amount: number; date: string };
type Extracted = { i: [string, string, number, string][]; f: [string, string][] };

type GlobalIndexer = typeof globalThis & { __firmflowIndexer?: { running: boolean } };

/** Starts the background loop if it isn't already running. Safe to call often. */
export function kickIndexer() {
  const g = globalThis as GlobalIndexer;
  g.__firmflowIndexer ??= { running: false };
  const state = g.__firmflowIndexer;
  if (state.running) return;
  state.running = true;
  void loop().finally(() => {
    state.running = false;
  });
}

type DocState = { id: number; patterns: string; pattern_state: string };

async function loop() {
  for (;;) {
    const doc = db()
      .prepare(
        `SELECT d.id, d.patterns, d.pattern_state FROM documents d
         WHERE d.status IN ('queued','indexing')
           AND EXISTS (SELECT 1 FROM doc_pages p WHERE p.doc_id = d.id AND p.status = 'pending')
         ORDER BY d.created_at LIMIT 1`,
      )
      .get() as DocState | undefined;
    if (!doc) return;
    db().prepare("UPDATE documents SET status = 'indexing' WHERE id = ? AND status = 'queued'").run(doc.id);
    try {
      await step(doc);
    } catch (e) {
      if (e instanceof AiUnavailable) {
        // Leave pages pending and pause; it resumes on the next upload or visit.
        db().prepare("UPDATE documents SET error = ? WHERE id = ?").run(e.message, doc.id);
        return;
      }
      // Anything else: mark this page failed so one bad page can't block every later upload.
      console.error("FirmFlow indexer:", e);
      db()
        .prepare(
          `UPDATE doc_pages SET status = 'failed', error = ? WHERE doc_id = ? AND page_no =
             (SELECT MIN(page_no) FROM doc_pages WHERE doc_id = ? AND status = 'pending')`,
        )
        .run(String((e as Error)?.message ?? e).slice(0, 300), doc.id, doc.id);
    }
    finishIfDone(doc.id);
  }
}

/** Processes the next pending page of one document. */
async function step(doc: DocState) {
  const pending = db()
    .prepare("SELECT page_no, text FROM doc_pages WHERE doc_id = ? AND status = 'pending' ORDER BY page_no")
    .all(doc.id) as { page_no: number; text: string }[];
  const total = (db().prepare("SELECT COUNT(*) AS n FROM doc_pages WHERE doc_id = ?").get(doc.id) as { n: number }).n;
  const page = pending[0];

  // 1-2. Model-read the first two pages; learn the layout from the first and confirm it on the second.
  if (total >= 3 && (doc.pattern_state === "" || doc.pattern_state === "learning") && page.page_no <= 2) {
    const rows = await modelRead(doc.id, page.page_no, page.text);
    if (page.page_no === 1) {
      const patterns = learnPatterns(page.text, rows);
      const layout: Layout = { p: patterns, s: signaturesOf(page.text) };
      db()
        .prepare("UPDATE documents SET patterns = ?, pattern_state = ? WHERE id = ?")
        .run(JSON.stringify(layout), Object.keys(patterns).length ? "learning" : "off", doc.id);
    } else {
      const layout = readLayout(doc.patterns);
      const predicted = applyPatterns(page.text, layout.p);
      const ok = predicted !== null && sameAmounts(predicted, rows) && rows.length > 0;
      layout.s = [...new Set([...layout.s, ...signaturesOf(page.text)])];
      db()
        .prepare("UPDATE documents SET patterns = ?, pattern_state = ? WHERE id = ?")
        .run(JSON.stringify(layout), ok ? "verified" : "off", doc.id);
      if (ok) alignKinds(doc.id, page.page_no, page.text, layout.p);
    }
    return;
  }

  // 3. Fast path with the confirmed layout, falling back to the model per page.
  if (doc.pattern_state === "verified") {
    const layout = readLayout(doc.patterns);
    const patterns = layout.p;
    const rows = applyPatterns(page.text, patterns, new Set(layout.s));
    if (rows) {
      saveRows(doc.id, page.page_no, rows, [], "layout");
      return;
    }
    await modelRead(doc.id, page.page_no, page.text);
    alignKinds(doc.id, page.page_no, page.text, patterns);
    return;
  }
  await modelRead(doc.id, page.page_no, page.text);
}

/** Reads one page with the model and stores its rows and facts. */
async function modelRead(docId: number, pageNo: number, text: string): Promise<Row[]> {
  if (text.replace(/\s/g, "").length < 3) {
    saveRows(docId, pageNo, [], [], "model");
    return [];
  }
  let out: Extracted;
  try {
    out = await chatJson<Extracted>(
      [
        { role: "system", content: EXTRACT_PROMPT },
        { role: "user", content: `PAGE ${pageNo}\n\n${text.slice(0, PAGE_CHAR_LIMIT)}` },
      ],
      EXTRACT_SCHEMA,
    );
  } catch (e) {
    if (e instanceof AiUnavailable) throw e;
    db()
      .prepare("UPDATE doc_pages SET status = 'failed', error = ? WHERE doc_id = ? AND page_no = ?")
      .run(String((e as Error).message ?? e).slice(0, 300), docId, pageNo);
    return [];
  }
  const rows: Row[] = [];
  for (const t of out.i ?? []) {
    const amount = Number(t?.[2]);
    if (!Number.isFinite(amount)) continue;
    const kind = (ITEM_KINDS as readonly string[]).includes(t[0]) ? t[0] : "other";
    rows.push({ kind, label: String(t[1] ?? "").slice(0, 200), amount: Math.round(amount * 100) / 100, date: String(t[3] ?? "") });
  }
  const facts = (out.f ?? []).filter((f) => f?.[0] && f?.[1]).map((f) => [String(f[0]).slice(0, 100), String(f[1]).slice(0, 500)] as [string, string]);
  const checked = matchPrintedSubtotal(text, rows);
  const method = text.length > PAGE_CHAR_LIMIT ? "model (page truncated)" : checked ? "model (column fixed by page subtotal)" : "model";
  saveRows(docId, pageNo, checked ?? rows, facts, method);
  return checked ?? rows;
}

/**
 * The model sometimes copies the wrong column of a table row (e.g. the buy value instead of the net P/L).
 * When the page prints its own subtotal and the model's line items don't add up to it, try each column of
 * those rows in turn; if exactly one column adds up to the printed subtotal, use that column.
 * Returns the corrected rows, or null when nothing needed (or could safely be) changed.
 */
function matchPrintedSubtotal(text: string, rows: Row[]): Row[] | null {
  const items = rows.filter((r) => r.kind === "line_item");
  let totals = rows.filter((r) => r.kind === "subtotal" || r.kind === "total").map((r) => r.amount);
  // The model sometimes leaves out the page's own total; then use any printed "total" line with one figure.
  if (!totals.length)
    totals = splitLines(text)
      .filter((l) => /total/i.test(l.text) && l.nums.length === 1)
      .map((l) => l.nums[0].value);
  if (items.length < 2 || !totals.length) return null;
  const near = (a: number, b: number) => Math.abs(a - b) < 0.011;
  const sum = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100;
  if (totals.some((t) => near(sum(items.map((r) => r.amount)), t))) return null;

  // Find each item's source line: an unused line with two or more figures, one of them the model's amount.
  const lines = splitLines(text);
  const used = new Set<number>();
  const source: number[][] = [];
  for (const it of items) {
    const idx = lines.findIndex((l, i) => !used.has(i) && l.nums.length >= 2 && l.nums.some((n) => near(n.value, it.amount)));
    if (idx < 0) return null;
    used.add(idx);
    source.push(lines[idx].nums.map((n) => n.value));
  }
  const width = Math.max(...source.map((s) => s.length));
  const fits: number[][] = [];
  for (let k = 0; k < width; k++) {
    for (const pick of [(s: number[]) => s[s.length - 1 - k], (s: number[]) => s[k]]) {
      const col = source.map(pick);
      if (col.some((v) => v === undefined)) continue;
      if (totals.some((t) => near(sum(col), t)) && !fits.some((f) => f.every((v, i) => v === col[i]))) fits.push(col);
    }
  }
  if (fits.length !== 1) return null;
  let i = 0;
  return rows.map((r) => (r.kind === "line_item" ? { ...r, amount: Math.round(fits[0][i++] * 100) / 100 } : r));
}

function saveRows(docId: number, pageNo: number, rows: Row[], facts: [string, string][], method: string) {
  const conn = db();
  conn.exec("BEGIN");
  try {
    conn.prepare("DELETE FROM doc_items WHERE doc_id = ? AND page_no = ?").run(docId, pageNo);
    conn.prepare("DELETE FROM doc_facts WHERE doc_id = ? AND page_no = ?").run(docId, pageNo);
    const addItem = conn.prepare("INSERT INTO doc_items (doc_id, page_no, kind, label, amount, date) VALUES (?,?,?,?,?,?)");
    for (const r of rows) addItem.run(docId, pageNo, r.kind, r.label, r.amount, r.date);
    const addFact = conn.prepare("INSERT INTO doc_facts (doc_id, page_no, field, value) VALUES (?,?,?,?)");
    for (const [field, value] of facts) addFact.run(docId, pageNo, field, value);
    conn
      .prepare("UPDATE doc_pages SET status = 'done', error = '', method = ? WHERE doc_id = ? AND page_no = ?")
      .run(method, docId, pageNo);
    conn.exec("COMMIT");
  } catch (e) {
    conn.exec("ROLLBACK");
    throw e;
  }
}

/**
 * Keeps one kind per line layout across the whole document, so a sum over one
 * kind can't silently skip rows the model labelled differently on another page.
 */
function alignKinds(docId: number, pageNo: number, text: string, patterns: Patterns) {
  const lines = splitLines(text);
  const items = db().prepare("SELECT id, amount FROM doc_items WHERE doc_id = ? AND page_no = ?").all(docId, pageNo) as {
    id: number;
    amount: number;
  }[];
  const used = new Set<number>();
  const fix = db().prepare("UPDATE doc_items SET kind = ? WHERE id = ?");
  for (const it of items) {
    const idx = lines.findIndex((l, i) => !used.has(i) && patterns[l.signature] && l.nums.some((n) => Math.abs(n.value - it.amount) < 0.006));
    if (idx < 0) continue;
    used.add(idx);
    fix.run(patterns[lines[idx].signature].kind, it.id);
  }
}

function finishIfDone(docId: number) {
  const left = db()
    .prepare("SELECT COUNT(*) AS n FROM doc_pages WHERE doc_id = ? AND status = 'pending'")
    .get(docId) as { n: number };
  if (left.n === 0) db().prepare("UPDATE documents SET status = 'ready', error = '' WHERE id = ?").run(docId);
}
