// Builds public/samples/sales-register-5pages.pdf: a sample 5-page sales register with known answers.
import fs from "node:fs";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const PAGES = 5, ROWS = 10;
const customers = ["Kapoor Traders", "Shree Ganesh Stores", "Metro Corp", "Blue Lotus Cafe", "Iyer and Sons"];
const items = ["Basmati rice 25kg", "Sunflower oil 15L", "Toor dal 30kg", "Sugar 50kg", "Tea leaves 10kg"];
let seed = 7;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const fmt = (n) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const doc = await PDFDocument.create();
// Fixed dates, so every run gives the same bytes (the app recognises its sample files by their SHA-256).
doc.setCreationDate(new Date("2026-10-02T00:00:00Z"));
doc.setModificationDate(new Date("2026-10-02T00:00:00Z"));
const f = await doc.embedFont(StandardFonts.Helvetica);
const b = await doc.embedFont(StandardFonts.HelveticaBold);
let grand = 0, bills = 0, biggest = { amount: 0 }, byCustomer = {};

for (let p = 1; p <= PAGES; p++) {
  const page = doc.addPage([595, 842]);
  const t = (s, x, y, font = f, size = 9) => page.drawText(s, { x, y, size, font, color: rgb(0.1, 0.12, 0.18) });
  t("ANNAPURNA WHOLESALE PVT LTD - SALES REGISTER, OCTOBER 2026", 40, 800, b, 10);
  t(`GSTIN: 27AAKCA5566R1Z3   Branch: Pune   Page ${p} of ${PAGES}`, 40, 784);
  const xs = [40, 95, 160, 375, 415, 485];
  ["Date", "Bill No", "Customer / Item", "Qty", "Rate", "Amount"].forEach((h, i) => t(h, xs[i], 756, b));
  let pageTotal = 0;
  for (let r = 0; r < ROWS; r++) {
    const qty = 2 + Math.floor(rand() * 40);
    const rate = Math.round(800 + rand() * 4200);
    const amount = qty * rate;
    const cust = customers[Math.floor(rand() * customers.length)];
    const item = items[Math.floor(rand() * items.length)];
    const day = String(1 + ((p - 1) * ROWS + r) % 30).padStart(2, "0");
    const y = 738 - r * 18;
    [`${day}-Oct`, `AW${1000 + (p - 1) * ROWS + r}`, `${cust} - ${item}`, String(qty), fmt(rate), fmt(amount)].forEach((v, i) => t(v, xs[i], y));
    pageTotal += amount; grand += amount; bills++;
    byCustomer[cust] = (byCustomer[cust] ?? 0) + amount;
    if (amount > biggest.amount) biggest = { amount, bill: `AW${1000 + (p - 1) * ROWS + r}`, customer: cust };
  }
  t(`Page total of sales: ${fmt(pageTotal)}`, 40, 738 - ROWS * 18 - 10, b);
  if (p === PAGES) {
    t(`Grand total of sales for October 2026: ${fmt(grand)}`, 40, 738 - ROWS * 18 - 40, b, 10);
    t("Prepared by: Sunita Rao (Accounts)   Checked by: Vikram Joshi, CFO", 40, 738 - ROWS * 18 - 58);
  }
}
fs.writeFileSync(new URL("../public/samples/sales-register-5pages.pdf", import.meta.url), await doc.save());
const answers = { pages: PAGES, bills, total_sales: grand, biggest_bill: biggest, sales_by_customer: byCustomer };
fs.writeFileSync(new URL("../public/samples/sales-register-5pages.expected.json", import.meta.url), JSON.stringify(answers, null, 2) + "\n");
console.log(JSON.stringify(answers, null, 1));
