import "server-only";
import { db, now, plain, plainOne } from "./db";
import type { User } from "./auth";
import { badRequest, notFound } from "./http";

/*
 * Team chat. Public channels are open to everyone signed in; a direct message is visible only to its two
 * people. Messages are plain text (mentions and ticket numbers are highlighted when shown, not stored
 * specially). Nothing here leaves FirmFlow.
 */

export type Channel = {
  id: number;
  kind: "channel" | "dm";
  name: string;
  topic: string;
  /** For a DM: the other person. */
  other_id: number | null;
  other_name: string | null;
  other_role: string | null;
  unread: number;
  last_at: number | null;
};

export type ChatMessage = { id: number; channel_id: number; user_id: number; name: string; role: string; body: string; created_at: number };

const MESSAGE_SELECT = `SELECT m.id, m.channel_id, m.user_id, u.name, u.role, m.body, m.created_at
  FROM chat_messages m JOIN users u ON u.id = m.user_id`;

/** Channels everyone can see, then this person's DMs, with unread counts. */
export function listChannels(user: User): Channel[] {
  return plain<Channel>(
    db()
      .prepare(
        `SELECT c.id, c.kind, c.name, c.topic,
           o.id AS other_id, o.name AS other_name, o.role AS other_role,
           (SELECT COUNT(*) FROM chat_messages m WHERE m.channel_id = c.id AND m.user_id != @me
              AND m.id > COALESCE((SELECT last_read_id FROM chat_reads r WHERE r.channel_id = c.id AND r.user_id = @me), 0)) AS unread,
           (SELECT MAX(created_at) FROM chat_messages m WHERE m.channel_id = c.id) AS last_at
         FROM chat_channels c
         LEFT JOIN chat_members me ON me.channel_id = c.id AND me.user_id = @me
         LEFT JOIN chat_members om ON om.channel_id = c.id AND om.user_id != @me AND c.kind = 'dm'
         LEFT JOIN users o ON o.id = om.user_id
         WHERE c.kind = 'channel' OR me.user_id IS NOT NULL
         ORDER BY c.kind = 'dm', CASE WHEN c.kind = 'channel' THEN c.name END, last_at DESC`,
      )
      .all({ me: user.id }),
  );
}

export const unreadTotal = (user: User) => listChannels(user).reduce((n, c) => n + c.unread, 0);

export function getChannel(user: User, id: number): Channel {
  const c = listChannels(user).find((x) => x.id === id);
  if (!c) throw notFound("Conversation not found.");
  return c;
}

/** Latest messages (or those after a given id, for polling). */
export function messages(user: User, channelId: number, after = 0, limit = 200): ChatMessage[] {
  getChannel(user, channelId);
  const rows = plain<ChatMessage>(
    db()
      .prepare(`${MESSAGE_SELECT} WHERE m.channel_id = ? AND m.id > ? ORDER BY m.id DESC LIMIT ?`)
      .all(channelId, after, limit),
  );
  return rows.reverse();
}

export function markRead(user: User, channelId: number, lastId: number) {
  getChannel(user, channelId);
  db()
    .prepare(
      `INSERT INTO chat_reads (channel_id, user_id, last_read_id) VALUES (?,?,?)
       ON CONFLICT(channel_id, user_id) DO UPDATE SET last_read_id = MAX(last_read_id, excluded.last_read_id)`,
    )
    .run(channelId, user.id, lastId);
}

export function postMessage(user: User, channelId: number, body: string): ChatMessage {
  getChannel(user, channelId);
  const text = body.replace(/\r\n/g, "\n").trim();
  if (!text) throw badRequest("Write a message first.");
  if (text.length > 4000) throw badRequest("Keep a message under 4,000 characters.");
  const id = Number(
    db().prepare("INSERT INTO chat_messages (channel_id, user_id, body, created_at) VALUES (?,?,?,?)").run(channelId, user.id, text, now()).lastInsertRowid,
  );
  markRead(user, channelId, id);
  return plainOne<ChatMessage>(db().prepare(`${MESSAGE_SELECT} WHERE m.id = ?`).get(id))!;
}

export function createChannel(user: User, rawName: string, topic: string): number {
  const name = rawName
    .toLowerCase()
    .trim()
    .replace(/^#/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  if (name.length < 2) throw badRequest("Give the channel a name of at least 2 letters (e.g. gst-desk).");
  const existing = db().prepare("SELECT id FROM chat_channels WHERE kind = 'channel' AND name = ?").get(name) as { id: number } | undefined;
  if (existing) return existing.id;
  return Number(
    db()
      .prepare("INSERT INTO chat_channels (kind, name, topic, created_by, created_at) VALUES ('channel', ?, ?, ?, ?)")
      .run(name, topic.trim().slice(0, 200), user.id, now()).lastInsertRowid,
  );
}

/** The DM between this person and another, created on first use. */
export function openDm(user: User, otherId: number): number {
  if (otherId === user.id) throw badRequest("Pick someone else to message.");
  const other = db().prepare("SELECT id FROM users WHERE id = ? AND active = 1").get(otherId);
  if (!other) throw notFound("Person not found.");
  const found = db()
    .prepare(
      `SELECT c.id FROM chat_channels c
       JOIN chat_members a ON a.channel_id = c.id AND a.user_id = ?
       JOIN chat_members b ON b.channel_id = c.id AND b.user_id = ?
       WHERE c.kind = 'dm'`,
    )
    .get(user.id, otherId) as { id: number } | undefined;
  if (found) return found.id;
  const id = Number(
    db().prepare("INSERT INTO chat_channels (kind, name, topic, created_by, created_at) VALUES ('dm', '', '', ?, ?)").run(user.id, now()).lastInsertRowid,
  );
  const add = db().prepare("INSERT INTO chat_members (channel_id, user_id) VALUES (?,?)");
  add.run(id, user.id);
  add.run(id, otherId);
  return id;
}

export function chatPeople(user: User) {
  return plain<{ id: number; name: string; role: string; title: string }>(
    db().prepare("SELECT id, name, role, title FROM users WHERE active = 1 AND id != ? ORDER BY name").all(user.id),
  );
}
