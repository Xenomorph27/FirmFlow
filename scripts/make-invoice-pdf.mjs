// Builds public/samples/invoice-apex-small.pdf: a sample one-page GST tax invoice with known totals.
import fs from "node:fs";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const items = [
  ["Freight charges - Mumbai to Bengaluru", 1, 18500],
  ["Loading and unloading", 2, 1250],
  ["Warehouse storage (7 days)", 1, 4200],
  ["Insurance handling fee", 1, 950],
];
const fmt = (n) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const doc = await PDFDocument.create();
// Fixed dates, so every run gives the same bytes (the app recognises its sample files by their SHA-256).
doc.setCreationDate(new Date("2026-10-02T00:00:00Z"));
doc.setModificationDate(new Date("2026-10-02T00:00:00Z"));
const f = await doc.embedFont(StandardFonts.Helvetica);
const b = await doc.embedFont(StandardFonts.HelveticaBold);
const page = doc.addPage([595, 842]);
const t = (s, x, y, font = f, size = 10) => page.drawText(s, { x, y, size, font, color: rgb(0.1, 0.12, 0.18) });

t("TAX INVOICE", 40, 790, b, 16);
t("Apex Logistics Ltd", 40, 765, b);
t("GSTIN: 29AABCA1234F1Z5   PAN: AABCA1234F", 40, 750);
t("Address: 14 Industrial Estate, Peenya, Bengaluru 560058", 40, 735);
t("Invoice No: APX/2026/0417   Invoice Date: 12-Nov-2026   Due Date: 12-Dec-2026", 40, 712);
t("Bill to: Zenith Supplies, GSTIN 27AAACZ9876B1Z2, Andheri East, Mumbai 400069", 40, 697);

t("Description", 40, 665, b); t("Qty", 330, 665, b); t("Rate", 380, 665, b); t("Amount", 480, 665, b);
let y = 645, sub = 0;
for (const [d, q, r] of items) {
  const amt = q * r; sub += amt;
  t(d, 40, y); t(String(q), 330, y); t(fmt(r), 380, y); t(fmt(amt), 480, y);
  y -= 18;
}
const igst = Math.round(sub * 0.18 * 100) / 100;
const total = sub + igst;
y -= 10;
t(`Subtotal: ${fmt(sub)}`, 380, y, b); y -= 16;
t(`IGST @ 18%: ${fmt(igst)}`, 380, y); y -= 16;
t(`Grand Total: ${fmt(total)}`, 380, y, b, 11); y -= 30;
t("Bank: HDFC Bank, A/c 50200012345678, IFSC HDFC0001234", 40, y); y -= 15;
t("Authorised signatory: Rakesh Menon, Director", 40, y);

fs.writeFileSync(new URL("../public/samples/invoice-apex-small.pdf", import.meta.url), await doc.save());
console.log({ subtotal: sub, igst, grand_total: total, line_items: items.length });
