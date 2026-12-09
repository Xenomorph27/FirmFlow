"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { call } from "@/lib/client";
import { buttonClass, inputClass } from "./ui";
import SpotlightCard from "./reactbits/SpotlightCard";

type Demo = { name: string; email: string; role: string; roleLabel: string };

/**
 * oneClick: the demo account cards sign straight in. Otherwise they fill the form: email and password on the
 * local copy (demoPassword), the email alone on the hosted one.
 */
export function LoginForm({
  demo,
  demoPassword,
  signInOff,
  oneClick,
}: {
  demo: Demo[];
  demoPassword?: string;
  signInOff?: boolean;
  oneClick?: boolean;
}) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [signingInAs, setSigningInAs] = useState("");

  async function signInAs(d: Demo) {
    setBusy(true);
    setSigningInAs(d.email);
    setError("");
    try {
      await call("/api/auth/demo", "POST", { email: d.email });
      router.push("/");
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
      setSigningInAs("");
    }
  }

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
      {signInOff && (
        <p role="status" className="mt-4 rounded-lg bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800">
          Sign-in isn&apos;t set up on this copy yet: add FIRMFLOW_DEMO_PASSWORD in Vercel and redeploy.
        </p>
      )}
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
          <p className="font-mono text-xs uppercase tracking-wider text-slate-500">Demo accounts</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {demo.map((d) => (
              <button
                key={d.email}
                type="button"
                disabled={busy}
                aria-label={oneClick ? `Sign in as ${d.name}, ${d.roleLabel}` : undefined}
                onClick={() => {
                  if (oneClick) return void signInAs(d);
                  setEmail(d.email);
                  if (demoPassword) setPassword(demoPassword);
                  setError("");
                }}
                className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-left transition hover:border-indigo-300 hover:bg-indigo-50/50 disabled:cursor-wait disabled:opacity-60"
              >
                <span className="block text-sm font-bold">{d.name}</span>
                <span className="block font-mono text-[11px] uppercase tracking-wider text-indigo-700">
                  {signingInAs === d.email ? "Signing in…" : d.roleLabel}
                </span>
              </button>
            ))}
          </div>
          <p className="mt-3 text-xs text-slate-500">
            {oneClick
              ? "Click an account to sign in. No password needed on this demo."
              : demoPassword
                ? "Click an account to fill the form, then Sign in."
                : "Click an account to fill in its email, then enter the demo password."}
          </p>
        </div>
      )}
    </SpotlightCard>
  );
}
