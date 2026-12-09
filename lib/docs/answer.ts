import "server-only";
import { db } from "../db";
import { chat, chatJson } from "../ai/provider";
import { ITEM_KINDS } from "./indexer";

/**
 * Answers a question about one document in three steps:
 *  1. Plan (model): is this a calculation over the extracted figures, or a lookup?
 *  2. Execute (code): filter the stored figures and do the arithmetic, or find the best pages.
 *  3. Write (model): phrase the answer using only the numbers and text it was given, citing pages.
 * If nothing relevant is found, the answer says so instead of guessing.
 */

export type Calc = {
  operation: string;
  value: number;
  count: number;
  gains: number;
  losses: number;
  kinds: string[];
  keywords: string[];
  /** Set when charges/taxes etc. were deducted from the sum: the gross, the amount deducted and its kinds. */
  /** "losses only" / "gains only" when the question was about one side. */
  scope?: string;
  /** Plain-language caveat when figures elsewhere weren't counted, or pages couldn't be read. */
  warning?: string;
  gross?: number;
  deducted?: number;
  deductedKinds?: string[];
};
export type AnswerMeta = { sources: number[]; calc?: Calc; found: boolean };
export type Answer = { answer: string; meta: AnswerMeta };

type Item = { page_no: number; kind: string; label: string; amount: number; date: string; party: string };
type Plan = {
  type: "calculate" | "lookup";
  operation: "sum" | "count" | "average" | "max" | "min" | "list";
  kinds: string[];
  label_keywords: string[];
  exclude_keywords: string[];
  subtract_kinds: string[];
  search_terms: string[];
};

/** Plan schema whose "kinds" can only name kinds that actually occur in this document. */
const planSchema = (kinds: string[]) => ({
  type: "object",
  properties: {
    type: { type: "string", enum: ["calculate", "lookup"] },
    operation: { type: "string", enum: ["sum", "count", "average", "max", "min", "list"] },
    kinds: { type: "array", items: { type: "string", enum: kinds.length ? kinds : [...ITEM_KINDS] } },
    label_keywords: { type: "array", items: { type: "string" } },
    exclude_keywords: { type: "array", items: { type: "string" } },
    subtract_kinds: { type: "array", items: { type: "string", enum: kinds.length ? kinds : [...ITEM_KINDS] } },
    search_terms: { type: "array", items: { type: "string" } },
  },
  required: ["type", "operation", "kinds", "label_keywords", "exclude_keywords", "subtract_kinds", "search_terms"],
});

/** Words that describe the question, not a row label; never used as label filters. */
const GENERIC = new Set(
  "total totals net gain gains loss losses profit profits pl pnl p&l p/l amount amounts sum overall all value values figure figures money income expense expenses charge charges tax taxes trade trades transaction transactions row rows item items statement document".split(" "),
);

const inr = (n: number) =>
  n.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });

