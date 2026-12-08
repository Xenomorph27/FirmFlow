import "server-only";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { db, now, plain, plainOne, tx, UPLOAD_DIR } from "./db";
import type { User } from "./auth";
import { badRequest, forbidden, notFound } from "./http";
import { getEngagement, visibleWhere } from "./access";
import { getTicket, ticketVisible } from "./tickets";
import { parseFile, UnsupportedFile } from "./docs/parse";
import { kickIndexer } from "./docs/indexer";
import { localModelHere } from "./ai/provider";
import { insertReadPages, SAMPLE_STORED, sampleForBytes } from "./samples";

export type DocumentRow = {
  id: number;
  engagement_id: number | null;
  engagement_title: string | null;
  ticket_id: number | null;
  ticket_title: string | null;
  owner_id: number;
  owner_name: string;
  filename: string;
  kind: string;
  page_count: number;
  status: "queued" | "indexing" | "ready" | "failed";
  error: string;
  created_at: number;
  pages_done: number;
  pages_failed: number;
  pages_layout: number;
  /** 1 for the built-in sample files (lib/sample-files.ts). */
  sample: number;
};

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

const DOC_SELECT = `
  SELECT d.id, d.engagement_id, e.title AS engagement_title, d.ticket_id, tk.title AS ticket_title, d.owner_id, u.name AS owner_name,
         d.filename, d.kind, d.page_count, d.status, d.error, d.created_at, d.sample,
         (SELECT COUNT(*) FROM doc_pages p WHERE p.doc_id = d.id AND p.status = 'done') AS pages_done,
         (SELECT COUNT(*) FROM doc_pages p WHERE p.doc_id = d.id AND p.status = 'failed') AS pages_failed,
         (SELECT COUNT(*) FROM doc_pages p WHERE p.doc_id = d.id AND p.method = 'layout') AS pages_layout
  FROM documents d
  JOIN users u ON u.id = d.owner_id
  LEFT JOIN engagements e ON e.id = d.engagement_id
  LEFT JOIN tickets tk ON tk.id = d.ticket_id`;

/** A user sees their own personal files, and files on engagements and tickets they can see. */
function docVisible(user: User): { sql: string; args: number[] } {
  const v = visibleWhere(user);
  const k = ticketVisible(user);
  return {
    sql: `((d.engagement_id IS NULL AND d.ticket_id IS NULL AND d.owner_id = ?)
      OR (d.engagement_id IS NOT NULL AND ${v.sql})
      OR (d.ticket_id IS NOT NULL AND EXISTS (SELECT 1 FROM tickets k WHERE k.id = d.ticket_id AND ${k.sql})))`,
    args: [user.id, ...v.args, ...k.args],
  };
}

export function listDocuments(user: User, engagementId?: number, ticketId?: number): DocumentRow[] {
  const v = docVisible(user);
  const extra = engagementId ? " AND d.engagement_id = ?" : ticketId ? " AND d.ticket_id = ?" : "";
  return plain<DocumentRow>(
    db()
      .prepare(`${DOC_SELECT} WHERE ${v.sql}${extra} ORDER BY d.created_at DESC`)
      .all(...v.args, ...(engagementId ? [engagementId] : ticketId ? [ticketId] : [])),
  );
}

export function getDocument(user: User, docId: number): DocumentRow {
  const v = docVisible(user);
  const row = plainOne<DocumentRow>(db().prepare(`${DOC_SELECT} WHERE d.id = ? AND ${v.sql}`).get(docId, ...v.args));
  if (!row) throw notFound("Document not found.");
  return row;
}

/** Saves the file, splits it into pages and queues it for indexing. */
export async function saveUpload(user: User, file: File, engagementId: number | null, ticketId: number | null = null): Promise<number> {
  if (engagementId) getEngagement(user, engagementId); // 404 if not visible
  if (ticketId) getTicket(user, ticketId);
  if (file.size === 0) throw badRequest("The file is empty.");
  if (file.size > MAX_UPLOAD_BYTES) throw badRequest("Files can be up to 25 MB.");

  const bytes = Buffer.from(await file.arrayBuffer());
  // A built-in sample file is recognised by its bytes. Where no local model can read it (the hosted demo),
  // it comes in already read, without parsing, so the demo works end to end; anywhere else the model
  // reads it like any file.
  const sample = sampleForBytes(bytes);
  const preRead = sample && !localModelHere() ? sample : null;
  let parsed: { kind: string; pages: string[] };
  if (preRead) parsed = { kind: preRead.kind, pages: preRead.pages.map((p) => p.text) };
  else
    try {
      parsed = await parseFile(bytes, file.name);
    } catch (e) {
      if (e instanceof UnsupportedFile) throw badRequest(e.message);
      throw badRequest("This file couldn't be read.");
    }

  const ext = path.extname(file.name).toLowerCase().replace(/[^.a-z0-9]/g, "");
  const storedName = `${randomUUID()}${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, storedName), bytes);

  const docId = tx(() => {
    const id = Number(
      db()
        .prepare(
          "INSERT INTO documents (engagement_id, ticket_id, owner_id, filename, stored_name, kind, page_count, status, sample, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
        )
        .run(
          engagementId,
          ticketId,
          user.id,
          file.name.slice(0, 200),
          storedName,
          parsed.kind,
          parsed.pages.length,
          preRead ? "ready" : "queued",
          sample ? 1 : 0,
          now(),
        )
        .lastInsertRowid,
    );
    if (preRead) insertReadPages(db(), id, preRead);
    else {
      const addPage = db().prepare("INSERT INTO doc_pages (doc_id, page_no, text) VALUES (?,?,?)");
      parsed.pages.forEach((text, i) => addPage.run(id, i + 1, text));
    }
    if (engagementId) {
      db()
        .prepare("INSERT INTO events (engagement_id, user_id, action, detail, created_at) VALUES (?,?,?,?,?)")
        .run(engagementId, user.id, "document_uploaded", file.name, now());
    }
    return id;
  });
  if (!preRead) kickIndexer();
  return docId;
}

export function deleteDocument(user: User, docId: number) {
  const doc = getDocument(user, docId);
  if (doc.owner_id !== user.id && user.role !== "admin") throw forbidden("Only the uploader or an admin can delete this file.");
  const row = db().prepare("SELECT stored_name FROM documents WHERE id = ?").get(docId) as { stored_name: string };
  db().prepare("DELETE FROM documents WHERE id = ?").run(docId);
  if (!row.stored_name.startsWith(SAMPLE_STORED)) fs.rmSync(path.join(UPLOAD_DIR, row.stored_name), { force: true });
}

/** Where the original file is: a path in the upload folder, or the public URL of a pre-loaded sample. */
export function storedFile(docId: number): { path: string } | { url: string } {
  const row = db().prepare("SELECT stored_name FROM documents WHERE id = ?").get(docId) as { stored_name: string };
  if (row.stored_name.startsWith(SAMPLE_STORED)) return { url: `/samples/${encodeURIComponent(row.stored_name.slice(SAMPLE_STORED.length))}` };
  return { path: path.join(UPLOAD_DIR, row.stored_name) };
}
