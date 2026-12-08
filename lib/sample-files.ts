/**
 * Sample files for demos and testing. The files live in public/samples (built by `npm run samples`, all made up),
 * so anyone can download them or use one with a click next to any upload.
 *
 * Every copy of FirmFlow starts with these already read and attached where they belong (lib/samples.ts),
 * and the expected answers are in public/samples/<name>.expected.json.
 */
export type SampleFile = {
  file: string;
  title: string;
  format: "PDF" | "Excel" | "CSV" | "Word" | "Text";
  /** Questions with known answers, offered as suggestions. */
  questions: string[];
  /** Where the pre-loaded copy is attached: an engagement or ticket, matched by the start of its title. */
  attach: { engagement?: string; ticket?: string };
};

export const SAMPLE_FILES: SampleFile[] = [
  {
    file: "trading-statement-fy26.pdf",
    title: "Share trading P&L statement, FY 2025-26 (20 pages)",
    format: "PDF",
    questions: ["What is the total gain or loss?", "What are the total charges?"],
    attach: { ticket: "Capital gain/loss on FY 2025-26 share portfolio" },
  },
  {
    file: "sales-register-5pages.pdf",
    title: "Sales register, October 2026 (5 pages)",
    format: "PDF",
    questions: ["What are the total sales?", "Which is the biggest bill?"],
    attach: { engagement: "Tax audit FY 2025-26" },
  },
  {
    file: "invoice-apex-small.pdf",
    title: "GST tax invoice from Apex Logistics",
    format: "PDF",
    questions: ["What is the invoice total?", "How much GST is charged?"],
    attach: { engagement: "GST annual return FY 2025-26" },
  },
  {
    file: "purchase-register-q2.xlsx",
    title: "Purchase register, July to September 2026",
    format: "Excel",
    questions: ["What is the total of all purchase invoices?", "Which is the biggest purchase invoice?", "How many purchase invoices are there?"],
    attach: { ticket: "Reply working for GST notice (ASMT-10)" },
  },
  {
    file: "bank-statement-oct26.csv",
    title: "Bank statement, October 2026",
    format: "CSV",
    questions: ["What are the total deposits?", "What are the total withdrawals?", "How much GST was paid?"],
    attach: { engagement: "Statutory audit support" },
  },
  {
    file: "engagement-letter-metro.docx",
    title: "Engagement letter for Metro Corp's ROC filing",
    format: "Word",
    questions: ["What is the professional fee?", "When is MGT-7 due?"],
    attach: { engagement: "ROC annual filing" },
  },
  {
    file: "client-call-notes.txt",
    title: "Notes from a client call with Apex Logistics",
    format: "Text",
    questions: ["What is the ITC difference?", "What is the filing target date?"],
    attach: { engagement: "GST annual return FY 2025-26" },
  },
];

export const sampleUrl = (file: string) => `/samples/${file}`;
