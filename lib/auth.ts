import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db, HOSTED, now, ONE_CLICK, SEED_PASSWORD } from "./db";
import { MAIN_ACCOUNTS } from "./roster";
import { verifyPassword } from "./password";
import { ensureDemoContent } from "./demo";
import { ensureSampleDocs } from "./samples";

export type Role = "admin" | "partner" | "manager" | "staff";
export type User = {
  id: number;
  name: string;
  email: string;
  role: Role;
  title: string;
  department: string;
};

const COOKIE = "ff_session";
const TTL_MS = 7 * 86_400_000;
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/*
 * Locally a session is a row in the database. Hosted, every server instance has its own throwaway database,
 * so the cookie carries the user id and expiry signed with a key derived from the demo password instead.
 * Seeded user ids are the same on every instance, so a signed-in user stays signed in across them.
 */
const signKey = () => sha256(`firmflow-session|${SEED_PASSWORD}`);
const sign = (body: string) => createHmac("sha256", signKey()).update(body).digest("base64url");

function signedToken(userId: number, expires: number) {
  const body = `${userId}.${expires}`;
  return `${body}.${sign(body)}`;
}

/** The user id from a valid, unexpired signed token, or null. */
function readSignedToken(token: string): number | null {
  const [id, exp, sig] = token.split(".");
  if (!id || !exp || !sig) return null;
  const want = Buffer.from(sign(`${id}.${exp}`));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  if (Number(exp) <= now()) return null;
  return Number(id) || null;
}

/** Returns the user if the email/password match an active account. */
export function checkLogin(email: string, password: string): User | null {
  const row = db()
    .prepare("SELECT * FROM users WHERE email = ? AND active = 1")
    .get(email.trim().toLowerCase()) as (User & { password_hash: string }) | undefined;
  if (!row || !verifyPassword(password, row.password_hash)) return null;
  return toUser(row);
}

/** One-click sign-in: the user for one of the demo accounts on the sign-in page, or null when that's switched off. */
export function demoLogin(email: string): User | null {
  const e = email.trim().toLowerCase();
  if (!ONE_CLICK || !MAIN_ACCOUNTS.includes(e)) return null;
  const row = db().prepare("SELECT * FROM users WHERE email = ? AND active = 1").get(e) as User | undefined;
  return row ? toUser(row) : null;
}

/** Creates a session and sets the cookie. Call from a Route Handler. */
export async function startSession(userId: number) {
  let token: string;
  if (HOSTED) token = signedToken(userId, now() + TTL_MS);
  else {
    token = randomBytes(32).toString("base64url");
    db().prepare("DELETE FROM sessions WHERE expires_at < ?").run(now());
    db()
      .prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?,?,?)")
      .run(sha256(token), userId, now() + TTL_MS);
  }
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: HOSTED,
    path: "/",
    maxAge: TTL_MS / 1000,
  });
}

export async function endSession() {
  const store = await cookies();
  const token = store.get(COOKIE)?.value;
  if (token && !HOSTED) db().prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha256(token));
  store.delete(COOKIE);
}

/** The signed-in user, or null. Works in Server Components and Route Handlers. */
export async function currentUser(): Promise<User | null> {
  ensureDemoContent();
  ensureSampleDocs();
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  if (HOSTED) {
    const id = readSignedToken(token);
    const row = id ? (db().prepare("SELECT * FROM users WHERE id = ? AND active = 1").get(id) as User | undefined) : undefined;
    return row ? toUser(row) : null;
  }
  const row = db()
    .prepare(
      `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1`,
    )
    .get(sha256(token), now()) as User | undefined;
  return row ? toUser(row) : null;
}

/** For pages: the signed-in user, or a redirect to /login. */
export async function requireUser(): Promise<User> {
  const user = await currentUser();
  if (!user) redirect("/login");
  return user;
}

function toUser(row: User): User {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    title: row.title,
    department: row.department,
  };
}