export async function answerQuestion(docId: number, question: string): Promise<Answer> {
  const items = db()
    .prepare("SELECT page_no, kind, label, amount, date, party FROM doc_items WHERE doc_id = ? ORDER BY page_no, id")
    .all(docId) as Item[];
  const facts = db()
    .prepare("SELECT page_no, field, value FROM doc_facts WHERE doc_id = ? ORDER BY page_no")
    .all(docId) as { page_no: number; field: string; value: string }[];

  // ---- 1. plan
  const plan = await chatJson<Plan>(
    [
      {
        role: "system",
        content: `You route questions about a document whose figures were already extracted into rows (kind, label, amount, page).
type "calculate": the answer needs arithmetic or counting over figures (totals, net gain/loss, how many, largest, average).
type "lookup": the answer is a name, address, date, number or detail written in the document, or a single stated figure.
kinds: which kinds of rows the calculation should use, chosen ONLY from the inventory. For an overall profit/gain/loss pick the kind that holds the individual gain/loss rows (often profit_loss or line_item; look at the example labels). Never pick subtotal/total for a sum, as they would double count.
label_keywords: ONLY when the user names specific items (e.g. a company, "IGST", "brokerage"). For whole-document questions leave it empty. Never put generic words like total, gain, loss, net, profit here.
exclude_keywords: words that exclude a row (usually empty).
subtract_kinds: when the question asks for an amount after / net of / less / excluding charges, fees, brokerage, taxes or discounts, list those kinds (from the inventory) to deduct. Otherwise empty.
search_terms: words to find the relevant pages for a lookup.
Output JSON only.`,
      },
      { role: "user", content: `Document inventory:\n${inventory(items, facts)}\n\nQuestion: ${question}` },
    ],
    planSchema([...new Set(items.map((i) => i.kind))].filter((k) => k !== "subtotal" && k !== "total")),
  );
  plan.label_keywords = (plan.label_keywords ?? []).filter((w) => w.trim() && !GENERIC.has(w.trim().toLowerCase()));
  plan.exclude_keywords = (plan.exclude_keywords ?? []).filter((w) => w.trim() && !GENERIC.has(w.trim().toLowerCase()));
  plan.subtract_kinds = plan.subtract_kinds ?? [];
  // Backstop: "after charges", "net of tax", "less brokerage"... always deduct what the document has.
  if (!plan.subtract_kinds.length && /\b(after|net of|less|minus|excluding|deducting)\b[^?]*\b(charges?|fees?|brokerage|tax(es)?|stt|gst|tds|discounts?|costs?)\b/i.test(question)) {
    const present = new Set(items.map((i) => i.kind));
    plan.subtract_kinds = ["charge", "tax", ...(/discount/i.test(question) ? ["discount"] : [])].filter((k) => present.has(k));
  }

  if (plan.type === "calculate" && items.length) return calculate(docId, question, plan, items);
  return lookup(docId, question, plan, facts);
}

function inventory(items: Item[], facts: { field: string }[]): string {
  if (!items.length && !facts.length) return "(nothing extracted)";
  const byKind = new Map<string, Item[]>();
  for (const it of items) byKind.set(it.kind, [...(byKind.get(it.kind) ?? []), it]);
  const lines = [...byKind].map(([kind, rows]) => {
    const labels = [...new Set(rows.map((r) => r.label))].slice(0, 8).join("; ");
    return `- ${kind}: ${rows.length} rows, e.g. ${labels}`;
  });
  const fields = [...new Set(facts.map((f) => f.field))].slice(0, 40);
  if (fields.length) lines.push(`- facts: ${fields.join(", ")}`);
  return lines.join("\n");
}

// ---------------------------------------------------------------- calculation

