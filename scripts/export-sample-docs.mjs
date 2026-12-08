// Writes lib/sample-docs.json: what the local model read from each sample file (page text, figures, facts),
// so every copy of FirmFlow, the hosted demo included, can start with the samples already read.
//
// 1. npm run samples                      (builds public/samples)
// 2. upload each sample in FirmFlow on a PC with the local model, wait until each shows Ready,
//    and check the answers against public/samples/<name>.expected.json
// 3. node scripts/export-sample-docs.mjs  (reads ../FirmFlow-data, or FIRMFLOW_DATA_DIR)
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const root = path.resolve(import.meta.dirname, "..");
const dataDir = process.env.FIRMFLOW_DATA_DIR || path.resolve(root, "..", "FirmFlow-data");
const conn = new DatabaseSync(path.join(dataDir, "firmflow.db"), { readOnly: true });
const samplesDir = path.join(root, "public", "samples");
const files = fs.readdirSync(samplesDir).filter((f) => !f.endsWith(".json")).sort();

const out = [];
let missing = 0;
for (const file of files) {
  const doc = conn
    .prepare(
      `SELECT d.id, d.kind FROM documents d WHERE d.filename = ? AND d.status = 'ready'
         AND NOT EXISTS (SELECT 1 FROM doc_pages p WHERE p.doc_id = d.id AND p.status <> 'done')
       ORDER BY d.created_at DESC LIMIT 1`,
    )
    .get(file);
  if (!doc) {
    console.error(`  ${file}: no fully read copy in ${dataDir}; upload it there first`);
    missing++;
    continue;
  }
  const pages = conn.prepare("SELECT page_no, text, method FROM doc_pages WHERE doc_id = ? ORDER BY page_no").all(doc.id);
  const items = conn.prepare("SELECT page_no, kind, label, amount, date, party FROM doc_items WHERE doc_id = ? ORDER BY page_no, id").all(doc.id);
  const facts = conn.prepare("SELECT page_no, field, value FROM doc_facts WHERE doc_id = ? ORDER BY page_no, rowid").all(doc.id);
  const sha256 = createHash("sha256").update(fs.readFileSync(path.join(samplesDir, file))).digest("hex");
  out.push({
    file,
    sha256,
    kind: doc.kind,
    pages: pages.map((p) => ({
      text: p.text,
      method: p.method,
      items: items.filter((i) => i.page_no === p.page_no).map((i) => [i.kind, i.label, i.amount, i.date, i.party]),
      facts: facts.filter((f) => f.page_no === p.page_no).map((f) => [f.field, f.value]),
    })),
  });
  const byKind = {};
  for (const i of items) byKind[i.kind] = Math.round(((byKind[i.kind] ?? 0) + i.amount) * 100) / 100;
  console.log(`  ${file}: ${pages.length} page(s), ${items.length} figures, ${facts.length} facts`, byKind);
}
fs.writeFileSync(path.join(root, "lib", "sample-docs.json"), JSON.stringify(out) + "\n");
console.log(`Wrote lib/sample-docs.json (${out.length} of ${files.length} samples)`);
if (missing) process.exitCode = 1;
