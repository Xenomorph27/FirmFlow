import type { DatabaseSync } from "node:sqlite";

/**
 * Team chat: public channels everyone in the firm can read and post in, and direct messages between two people.
 * Tables are created on every start (IF NOT EXISTS); the demo channels and messages are added once, when there
 * are no channels yet and the demo people exist.
 */
const SCHEMA_CHAT = `
CREATE TABLE IF NOT EXISTS chat_channels (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'channel',      -- channel | dm
  name TEXT NOT NULL DEFAULT '',             -- channel slug; '' for a DM
  topic TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS chat_channel_name ON chat_channels(name) WHERE kind = 'channel';

-- DM participants (public channels have no member list: everyone can read them).
CREATE TABLE IF NOT EXISTS chat_members (
  channel_id INTEGER NOT NULL REFERENCES chat_channels(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  PRIMARY KEY (channel_id, user_id)
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY,
  channel_id INTEGER NOT NULL REFERENCES chat_channels(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS chat_messages_channel ON chat_messages(channel_id, id);

-- How far each person has read in each conversation (for unread counts).
CREATE TABLE IF NOT EXISTS chat_reads (
  channel_id INTEGER NOT NULL REFERENCES chat_channels(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  last_read_id INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (channel_id, user_id)
);
`;

export function migrateChat(conn: DatabaseSync) {
  conn.exec(SCHEMA_CHAT);
  const has = conn.prepare("SELECT 1 FROM chat_channels LIMIT 1").get();
  if (has) return;
  const uid = (email: string) => (conn.prepare("SELECT id FROM users WHERE email = ?").get(email) as { id: number } | undefined)?.id;
  const admin = uid("admin@firmflow.local");
  const partner = uid("partner@firmflow.local");
  const manager = uid("manager@firmflow.local");
  const arjun = uid("hitesh@firmflow.local");
  const priya = uid("janvi@firmflow.local");
  if (!admin || !partner || !manager || !arjun || !priya) return;

  const t = Date.now();
  const at = (hoursAgo: number) => Math.round(t - hoursAgo * 3_600_000);
  conn.exec("BEGIN");
  try {
    const addChannel = conn.prepare("INSERT INTO chat_channels (kind, name, topic, created_by, created_at) VALUES (?,?,?,?,?)");
    const addMember = conn.prepare("INSERT INTO chat_members (channel_id, user_id) VALUES (?,?)");
    const say = conn.prepare("INSERT INTO chat_messages (channel_id, user_id, body, created_at) VALUES (?,?,?,?)");
    const channel = (name: string, topic: string, by: number, hoursAgo: number) =>
      Number(addChannel.run("channel", name, topic, by, at(hoursAgo)).lastInsertRowid);
    const dm = (a: number, b: number, hoursAgo: number) => {
      const id = Number(addChannel.run("dm", "", "", a, at(hoursAgo)).lastInsertRowid);
      addMember.run(id, a);
      addMember.run(id, b);
      return id;
    };

    const general = channel("general", "Firm-wide announcements and anything that doesn't fit elsewhere", admin, 24 * 30);
    say.run(general, admin, "Welcome to FirmFlow chat. Use #gst-desk and #audit-season for work threads; DMs for one-to-one.", at(24 * 6));
    say.run(general, partner, "Reminder: office closes at 4 pm on Friday. Anything due Monday, finish and submit by Thursday please.", at(26));
    say.run(general, manager, "Noted. @Hitesh Chaudhary @Janvi Sabhaya please update your filing stages on the Work tab before you leave today.", at(25));
    say.run(general, arjun, "Will do 👍", at(24.5));

    const gst = channel("gst-desk", "GST returns, notices and reconciliations", manager, 24 * 20);
    say.run(gst, manager, "GSTR-1 for Apex and Metro is due on the 11th. 2B for November is out, start the matching today.", at(30));
    say.run(gst, arjun, "Apex purchase register matched to 2B. Two invoices from a transporter are missing in 2B, about ₹48k ITC. Holding them for now.", at(9));
    say.run(gst, priya, "Zenith ASMT-10 reply working is reported on T-0002. Supplier confirmation still pending.", at(5));
    say.run(gst, manager, "Thanks Janvi, I'll review T-0002 this afternoon. @Hitesh Chaudhary add the missing-ITC note to the filing review checklist.", at(4.5));

    const audit = channel("audit-season", "Tax audit and statutory audit coordination", partner, 24 * 25);
    say.run(audit, partner, "Zenith tax audit (3CA-3CD) is signed off and ready to bill. Good work everyone.", at(70));
    say.run(audit, manager, "Statutory audit support: fixed-asset roll-forward went back to Hitesh for half-rate depreciation on additions after 3 Oct.", at(50));
    say.run(audit, arjun, "Fixing it now, will resubmit by tomorrow.", at(48));

    const d1 = dm(manager, priya, 24 * 10);
    say.run(d1, manager, "Can you also check whether the October 2B mismatch is the same supplier as September?", at(3));
    say.run(d1, priya, "Yes, same supplier, filed late in October. I've put it in the reconciliation sheet.", at(2.5));

    const d2 = dm(partner, manager, 24 * 10);
    say.run(d2, partner, "Please send me the ROC filing for Metro once the AOC-4 attachments are final.", at(20));
    say.run(d2, manager, "It's with you now on the Work tab, waiting for your final approval.", at(19));

    // Everyone has read everything older than a day; newer messages show as unread.
    const latest = conn.prepare("SELECT channel_id, MAX(id) AS id FROM chat_messages WHERE created_at < ? GROUP BY channel_id").all(at(24)) as { channel_id: number; id: number }[];
    const read = conn.prepare("INSERT OR REPLACE INTO chat_reads (channel_id, user_id, last_read_id) VALUES (?,?,?)");
    for (const u of [admin, partner, manager, arjun, priya]) for (const l of latest) read.run(l.channel_id, u, l.id);
    conn.exec("COMMIT");
  } catch (e) {
    conn.exec("ROLLBACK");
    throw e;
  }
}