async function calculate(docId: number, question: string, plan: Plan, items: Item[]): Promise<Answer> {
  const kinds = plan.kinds.filter((k) => k !== "subtotal" && k !== "total");
  const has = (s: string, words: string[]) => words.some((w) => w && s.toLowerCase().includes(w.toLowerCase()));
  // Questions about one side only ("biggest loss", "how many losing trades", "total losses") use only those rows.
  const op0 = plan.operation === "list" ? "sum" : plan.operation;
  const asksLoss = /\b(loss|losses|losing|loss-making)\b/i.test(question);
  const asksGain = /\b(gain|gains|profit|profits|profitable|winning)\b/i.test(question);
  const plural = /\b(losses|gains|profits)\b/i.test(question) && !/\b(net|overall)\b/i.test(question);
  // Bank-style wording names one side on its own: deposits/credits in, withdrawals/debits out.
  const asksIn = /\b(deposits?|deposited|credits|credited|receipts|inflows?)\b/i.test(question);
  const asksOut = /\b(withdrawals?|withdrawn|debits|debited|outflows?)\b/i.test(question);
  const flow = asksIn !== asksOut && !/\bnet\b/i.test(question) ? (asksIn ? "money in" : "money out") : null;
  // The side already picks those rows; "deposits" as a label word would match nothing (narrations say "NEFT from").
  const FLOW_WORD = /^(deposits?|deposited|credits?|credited|receipts?|inflows?|withdrawals?|withdrawn|debits?|debited|outflows?)$/i;
  if (flow) plan.label_keywords = plan.label_keywords.filter((w) => !FLOW_WORD.test(w.trim()));
  const side: "losses" | "gains" | null = flow
    ? flow === "money in" ? "gains" : "losses"
    : asksLoss !== asksGain && (op0 !== "sum" || plural) ? (asksLoss ? "losses" : "gains") : null;
  const rows = items.filter(
    (it) =>
      (kinds.length === 0 || kinds.includes(it.kind)) &&
      (plan.label_keywords.length === 0 || has(`${it.label} ${it.party}`, plan.label_keywords)) &&
      !has(`${it.label} ${it.party}`, plan.exclude_keywords) &&
      (side === null || (side === "losses" ? it.amount < 0 : it.amount > 0)),
  );

  if (!rows.length) {
    return {
      answer:
        "I couldn't find figures in this document that match that question. " +
        `It contains: ${[...new Set(items.map((i) => i.kind))].join(", ") || "no figures"}. Try rephrasing, or ask about one of those.`,
      meta: { sources: [], found: false },
    };
  }

  const amounts = rows.map((r) => r.amount);
  const gross = amounts.reduce((a, b) => a + b, 0);
  // For losses, "biggest" means the most negative figure, "smallest" the one closest to zero.
  const op = side === "losses" && (op0 === "max" || op0 === "min") ? (op0 === "max" ? "min" : "max") : op0;
  // Deductions (charges, taxes...) are always subtracted as positive amounts.
  const deductKinds = op === "sum" ? plan.subtract_kinds.filter((k) => !kinds.includes(k) && k !== "subtotal" && k !== "total") : [];
  const deductRows = items.filter((it) => deductKinds.includes(it.kind));
  const deducted = deductRows.reduce((a, b) => a + Math.abs(b.amount), 0);
  const sum = gross - deducted;
  const value =
    op === "count" ? rows.length
    : op === "average" ? sum / rows.length
    : op === "max" ? Math.max(...amounts)
    : op === "min" ? Math.min(...amounts)
    : sum;
  const warning = coverageWarning(docId, kinds, plan.label_keywords.length > 0);
  const calc: Calc = {
    operation: op,
    value: round2(value),
    count: rows.length,
    gains: round2(amounts.filter((a) => a > 0).reduce((a, b) => a + b, 0)),
    losses: round2(amounts.filter((a) => a < 0).reduce((a, b) => a + b, 0)),
    kinds,
    keywords: plan.label_keywords,
    ...(side ? { scope: `${flow ?? side} only` } : {}),
    ...(warning ? { warning } : {}),
    ...(deductRows.length ? { gross: round2(gross), deducted: round2(deducted), deductedKinds: deductKinds } : {}),
  };
  const sources = [...new Set([...rows, ...deductRows].map((r) => r.page_no))].sort((a, b) => a - b);

  // Totals by kind across the whole document, so the answer can mention charges/taxes alongside.
  const kindTotals = new Map<string, { sum: number; n: number }>();
  for (const it of items) {
    const t = kindTotals.get(it.kind) ?? { sum: 0, n: 0 };
    t.sum += it.amount;
    t.n += 1;
    kindTotals.set(it.kind, t);
  }
  const extra: string[] = [...kindTotals]
    .filter(([k]) => k !== "subtotal" && k !== "total")
    .map(([k, t]) => `- all ${k} rows: ${t.n} rows, sum ${inr(round2(t.sum))}`);
  const stated = items
    .filter((i) => i.kind === "total")
    .slice(0, 12)
    .map((i) => `- "${i.label}" = ${inr(i.amount)} (p. ${i.page_no})`);
  const sample = rows
    .slice(0, 40)
    .map((r) => `- p. ${r.page_no}: ${r.label}${r.date ? ` (${r.date})` : ""} = ${inr(r.amount)}`);

  const answer = await chat([
    {
      role: "system",
      content: `You answer a question about a document. The arithmetic has ALREADY been done by code and is correct.
Rules:
- Use the computed figures exactly as given. Never add, subtract or recompute numbers yourself.
- Lead with the direct answer in one sentence, then up to 3 short supporting points.
- Write amounts in Indian format with ₹ when they are money.
- Cite pages like [p. 3] or [pp. 2-7].
- If a "stated total" printed in the document claims to cover the same thing and differs from the computed figure, point out the discrepancy for human review. Page subtotals are not discrepancies.
- If the question can't be answered from what is given, say so plainly.`,
    },
    {
      role: "user",
      content: `Question: ${question}

COMPUTED (by code): ${side ? `${op0 === "max" ? "biggest" : op0 === "min" ? "smallest" : op0} of the ${side} (${side} only, ` + `rows ${side === "losses" ? "below" : "above"} zero)` : op} over ${rows.length} rows of kind [${kinds.join(", ") || "all"}]${
        plan.label_keywords.length ? ` with labels containing [${plan.label_keywords.join(", ")}]` : ""
      }${
        deductRows.length
          ? ` = gross ${inr(round2(gross))}, minus ${inr(round2(deducted))} of [${deductKinds.join(", ")}] (${deductRows.length} rows) = NET ${inr(calc.value)}`
          : ` = ${inr(calc.value)}`
      }
- the rows themselves: positive (gains) ${inr(calc.gains)}; negative (losses) ${inr(calc.losses)}
- pages: ${sources.join(", ")}

Other totals in the document (also computed by code):
${extra.join("\n")}

Totals printed in the document:
${stated.join("\n") || "- none"}
${warning ? `\nCAVEAT (must be mentioned in the answer): ${warning}\n` : ""}

Rows used (first 40):
${sample.join("\n")}`,
    },
  ]);
  // The model must quote the code's figure exactly; if it doesn't, use a fixed sentence instead.
  const digits = (s: string) => s.replace(/[^\d]/g, "");
  const quoted = op === "count" ? String(calc.value) : inr(Math.abs(calc.value));
  let text = answer.trim();
  if (!digits(text).includes(digits(quoted))) {
    const sideWord = side === "losses" ? "loss" : side === "gains" ? "gain" : "figure";
    const what =
      op0 === "count" ? `number of ${side ?? "figures"}`
      : op0 === "average" ? `average ${sideWord}`
      : op0 === "max" ? `largest ${sideWord}`
      : op0 === "min" ? `smallest ${sideWord}`
      : side ? `total of the ${side}` : "total";
    text =
      `The ${what} is ${op === "count" ? calc.value.toLocaleString("en-IN") : `₹${inr(side === "losses" ? Math.abs(calc.value) : calc.value)}`}, ` +
      `calculated from ${rows.length} figure${rows.length === 1 ? "" : "s"} on ${sources.length} page${sources.length === 1 ? "" : "s"}` +
      `${deductRows.length ? `, after deducting ₹${inr(round2(deducted))} of ${deductKinds.join(" and ").replaceAll("_", " ")} from ₹${inr(round2(gross))}` : ""}` +
      `${op === "sum" && (calc.gains || calc.losses) ? ` (gains ₹${inr(calc.gains)}, losses ₹${inr(calc.losses)})` : ""}.`;
  }
  return { answer: text, meta: { sources, calc, found: true } };
}

