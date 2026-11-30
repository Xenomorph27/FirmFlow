"use client";

import CountUp from "./reactbits/CountUp";

/** Dark band of count-up numbers, as on the LambTech website. */
export function StatsBand({
  stats,
}: {
  stats: { value: number; label: string; tone?: "green" | "red" | "amber" }[];
}) {
  return (
    <div className="overflow-hidden rounded-3xl bg-slate-900 text-white shadow-2xl shadow-slate-900/20">
      <dl className="bg-grid-dark grid grid-cols-2 gap-y-8 px-6 py-8 md:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="border-l border-slate-700 pl-5">
            <dd
              className={`font-mono text-4xl font-bold tabular-nums sm:text-5xl ${
                s.tone === "green"
                  ? "text-emerald-400"
                  : s.tone === "red"
                    ? "text-rose-400"
                    : s.tone === "amber"
                      ? "text-amber-300"
                      : ""
              }`}
            >
              <CountUp to={s.value} duration={1.2} />
            </dd>
            <dt className="mt-2 text-sm leading-snug text-slate-400">{s.label}</dt>
          </div>
        ))}
      </dl>
    </div>
  );
}
