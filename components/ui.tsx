import type { ReactNode } from "react";
import { initials, type Tone } from "@/lib/format";
import { SpotCard } from "./effects";

/** Small building blocks shared by every page (server-safe). */

const TONES: Record<Tone, string> = {
  slate: "bg-slate-100 text-slate-700 ring-slate-300",
  indigo: "bg-indigo-50 text-indigo-800 ring-indigo-200",
  amber: "bg-amber-50 text-amber-800 ring-amber-300",
  green: "bg-emerald-50 text-emerald-800 ring-emerald-300",
  red: "bg-rose-50 text-rose-800 ring-rose-300",
};
const DOTS: Record<Tone, string> = {
  slate: "bg-slate-400",
  indigo: "bg-indigo-500",
  amber: "bg-amber-500",
  green: "bg-emerald-500",
  red: "bg-rose-500",
};

export function Badge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ring-1 ring-inset ${TONES[tone]}`}
    >
      <span className={`size-1.5 rounded-full ${DOTS[tone]}`} />
      {children}
    </span>
  );
}

export function Eyebrow({ children, dark = false }: { children: ReactNode; dark?: boolean }) {
  return (
    <p className={`font-mono text-xs uppercase tracking-wider ${dark ? "text-indigo-300" : "text-indigo-700"}`}>
      {children}
    </p>
  );
}

export function PageHeader({
  eyebrow,
  title,
  sub,
  action,
}: {
  eyebrow: string;
  title: string;
  sub?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <Eyebrow>{eyebrow}</Eyebrow>
        <h1 className="mt-2 text-balance text-3xl font-extrabold tracking-tight sm:text-4xl">{title}</h1>
        {sub && <div className="mt-2 max-w-2xl text-slate-600">{sub}</div>}
      </div>
      {action}
    </div>
  );
}

/** White panel. `spotlight` adds the cursor-following glow from the website. */
export function Card({ children, className = "", spotlight = false }: { children: ReactNode; className?: string; spotlight?: boolean }) {
  if (spotlight) return <SpotCard className={className}>{children}</SpotCard>;
  return <div className={`rounded-2xl border border-slate-200 bg-white shadow-sm ${className}`}>{children}</div>;
}

export function CardTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
      <h2 className="font-bold">{children}</h2>
      {aside}
    </div>
  );
}

export function Avatar({ name, size = "md" }: { name: string; size?: "sm" | "md" }) {
  return (
    <span
      title={name}
      className={`grid shrink-0 place-items-center rounded-full bg-slate-900 font-bold text-white ${
        size === "sm" ? "size-7 text-[11px]" : "size-9 text-xs"
      }`}
    >
      {initials(name)}
    </span>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="px-5 py-8 text-center text-sm text-slate-500">{children}</p>;
}

export const inputClass =
  "mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/25";

export const buttonClass = {
  primary:
    "inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-indigo-600/20 transition hover:bg-indigo-700 active:scale-[0.98] disabled:opacity-50",
  dark: "inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 active:scale-[0.98] disabled:opacity-50",
  ghost:
    "inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition hover:border-slate-400 active:scale-[0.98] disabled:opacity-50",
  green:
    "inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white transition hover:bg-emerald-700 active:scale-[0.98] disabled:opacity-50",
  red: "inline-flex items-center justify-center gap-2 rounded-lg border border-rose-300 bg-white px-3.5 py-2 text-sm font-semibold text-rose-700 transition hover:bg-rose-50 active:scale-[0.98] disabled:opacity-50",
};

/** Row of filter tabs rendered as links (server-safe). */
export function Tabs({ tabs, active }: { tabs: { href: string; label: string; count?: number; key: string }[]; active: string }) {
  return (
    <nav aria-label="Filters" className="flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
      {tabs.map((t) => (
        <a
          key={t.key}
          href={t.href}
          aria-current={t.key === active ? "page" : undefined}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors ${
            t.key === active ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-100"
          }`}
        >
          {t.label}
          {t.count !== undefined && (
            <span className={`rounded-full px-1.5 font-mono text-[11px] ${t.key === active ? "bg-white/20" : "bg-slate-100 text-slate-600"}`}>
              {t.count}
            </span>
          )}
        </a>
      ))}
    </nav>
  );
}
