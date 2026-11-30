import "server-only";

/**
 * Turns an uploaded file into "pages" of plain text.
 *  - PDF: one page per PDF page (digital PDFs only; scans have no text layer)
 *  - Excel: one page per sheet, long sheets split every 60 rows
 *  - Word, CSV, text: split into ~3,500-character sections
 */
export type Parsed = { kind: string; pages: string[] };

export class UnsupportedFile extends Error {}

const SECTION_CHARS = 3500;
const ROWS_PER_PAGE = 60;

export async function parseFile(bytes: Buffer, filename: string): Promise<Parsed> {
  const ext = filename.toLowerCase().split(".").pop() ?? "";
  switch (ext) {
    case "pdf":
      return { kind: "pdf", pages: await parsePdf(bytes) };
    case "xlsx":
      return { kind: "excel", pages: await parseXlsx(bytes) };
    case "docx": {
      const mammoth = await import("mammoth");
      const { value } = await mammoth.extractRawText({ buffer: bytes });
      return { kind: "word", pages: splitText(value) };
    }
    case "csv":
      return { kind: "csv", pages: splitLines(csvToTabs(bytes.toString("utf8")), ROWS_PER_PAGE) };
    case "txt":
    case "md":
      return { kind: "text", pages: splitText(bytes.toString("utf8")) };
    default:
      throw new UnsupportedFile("Supported files: PDF, Excel (.xlsx), Word (.docx), CSV and text.");
  }
}

async function parsePdf(bytes: Buffer): Promise<string[]> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  let pdf;
  try {
    pdf = await getDocumentProxy(new Uint8Array(bytes));
  } catch {
    throw new UnsupportedFile("This PDF couldn't be opened. It may be damaged or password-protected.");
  }
  const { text } = await extractText(pdf, { mergePages: false });
  const pages = (text as string[]).map((t) => t.replace(/[ \t]+\n/g, "\n").trim());
  const chars = pages.reduce((n, p) => n + p.replace(/\s/g, "").length, 0);
  // Fewer than ~20 readable characters per page on average means there's no text layer.
  if (chars / Math.max(1, pages.length) < 20) {
    throw new UnsupportedFile(
      "This looks like a scanned PDF (no readable text layer). Scans aren't supported yet; upload a digital PDF or an Excel/CSV export.",
    );
  }
  return pages;
}

async function parseXlsx(bytes: Buffer): Promise<string[]> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes as unknown as ArrayBuffer);
  const pages: string[] = [];
  wb.eachSheet((sheet) => {
    const rows: string[] = [];
    sheet.eachRow({ includeEmpty: false }, (row) => {
      const cells = (row.values as unknown[]).slice(1).map(cellText);
      if (cells.some((c) => c !== "")) rows.push(cells.join("\t"));
    });
    for (let i = 0; i < rows.length; i += ROWS_PER_PAGE) {
      const part = rows.length > ROWS_PER_PAGE ? ` (rows ${i + 1}-${Math.min(i + ROWS_PER_PAGE, rows.length)})` : "";
      pages.push(`Sheet: ${sheet.name}${part}\n${rows.slice(i, i + ROWS_PER_PAGE).join("\n")}`);
    }
  });
  if (!pages.length) throw new UnsupportedFile("This workbook has no data.");
  return pages;
}

function cellText(v: unknown): string {
  if (v == null) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    const o = v as { result?: unknown; text?: string; richText?: { text: string }[] };
    if (o.result !== undefined) return cellText(o.result);
    if (o.richText) return o.richText.map((r) => r.text).join("");
    if (o.text) return o.text;
    return "";
  }
  return String(v);
}

/** CSV rows to tab-separated cells (handles quoted fields), so numbers stand alone like Excel cells. */
function csvToTabs(text: string): string {
  return text
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => {
      const cells: string[] = [];
      let cur = "";
      let quoted = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          if (quoted && line[i + 1] === '"') {
            cur += '"';
            i++;
          } else quoted = !quoted;
        } else if (ch === "," && !quoted) {
          cells.push(cur.trim());
          cur = "";
        } else cur += ch;
      }
      cells.push(cur.trim());
      return cells.join("\t");
    })
    .join("\n");
}

function splitText(text: string): string[] {
  const paras = text.replace(/\r/g, "").split(/\n{2,}/);
  const pages: string[] = [];
  let cur = "";
  for (const p of paras) {
    if (cur && cur.length + p.length > SECTION_CHARS) {
      pages.push(cur.trim());
      cur = "";
    }
    cur += p + "\n\n";
  }
  if (cur.trim()) pages.push(cur.trim());
  if (!pages.length) throw new UnsupportedFile("This file has no readable text.");
  return pages;
}

function splitLines(text: string, perPage: number): string[] {
  const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim());
  if (!lines.length) throw new UnsupportedFile("This file has no data.");
  const header = lines[0];
  const pages: string[] = [];
  for (let i = 1; i < lines.length; i += perPage) pages.push([header, ...lines.slice(i, i + perPage)].join("\n"));
  return pages.length ? pages : [header];
}
