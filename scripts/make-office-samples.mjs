// Builds the non-PDF sample files in public/samples, each with its known answers:
//   bank-statement-oct26.csv      a month of a current account (CSV)
//   purchase-register-q2.xlsx     a GST purchase register, July-September 2026 (Excel)
//   engagement-letter-metro.docx  an engagement letter for the ROC filing (Word)
//   client-call-notes.txt         notes from a client call (plain text)
// All names and numbers are made up. Run: npm run samples
import fs from "node:fs";
import ExcelJS from "exceljs";
import JSZip from "jszip";

const out = (name) => new URL(`../public/samples/${name}`, import.meta.url);
fs.mkdirSync(out(""), { recursive: true });
const writeJson = (name, data) => fs.writeFileSync(out(name), JSON.stringify(data, null, 2) + "\n");
const r2 = (n) => Math.round(n * 100) / 100;

// Deterministic pseudo-random numbers, so the expected answers never change.
let seed = 7;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rand() * a.length)];

// Rebuilds a zip (xlsx/docx) with fixed timestamps and no folder entries, so every run gives the same bytes:
// the app recognises its own sample files by their SHA-256.
const FIXED_DATE = new Date("2026-10-02T00:00:00Z");
async function stableZip(buffer) {
  const src = await JSZip.loadAsync(buffer);
  const zip = new JSZip();
  for (const name of Object.keys(src.files).sort()) {
    const f = src.files[name];
    if (!f.dir) zip.file(name, await f.async("nodebuffer"), { date: FIXED_DATE, createFolders: false });
  }
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

// ------------------------------------------------------------------ bank statement (CSV)
{
  // Customers pay in; suppliers, fuel and the monthly dues go out. Salary, GST and TDS once each.
  const customers = ["NEFT-METRO CORP", "RTGS-IYER AND SONS", "IMPS-BLUE LOTUS CAFE", "CHQ DEP-KAPOOR TRADERS"];
  const vendors = ["NEFT-ORIENT PACKAGING", "RTGS-SHAKTI STEEL TRADERS", "UPI-BHARAT PETROLEUM"];
  const fixed = { 7: ["TDS PAYMENT CHALLAN 281", 18650], 20: ["GST PAYMENT CPIN 2610", 64320], 30: ["NEFT-SALARY OCT 2026", 186400] };
  let balance = 485000;
  const rows = [["Date", "Narration", "Ref No", "Withdrawal (Dr)", "Deposit (Cr)", "Closing Balance"]];
  let dr = 0;
  let cr = 0;
  let gst = 0;
  let biggest = { amount: 0, narration: "" };
  let n = 0;
  const post = (day, narration, side, amount) => {
    amount = r2(amount);
    if (side === "w") {
      dr += amount;
      balance -= amount;
      if (narration.startsWith("GST")) gst += amount;
      if (amount > biggest.amount) biggest = { amount, narration };
    } else {
      cr += amount;
      balance += amount;
    }
    n++;
    const date = `${String(day).padStart(2, "0")}/10/2026`;
    rows.push([date, narration, `REF${String(260000 + n * 37)}`, side === "w" ? amount.toFixed(2) : "", side === "d" ? amount.toFixed(2) : "", r2(balance).toFixed(2)]);
  };
  for (let day = 1; day <= 31; day++) {
    if (rand() < 0.45) post(day, pick(customers), "d", 40000 + Math.floor(rand() * 16000) * 10);
    if (rand() < 0.4) post(day, pick(vendors), "w", 3000 + Math.floor(rand() * 6000) * 10 + Math.floor(rand() * 100) / 100);
    if (fixed[day]) post(day, fixed[day][0], "w", fixed[day][1]);
  }
  const header = [
    "ZENITH SUPPLIES - CURRENT ACCOUNT STATEMENT",
    "Bank: Union Commercial Bank, Andheri East branch   Account: XXXXXX4821",
    "Period: 01/10/2026 to 31/10/2026   Opening balance: 485000.00",
    "",
  ];
  const csv = (r) => r.map((c) => (/[",]/.test(c) ? `"${String(c).replace(/"/g, '""')}"` : c)).join(",");
  fs.writeFileSync(out("bank-statement-oct26.csv"), header.join("\n") + rows.map(csv).join("\n") + "\n");
  writeJson("bank-statement-oct26.expected.json", {
    transactions: n,
    opening_balance: 485000,
    total_withdrawals: r2(dr),
    total_deposits: r2(cr),
    closing_balance: r2(balance),
    gst_paid: r2(gst),
    biggest_withdrawal: biggest,
  });
}

// ------------------------------------------------------------------ purchase register (Excel)
{
  const suppliers = [
    ["Orient Packaging Pvt Ltd", "27AACCO4417K1Z2", "intra"],
    ["Shakti Steel Traders", "27ABEFS2210M1ZQ", "intra"],
    ["Deccan Tyres and Spares", "29AAGFD7781B1Z9", "inter"],
    ["Coastal Fuel Services", "24AAICC5523N1Z4", "inter"],
    ["Prime Office Supplies", "27AAKFP9083H1ZX", "intra"],
  ];
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Purchases Q2");
  ws.addRow(["APEX LOGISTICS LTD - PURCHASE REGISTER, JULY TO SEPTEMBER 2026"]);
  ws.addRow(["GSTIN 27AABCA1234F1Z5"]);
  ws.addRow([]);
  ws.addRow(["Invoice No", "Date", "Supplier", "Supplier GSTIN", "Taxable Value", "CGST", "SGST", "IGST", "Invoice Total"]);
  let taxable = 0;
  let cgst = 0;
  let sgst = 0;
  let igst = 0;
  const bySupplier = {};
  let biggest = { invoice: "", total: 0 };
  for (let i = 1; i <= 30; i++) {
    const [name, gstin, type] = pick(suppliers);
    const value = 5000 + Math.floor(rand() * 900) * 100;
    const c = type === "intra" ? r2(value * 0.09) : 0;
    const s = c;
    const ig = type === "inter" ? r2(value * 0.18) : 0;
    const month = 7 + Math.floor((i - 1) / 10);
    const day = 1 + ((i * 3) % 28);
    const total = r2(value + c + s + ig);
    if (total > biggest.total) biggest = { invoice: `PI/${2600 + i}`, total };
    ws.addRow([`PI/${2600 + i}`, `${String(day).padStart(2, "0")}-${String(month).padStart(2, "0")}-2026`, name, gstin, value, c, s, ig, r2(value + c + s + ig)]);
    taxable += value;
    cgst += c;
    sgst += s;
    igst += ig;
    bySupplier[name] = r2((bySupplier[name] ?? 0) + value);
  }
  ws.addRow([]);
  ws.addRow(["Total", "", "", "", r2(taxable), r2(cgst), r2(sgst), r2(igst), r2(taxable + cgst + sgst + igst)]);
  ws.columns.forEach((col, i) => (col.width = [12, 12, 28, 18, 14, 12, 12, 12, 14][i]));
  wb.creator = "FirmFlow sample";
  wb.created = wb.modified = FIXED_DATE;
  fs.writeFileSync(out("purchase-register-q2.xlsx"), await stableZip(await wb.xlsx.writeBuffer()));
  writeJson("purchase-register-q2.expected.json", {
    invoices: 30,
    total_of_all_invoices: r2(taxable + cgst + sgst + igst),
    biggest_invoice: biggest,
    total_taxable_value: r2(taxable),
    cgst: r2(cgst),
    sgst: r2(sgst),
    igst: r2(igst),
    total_itc: r2(cgst + sgst + igst),
    taxable_value_by_supplier: bySupplier,
  });
}

// ------------------------------------------------------------------ engagement letter (Word)
{
  const paragraphs = [
    ["ENGAGEMENT LETTER", true],
    ["Date: 2 October 2026", false],
    ["To: The Board of Directors, Metro Corp Private Limited, 14 Harbour View Road, Fort, Mumbai 400001", false],
    ["CIN: U51909MH2014PTC254410", false],
    ["Subject: Annual ROC filings for the financial year 2025-26", true],
    ["We are pleased to confirm the terms on which we will prepare and file the company's annual returns with the Registrar of Companies for the financial year ended 31 March 2026.", false],
    ["1. Scope of work", true],
    ["(a) Preparation and filing of Form AOC-4 (financial statements) with the audited accounts and directors' report. (b) Preparation and filing of Form MGT-7 (annual return). (c) Certification of both forms by a practising professional.", false],
    ["2. Timelines", true],
    ["The annual general meeting was held on 27 September 2026. Form AOC-4 is due within 30 days of the meeting, by 27 October 2026. Form MGT-7 is due within 60 days of the meeting, by 26 November 2026.", false],
    ["3. Information required from you", true],
    ["Signed audited financial statements, the directors' report, the list of shareholders as on 31 March 2026, and details of any changes in directors during the year. We need these by 12 October 2026.", false],
    ["4. Fees", true],
    ["Our professional fee for this engagement is Rs. 45,000 plus GST at 18%. Government filing fees and any additional fees for late filing are payable by the company at actuals. Fifty percent of the fee is payable on acceptance of this letter and the balance on filing of both forms.", false],
    ["5. Responsibilities", true],
    ["The company's management is responsible for the accuracy of the financial statements and the information provided to us. We will not audit or verify that information.", false],
    ["Please sign and return a copy of this letter to confirm your acceptance of these terms.", false],
    ["For the Firm: Authorised Signatory, Partner", false],
    ["Accepted for Metro Corp Private Limited: Director (DIN 07734512)", false],
  ];
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const body = paragraphs
    .map(([text, bold]) => `<w:p><w:r>${bold ? "<w:rPr><w:b/></w:rPr>" : ""}<w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:p>`)
    .join("");
  const zip = new JSZip();
  const add = (name, xml) => zip.file(name, xml);
  add(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
  );
  add(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
  );
  add(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`,
  );
  fs.writeFileSync(out("engagement-letter-metro.docx"), await stableZip(await zip.generateAsync({ type: "nodebuffer" })));
  writeJson("engagement-letter-metro.expected.json", {
    client: "Metro Corp Private Limited",
    professional_fee: 45000,
    gst_rate: "18%",
    aoc4_due: "27 October 2026",
    mgt7_due: "26 November 2026",
    documents_needed_by: "12 October 2026",
  });
}

// ------------------------------------------------------------------ call notes (text)
{
  const notes = `CLIENT CALL NOTES - Apex Logistics Ltd
Date: 18 November 2026   Duration: 35 minutes
Attendees: Accounts head (client), engagement manager, article assistant

1. GSTR-9 for FY 2025-26
   - Client confirmed the books are closed. Turnover as per books: Rs. 4,82,60,000.
   - Turnover as per GSTR-1 filed: Rs. 4,79,85,000. Difference of Rs. 2,75,000 is two credit notes issued in April 2026 for March sales.
   - ITC as per books Rs. 61,40,500; as per GSTR-2B Rs. 60,92,300. Difference Rs. 48,200 to be traced invoice by invoice.

2. Pending from the client
   - Credit note copies for the two April 2026 notes, by 25 November 2026.
   - Purchase register for Q2 in Excel (already shared on 15 November).
   - Confirmation of the e-way bill count for October.

3. Next steps
   - Draft GSTR-9 reconciliation to be shared by 2 December 2026.
   - Filing target: 15 December 2026, well ahead of the 31 December due date.
`;
  fs.writeFileSync(out("client-call-notes.txt"), notes);
  writeJson("client-call-notes.expected.json", {
    turnover_books: 48260000,
    turnover_gstr1: 47985000,
    itc_difference: 48200,
    reconciliation_draft_by: "2 December 2026",
    filing_target: "15 December 2026",
  });
}

console.log("Wrote the office samples to public/samples");