// --------------------------------------------------------------------- lookup

const STOP = new Set(
  "the a an of to in on for and or is are was were what who which when where how much many does did do this that with from by at as it its be me my our your their please tell give show find list document file".split(
    " ",
  ),
);

async function lookup(
  docId: number,
  question: string,
  plan: Plan,
  facts: { page_no: number; field: string; value: string }[],
): Promise<Answer> {
  const terms = [
    ...new Set(
      [...plan.search_terms, ...question.split(/[^\p{L}\p{N}]+/u)]
        .flatMap((t) => t.toLowerCase().split(/\s+/))
        .filter((t) => t.length > 2 && !STOP.has(t)),
    ),
  ];
  const pages = db()
    .prepare("SELECT page_no, text FROM doc_pages WHERE doc_id = ? ORDER BY page_no")
    .all(docId) as { page_no: number; text: string }[];

  const scored = pages
    .map((p) => {
      const lower = p.text.toLowerCase();
      const score = terms.reduce((s, t) => s + (lower.includes(t) ? 1 + Math.min(5, lower.split(t).length - 2) * 0.2 : 0), 0);
      return { ...p, score };
    })
    .filter((p) => p.score > 0)
    .sort((a, b) => b.score - a.score || a.page_no - b.page_no)
    .slice(0, 3);

  const matchingFacts = facts.filter((f) => terms.some((t) => `${f.field} ${f.value}`.toLowerCase().includes(t)));
  const shownFacts = (matchingFacts.length ? matchingFacts : facts.length <= 40 ? facts : []).slice(0, 40);

  if (!scored.length && !matchingFacts.length) {
    return {
      answer: "I couldn't find that in this document. None of its pages mention those terms.",
      meta: { sources: [], found: false },
    };
  }

  const context = scored.map((p) => `=== PAGE ${p.page_no} ===\n${p.text.slice(0, 7000)}`).join("\n\n");
  const factLines = shownFacts.map((f) => `- p. ${f.page_no}: ${f.field}: ${f.value}`).join("\n");
  const answer = await chat([
    {
      role: "system",
      content: `You answer a question using ONLY the document pages and facts provided.
- Lead with the direct answer, then brief supporting detail if useful.
- Cite the page for every fact, like [p. 4].
- If the pages don't contain the answer, reply exactly: "I couldn't find that in this document." Do not guess or use outside knowledge.
- If two pages disagree, show both values with their pages and say which needs checking.
- Don't do arithmetic across many figures; say the user can ask for a total instead.`,
    },
    {
      role: "user",
      content: `Question: ${question}\n\nFacts extracted from the document:\n${factLines || "- none"}\n\n${context}`,
    },
  ]);
  const text = answer.trim();
  const found = !/couldn't find that in this document/i.test(text);
  const cited = [...text.matchAll(/pp?\.\s*(\d+)(?:\s*[-–]\s*(\d+))?/g)].flatMap((m) => {
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    return Array.from({ length: Math.max(0, Math.min(b - a, 50)) + 1 }, (_, i) => a + i);
  });
  const valid = new Set(pages.map((p) => p.page_no));
  const sources = found
    ? [...new Set(cited.filter((n) => valid.has(n)).concat(cited.length ? [] : scored.map((p) => p.page_no)))].sort((a, b) => a - b)
    : [];
  return { answer: text, meta: { sources, found } };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

const ROW_KINDS = ["line_item", "profit_loss", "income", "expense"];

/**
 * Warns when a whole-document calculation may be incomplete: row-type figures of
 * another kind that weren't counted (the model labelled some rows differently),
 * or pages that couldn't be read at all.
 */
function coverageWarning(docId: number, kinds: string[], filtered: boolean): string {
  const notes: string[] = [];
  if (!filtered && kinds.some((k) => ROW_KINDS.includes(k))) {
    const others = db()
      .prepare(
        `SELECT kind, COUNT(*) AS n, GROUP_CONCAT(DISTINCT page_no) AS pages FROM doc_items
         WHERE doc_id = ? AND kind IN ('line_item','profit_loss','income','expense') GROUP BY kind`,
      )
      .all(docId) as { kind: string; n: number; pages: string }[];
    for (const o of others.filter((o) => !kinds.includes(o.kind))) {
      notes.push(`${o.n} ${o.kind.replace("_", " ")} figure${o.n === 1 ? "" : "s"} on p. ${o.pages} ${o.n === 1 ? "was" : "were"} not counted`);
    }
  }
  const failed = db()
    .prepare("SELECT GROUP_CONCAT(page_no) AS pages, COUNT(*) AS n FROM doc_pages WHERE doc_id = ? AND status = 'failed'")
    .get(docId) as { pages: string | null; n: number };
  if (failed.n) notes.push(`p. ${failed.pages} couldn't be read, so ${failed.n === 1 ? "its" : "their"} figures are missing`);
  return notes.length ? `Check before relying on this: ${notes.join("; ")}.` : "";
}
