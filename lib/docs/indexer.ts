import "server-only";
import { db } from "../db";
import { chatJson, AiUnavailable } from "../ai/provider";

/**
 * Background indexer. For each page it asks the model to list the figures and
 * facts on that page (with nothing computed), and stores them with the page
 * number. Questions are later answered from these rows, and arithmetic is done
 * in code. One page at a time, so the local model isn't overloaded.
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

const EXTRACT_SCHEMA = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          kind: { type: "string", enum: [...ITEM_KINDS] },
          label: { type: "string" },
          amount: { type: "number" },
          date: { type: "string" },
          party: { type: "string" },
        },
        required: ["kind", "label", "amount"],
      },
    },
    facts: {
      type: "array",
      items: {
        type: "object",
        properties: { field: { type: "string" }, value: { type: "string" } },
        required: ["field", "value"],
      },
    },
  },
  required: ["items", "facts"],
};

const EXTRACT_PROMPT = `You read ONE page of a business document (invoice, receipt, statement, contract note, ledger, certificate, return) and list what is on it. Do not calculate anything.

items: every monetary amount that appears on the page, one entry each.
- kind: line_item (a purchased item/service/transaction row), subtotal, total (grand/invoice/statement total), tax (GST, TDS, VAT, cess), charge (brokerage, fees, shipping), discount, payment (amount paid/received), income, expense, profit_loss (a profit, gain, loss or net P/L figure), balance (opening/closing balance), other.
- label: short description as written (e.g. "INFY net P/L", "Grand total", "IGST 18%").
- amount: plain number, no commas or currency. Negative only if the page shows it as negative, in brackets, as a loss, or as Dr/debit in a P/L column.
- date, party: if shown on that row, else "".
- For a table of trades or transactions, add one item per row using the row's final/net amount column; if that column is a profit/loss (P/L, gain/loss) use kind profit_loss, and put the item/script/name in the label.
- Page totals, subtotals, "carried forward"/"brought forward" amounts and grand totals are kind subtotal or total, never line_item or profit_loss, even when they are a profit or loss. This prevents double counting.

facts: non-monetary details useful later, e.g. names, addresses, GSTIN, PAN, CIN, director names, invoice number, dates, account numbers, period covered. field = what it is, value = as written.

If the page has no amounts or facts, return empty arrays. Output JSON only.`;

type Extracted = {
  items: { kind: string; label: string; amount: number; date?: string; party?: string }[];
  facts: { field: string; value: string }[];
};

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

async function loop() {
  for (;;) {
    const next = db()
      .prepare(
        `SELECT p.doc_id, p.page_no, p.text FROM doc_pages p JOIN documents d ON d.id = p.doc_id
         WHERE p.status = 'pending' AND d.status IN ('queued','indexing')
         ORDER BY d.created_at, p.page_no LIMIT 1`,
      )
      .get() as { doc_id: number; page_no: number; text: string } | undefined;
    if (!next) return;

    db().prepare("UPDATE documents SET status = 'indexing' WHERE id = ? AND status = 'queued'").run(next.doc_id);
    try {
      await indexPage(next.doc_id, next.page_no, next.text);
      db().prepare("UPDATE doc_pages SET status = 'done', error = '' WHERE doc_id = ? AND page_no = ?").run(next.doc_id, next.page_no);
    } catch (e) {
      if (e instanceof AiUnavailable) {
        // Leave the page pending and pause; it resumes on the next upload or question.
        db().prepare("UPDATE documents SET error = ? WHERE id = ?").run(e.message, next.doc_id);
        return;
      }
      db()
        .prepare("UPDATE doc_pages SET status = 'failed', error = ? WHERE doc_id = ? AND page_no = ?")
        .run(String((e as Error).message ?? e).slice(0, 300), next.doc_id, next.page_no);
    }
    finishIfDone(next.doc_id);
  }
}

async function indexPage(docId: number, pageNo: number, text: string) {
  db().prepare("DELETE FROM doc_items WHERE doc_id = ? AND page_no = ?").run(docId, pageNo);
  db().prepare("DELETE FROM doc_facts WHERE doc_id = ? AND page_no = ?").run(docId, pageNo);
  if (text.replace(/\s/g, "").length < 3) return;

  const out = await chatJson<Extracted>(
    [
      { role: "system", content: EXTRACT_PROMPT },
      { role: "user", content: `PAGE ${pageNo}\n\n${text.slice(0, 24_000)}` },
    ],
    EXTRACT_SCHEMA,
  );
  const addItem = db().prepare(
    "INSERT INTO doc_items (doc_id, page_no, kind, label, amount, date, party) VALUES (?,?,?,?,?,?,?)",
  );
  for (const it of out.items ?? []) {
    const amount = Number(it.amount);
    if (!Number.isFinite(amount)) continue;
    const kind = (ITEM_KINDS as readonly string[]).includes(it.kind) ? it.kind : "other";
    addItem.run(docId, pageNo, kind, String(it.label ?? "").slice(0, 200), amount, it.date ?? "", it.party ?? "");
  }
  const addFact = db().prepare("INSERT INTO doc_facts (doc_id, page_no, field, value) VALUES (?,?,?,?)");
  for (const f of out.facts ?? []) {
    if (f.field && f.value) addFact.run(docId, pageNo, String(f.field).slice(0, 100), String(f.value).slice(0, 500));
  }
}

function finishIfDone(docId: number) {
  const left = db()
    .prepare("SELECT COUNT(*) AS n FROM doc_pages WHERE doc_id = ? AND status = 'pending'")
    .get(docId) as { n: number };
  if (left.n === 0) db().prepare("UPDATE documents SET status = 'ready', error = '' WHERE id = ?").run(docId);
}
