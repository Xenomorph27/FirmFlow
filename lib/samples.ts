import "server-only";
import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { db, now } from "./db";
import { SAMPLE_FILES } from "./sample-files";
import fixture from "./sample-docs.json";

/*
 * The sample files (lib/sample-files.ts) come with what the local model read from them: page text, figures
 * and facts, exported once from a copy where the model read them (scripts/export-sample-docs.mjs).
 *
 * That lets every copy of FirmFlow start with the samples already read and attached, including the hosted
 * demo, which has no local model. A sample uploaded again on the hosted demo is recognised by its SHA-256
 * and comes in already read too. Nothing else is pre-read: any other file goes to the model as usual.
 */

type FixturePage = { text: string; method: string; items: [string, string, number, string, string][]; facts: [string, string][] };
type Fixture = { file: string; sha256: string; kind: string; pages: FixturePage[] };
const FIXTURES = fixture as Fixture[];

/** stored_name of a pre-loaded sample: the bytes are the public file, not a copy in the upload folder. */
export const SAMPLE_STORED = "sample:";
const FLAG = "sample-docs-v1";

export function sampleForBytes(bytes: Buffer): Fixture | null {
  const hash = createHash("sha256").update(bytes).digest("hex");
  return FIXTURES.find((f) => f.sha256 === hash) ?? null;
}

/** Stores a sample's pages with their figures and facts, all marked read. */
export function insertReadPages(conn: DatabaseSync, docId: number, fx: Fixture) {
  const page = conn.prepare("INSERT INTO doc_pages (doc_id, page_no, text, status, method) VALUES (?,?,?, 'done', ?)");
  const item = conn.prepare("INSERT INTO doc_items (doc_id, page_no, kind, label, amount, date, party) VALUES (?,?,?,?,?,?,?)");
  const fact = conn.prepare("INSERT INTO doc_facts (doc_id, page_no, field, value) VALUES (?,?,?,?)");
  fx.pages.forEach((p, i) => {
    page.run(docId, i + 1, p.text, p.method);
    for (const [kind, label, amount, date, party] of p.items) item.run(docId, i + 1, kind, label, amount, date, party);
    for (const [field, value] of p.facts) fact.run(docId, i + 1, field, value);
  });
}

type G = typeof globalThis & { __firmflowSamples?: boolean };

/**
 * Attaches each sample, already read, to the engagement or ticket it belongs to (lib/sample-files.ts), once per
 * database. Runs after the demo content, since some samples go on demo tickets. A sample whose file name is
 * already in the database (uploaded by hand earlier) is left out, and one whose engagement or ticket doesn't
 * exist goes to the administrator's own files instead.
 */
export function ensureSampleDocs() {
  const g = globalThis as G;
  if (g.__firmflowSamples) return;
  g.__firmflowSamples = true;
  const conn = db();
  conn.exec("CREATE TABLE IF NOT EXISTS app_flags (key TEXT PRIMARY KEY, set_at INTEGER NOT NULL)");
  if (conn.prepare("SELECT 1 FROM app_flags WHERE key = ?").get(FLAG)) return;
  const admin = conn.prepare("SELECT id FROM users WHERE role = 'admin' AND active = 1 ORDER BY id LIMIT 1").get() as { id: number } | undefined;
  if (!admin) return;

  const engagement = (title: string) =>
    conn.prepare("SELECT id, manager_id FROM engagements WHERE title LIKE ? ORDER BY id LIMIT 1").get(`${title}%`) as
      | { id: number; manager_id: number | null }
      | undefined;
  const ticket = (title: string) =>
    conn.prepare("SELECT id, raised_by FROM tickets WHERE title LIKE ? ORDER BY id LIMIT 1").get(`${title}%`) as
      | { id: number; raised_by: number }
      | undefined;

  conn.exec("BEGIN");
  try {
    conn.prepare("INSERT INTO app_flags (key, set_at) VALUES (?, ?)").run(FLAG, now());
    let at = now() - SAMPLE_FILES.length * 60_000;
    for (const s of SAMPLE_FILES) {
      at += 60_000;
      const fx = FIXTURES.find((f) => f.file === s.file);
      if (!fx) continue;
      if (conn.prepare("SELECT 1 FROM documents WHERE filename = ?").get(s.file)) continue;
      const e = s.attach.engagement ? engagement(s.attach.engagement) : undefined;
      const t = !e && s.attach.ticket ? ticket(s.attach.ticket) : undefined;
      const owner = e?.manager_id ?? t?.raised_by ?? admin.id;
      const docId = Number(
        conn
          .prepare(
            `INSERT INTO documents (engagement_id, ticket_id, owner_id, filename, stored_name, kind, page_count, status, sample, created_at)
             VALUES (?,?,?,?,?,?,?, 'ready', 1, ?)`,
          )
          .run(e?.id ?? null, t?.id ?? null, owner, s.file, SAMPLE_STORED + s.file, fx.kind, fx.pages.length, at).lastInsertRowid,
      );
      insertReadPages(conn, docId, fx);
      if (e)
        conn
          .prepare("INSERT INTO events (engagement_id, user_id, action, detail, created_at) VALUES (?,?,?,?,?)")
          .run(e.id, owner, "document_uploaded", s.file, at);
    }
    conn.exec("COMMIT");
  } catch (err) {
    conn.exec("ROLLBACK");
    console.error("FirmFlow: sample documents weren't added:", err);
  }
}
