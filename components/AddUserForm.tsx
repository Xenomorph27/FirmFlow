"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { call } from "@/lib/client";
import { Card, CardTitle, buttonClass, inputClass } from "./ui";

export function AddUserForm() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setBusy(true);
    setError("");
    setDone("");
    try {
      await call("/api/users", "POST", Object.fromEntries(f));
      setDone(`${f.get("name")} can now sign in.`);
      form.reset();
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardTitle>Add a team member</CardTitle>
      <form onSubmit={submit} className="space-y-3 px-5 py-4">
        <label className="block text-sm font-medium">
          Name
          <input name="name" required maxLength={120} className={inputClass} />
        </label>
        <label className="block text-sm font-medium">
          Email
          <input name="email" type="email" required className={inputClass} />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm font-medium">
            Role
            <select name="role" defaultValue="staff" className={inputClass}>
              <option value="staff">Staff</option>
              <option value="manager">Manager</option>
              <option value="partner">Partner</option>
              <option value="admin">Administrator</option>
            </select>
          </label>
          <label className="block text-sm font-medium">
            Department
            <input name="department" maxLength={120} className={inputClass} />
          </label>
        </div>
        <label className="block text-sm font-medium">
          Title
          <input name="title" maxLength={120} className={inputClass} />
        </label>
        <label className="block text-sm font-medium">
          Initial password
          <input name="password" type="password" required minLength={8} autoComplete="new-password" className={inputClass} />
        </label>
        {error && <p role="alert" className="rounded-lg bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">{error}</p>}
        {done && <p role="status" className="rounded-lg bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800">{done}</p>}
        <button disabled={busy} className={`${buttonClass.primary} w-full`}>
          {busy ? "Adding…" : "Add member"}
        </button>
      </form>
    </Card>
  );
}
