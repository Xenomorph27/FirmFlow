import { api, badRequest, forbidden, jsonBody, str } from "@/lib/http";
import { db } from "@/lib/db";
import { hashPassword } from "@/lib/password";

/** Admin only: add a user with an initial password. */
export const POST = api(async (req, user) => {
  if (user.role !== "admin") throw forbidden("Only an administrator can add users.");
  const b = await jsonBody(req);
  const role = str(b.role, "Role");
  if (!["admin", "partner", "manager", "staff"].includes(role)) throw badRequest("Pick a valid role.");
  const email = str(b.email, "Email", { max: 200 }).toLowerCase();
  const password = str(b.password, "Password", { max: 200 });
  if (password.length < 8) throw badRequest("Use a password of at least 8 characters.");
  if (db().prepare("SELECT 1 FROM users WHERE email = ?").get(email)) throw badRequest("That email is already in use.");
  db()
    .prepare("INSERT INTO users (name, email, role, title, department, password_hash) VALUES (?,?,?,?,?,?)")
    .run(
      str(b.name, "Name", { max: 120 }),
      email,
      role,
      str(b.title, "Title", { required: false, max: 120 }),
      str(b.department, "Department", { required: false, max: 120 }),
      hashPassword(password),
    );
  return { ok: true };
});
