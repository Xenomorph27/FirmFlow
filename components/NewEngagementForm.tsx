"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { call } from "@/lib/client";
import { buttonClass, inputClass } from "./ui";

type Person = { id: number; name: string };

export function NewEngagementForm({
  isAdmin,
  managers,
  partners,
  clients,
}: {
  isAdmin: boolean;
  managers: Person[];
  partners: Person[];
  clients: { name: string; gstin: string }[];
}) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      const { id } = await call<{ id: number }>("/api/engagements", "POST", {
        title: f.get("title"),
        clientName: f.get("clientName"),
        clientGstin: f.get("clientGstin"),
        managerId: f.get("managerId"),
        partnerId: f.get("partnerId") || undefined,
        deadline: f.get("deadline"),
        fee: Number(f.get("fee") || 0),
        instructions: f.get("instructions"),
      });
      router.push(`/engagements/${id}`);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      <label className="block text-sm font-medium">
        Engagement name
        <input name="title" required maxLength={200} placeholder="e.g. GST annual return FY 2025-26" className={inputClass} />
      </label>
      <div className="grid gap-5 sm:grid-cols-[1.6fr_1fr]">
        <label className="block text-sm font-medium">
          Client
          <input name="clientName" required list="clients" maxLength={200} placeholder="Existing or new client" className={inputClass} />
          <datalist id="clients">
            {clients.map((c) => (
              <option key={c.name} value={c.name} />
            ))}
          </datalist>
        </label>
        <label className="block text-sm font-medium">
          GSTIN <span className="text-slate-500">(new clients)</span>
          <input name="clientGstin" maxLength={15} className={`${inputClass} font-mono uppercase`} />
        </label>
      </div>
      <div className="grid gap-5 sm:grid-cols-3">
        {isAdmin && (
          <label className="block text-sm font-medium">
            Partner
            <select name="partnerId" required className={inputClass}>
              {partners.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="block text-sm font-medium">
          Manager
          <select name="managerId" required className={inputClass}>
            {managers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-medium">
          Deadline
          <input name="deadline" type="date" required className={inputClass} />
        </label>
        <label className="block text-sm font-medium">
          Fee (₹)
          <input name="fee" type="number" min={0} step={500} defaultValue={0} className={`${inputClass} font-mono`} />
        </label>
      </div>
      <label className="block text-sm font-medium">
        Instructions <span className="text-slate-500">(optional)</span>
        <textarea name="instructions" rows={4} className={inputClass} />
      </label>
      {error && (
        <p role="alert" className="rounded-lg bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-3">
        <button type="button" onClick={() => router.back()} className={buttonClass.ghost}>
          Cancel
        </button>
        <button disabled={busy} className={buttonClass.primary}>
          {busy ? "Creating…" : "Create engagement"}
        </button>
      </div>
    </form>
  );
}
