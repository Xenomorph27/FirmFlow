"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { call } from "@/lib/client";
import { buttonClass, inputClass } from "./ui";
import SpotlightCard from "./reactbits/SpotlightCard";

type Demo = { name: string; email: string; role: string; roleLabel: string };

/** Must match SEED_PASSWORD in lib/db.ts; only used by the demo shortcuts below. */
const DEMO_PASSWORD = "firmflow-demo";

export function LoginForm({ demo }: { demo: Demo[] }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function signIn(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await call("/api/auth/login", "POST", { email, password });
      router.push("/");
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <SpotlightCard theme="light" spotlightColor="#6366f1" intensity={0.16} className="border border-slate-200 !p-7 shadow-2xl shadow-slate-900/10 sm:!p-8">
      <h2 className="text-2xl font-extrabold tracking-tight">Sign in</h2>
      <form onSubmit={signIn} className="mt-6 space-y-4">
        <label className="block text-sm font-medium">
          Work email
          <input
            type="email"
            required
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={inputClass}
          />
        </label>
        <label className="block text-sm font-medium">
          Password
          <input
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={inputClass}
          />
        </label>
        {error && (
          <p role="alert" className="rounded-lg bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
            {error}
          </p>
        )}
        <button type="submit" disabled={busy} className={`${buttonClass.primary} w-full`}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>

      {demo.length > 0 && (
        <div className="mt-7 border-t border-slate-100 pt-5">
          <p className="font-mono text-xs uppercase tracking-wider text-slate-500">Demo accounts (fictional)</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {demo.map((d) => (
              <button
                key={d.email}
                type="button"
                onClick={() => {
                  setEmail(d.email);
                  setPassword(DEMO_PASSWORD);
                  setError("");
                }}
                className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-left transition hover:border-indigo-300 hover:bg-indigo-50/50"
              >
                <span className="block text-sm font-bold">{d.name}</span>
                <span className="block font-mono text-[11px] uppercase tracking-wider text-indigo-700">{d.roleLabel}</span>
              </button>
            ))}
          </div>
          <p className="mt-3 text-xs text-slate-500">Click an account to fill the form, then Sign in.</p>
        </div>
      )}
    </SpotlightCard>
  );
}
