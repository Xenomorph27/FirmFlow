"use client";

import { useEffect, useRef, useState } from "react";
import { SAMPLE_FILES, sampleUrl, type SampleFile } from "@/lib/sample-files";

const FORMAT_STYLE: Record<SampleFile["format"], string> = {
  PDF: "bg-rose-100 text-rose-800",
  Excel: "bg-emerald-100 text-emerald-800",
  CSV: "bg-teal-100 text-teal-800",
  Word: "bg-sky-100 text-sky-800",
  Text: "bg-slate-200 text-slate-700",
};

/**
 * "Use a sample file": a menu of the built-in sample files (all made up), for demos and testing. Picking one
 * fetches it and hands it to onPick exactly as if it had been chosen from disk, so it goes through the same
 * upload path. Each sample can also be downloaded.
 */
export function SamplePicker({
  onPick,
  pdfOnly = false,
  disabled = false,
  label = "Use a sample file",
  align = "right",
}: {
  onPick: (file: File) => unknown;
  pdfOnly?: boolean;
  disabled?: boolean;
  label?: string;
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState("");
  const [error, setError] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const samples = pdfOnly ? SAMPLE_FILES.filter((s) => s.format === "PDF") : SAMPLE_FILES;

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  async function pick(s: SampleFile) {
    setLoading(s.file);
    setError("");
    try {
      const res = await fetch(sampleUrl(s.file));
      if (!res.ok) throw new Error();
      const blob = await res.blob();
      setOpen(false);
      await onPick(new File([blob], s.file, { type: blob.type }));
    } catch {
      setError("Couldn't load that sample. Try again.");
    } finally {
      setLoading("");
    }
  }

  return (
    <div ref={root} className="relative inline-block">
      <button
        type="button"
        disabled={disabled}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="text-sm font-semibold text-slate-600 underline decoration-dotted underline-offset-4 hover:text-indigo-700 disabled:opacity-50"
      >
        {label}
      </button>
      {open && (
        <div
          role="menu"
          className={`absolute z-30 mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-slate-200 bg-white text-left shadow-xl ${align === "right" ? "right-0" : "left-0"}`}
        >
          <p className="border-b border-slate-100 bg-slate-50 px-3.5 py-2 text-xs text-slate-600">
            Sample files for testing. All names and figures are made up.
          </p>
          <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
            {samples.map((s) => (
              <li key={s.file} className="flex items-center gap-2.5 px-3.5 py-2.5">
                <span className={`w-12 shrink-0 rounded px-1.5 py-0.5 text-center text-[10px] font-bold uppercase ${FORMAT_STYLE[s.format]}`}>{s.format}</span>
                <span className="min-w-0 flex-1 text-sm leading-snug text-slate-800">{s.title}</span>
                <a href={sampleUrl(s.file)} download title={`Download ${s.file}`} className="shrink-0 px-1 text-slate-400 hover:text-slate-700">
                  <span aria-hidden>↓</span>
                  <span className="sr-only">Download {s.file}</span>
                </a>
                <button
                  type="button"
                  role="menuitem"
                  disabled={Boolean(loading)}
                  onClick={() => pick(s)}
                  className="shrink-0 rounded-md bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {loading === s.file ? "…" : "Use"}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-1 text-xs text-rose-700">
          {error}
        </p>
      )}
    </div>
  );
}

/** Suggested questions for a sample file, by its file name. */
export const sampleQuestions = (filename: string) => SAMPLE_FILES.find((s) => s.file === filename)?.questions ?? [];
