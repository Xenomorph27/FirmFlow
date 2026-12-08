// Builds public/samples/trading-statement-fy26.pdf: a sample 20-page equity P&L
// statement with a known overall result, for testing the document assistant.
// Run: npm run sample
import fs from "node:fs";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const PAGES = 20;
const ROWS = 12;
const scripts = ["TATASTEEL", "INFY", "HDFCBANK", "ITC", "RELIANCE", "TCS", "SBIN", "AXISBANK", "WIPRO", "LT", "MARUTI", "SUNPHARMA"];

// Deterministic pseudo-random numbers, so the expected totals never change.
let seed = 42;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

const fmt = (n) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const doc = await PDFDocument.create();
// Fixed dates, so every run gives the same bytes (the app recognises its sample files by their SHA-256).
doc.setCreationDate(new Date("2026-10-02T00:00:00Z"));
doc.setModificationDate(new Date("2026-10-02T00:00:00Z"));
const font = await doc.embedFont(StandardFonts.Helvetica);
const bold = await doc.embedFont(StandardFonts.HelveticaBold);

let totalPL = 0;
let totalCharges = 0;
let gains = 0;
let losses = 0;
let rows = 0;

for (let p = 1; p <= PAGES; p++) {
  const page = doc.addPage([595, 842]);
  const text = (s, x, y, f = font, size = 9) => page.drawText(s, { x, y, size, font: f, color: rgb(0.1, 0.12, 0.18) });
  text("NORTHWIND SECURITIES LTD  -  CAPITAL GAINS / P&L STATEMENT  FY 2025-26", 40, 800, bold, 10);
  text(`Client: Sharma Family Trust   PAN: AAATS1234Q   Page ${p} of ${PAGES}`, 40, 784);
  const headers = ["Date", "Script", "Qty", "Buy Value", "Sell Value", "Net P/L"];
  const xs = [40, 110, 200, 250, 340, 440];
  headers.forEach((h, i) => text(h, xs[i], 756, bold));

  let pagePL = 0;
  for (let r = 0; r < ROWS; r++) {
    const qty = 5 + Math.floor(rand() * 400);
    const buy = Math.round((200 + rand() * 3800) * qty);
    const pl = Math.round((rand() - 0.47) * buy * 0.06 * 100) / 100;
    const sell = Math.round((buy + pl) * 100) / 100;
    const day = String(1 + ((p * ROWS + r) % 28)).padStart(2, "0");
    const month = ["Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"][Math.floor((p - 1) * 12 / PAGES)];
    const y = 738 - r * 18;
    [`${day}-${month}`, scripts[(p + r) % scripts.length], String(qty), fmt(buy), fmt(sell), fmt(pl)].forEach((v, i) => text(v, xs[i], y));
    pagePL += pl;
    rows++;
    if (pl >= 0) gains += pl;
    else losses += pl;
  }
  const charges = Math.round((150 + rand() * 450) * 100) / 100;
  totalPL += pagePL;
  totalCharges += charges;
  const y0 = 738 - ROWS * 18 - 10;
  text(`Brokerage, STT and exchange charges on this page: ${fmt(charges)}`, 40, y0);
  text(`Page subtotal of Net P/L: ${fmt(Math.round(pagePL * 100) / 100)}`, 40, y0 - 16, bold);
  if (p === PAGES) {
    text("Statement summary is not printed; compute from the rows above.", 40, y0 - 40);
  }
}

const r2 = (n) => Math.round(n * 100) / 100;
fs.mkdirSync(new URL("../public/samples/", import.meta.url), { recursive: true });
fs.writeFileSync(new URL("../public/samples/trading-statement-fy26.pdf", import.meta.url), await doc.save());
const expected = {
  file: "public/samples/trading-statement-fy26.pdf",
  pages: PAGES,
  trade_rows: rows,
  total_net_pl: r2(totalPL),
  total_gains: r2(gains),
  total_losses: r2(losses),
  total_charges: r2(totalCharges),
  net_after_charges: r2(totalPL - totalCharges),
};
fs.writeFileSync(new URL("../public/samples/trading-statement-fy26.expected.json", import.meta.url), JSON.stringify(expected, null, 2) + "\n");
console.log(expected);
