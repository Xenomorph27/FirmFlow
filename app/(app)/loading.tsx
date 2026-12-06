/**
 * Shown the moment a tab is clicked, while the server renders the page. Next.js prefetches this shell for
 * every link in view, so switching tabs never sits on the old page waiting.
 */
export default function Loading() {
  return (
    <div className="skeleton-in space-y-8" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading…</span>
      <div className="space-y-3">
        <Bar className="h-3 w-40" />
        <Bar className="h-9 w-80 max-w-full" />
        <Bar className="h-4 w-[28rem] max-w-full" />
      </div>
      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Panel rows={5} />
        <div className="space-y-6">
          <Panel rows={2} />
          <Panel rows={2} />
        </div>
      </div>
    </div>
  );
}

function Panel({ rows }: { rows: number }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-100 px-5 py-4">
        <Bar className="h-4 w-32" />
      </div>
      <div className="divide-y divide-slate-100">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="space-y-2 px-5 py-4">
            <Bar className="h-4 w-3/4" />
            <Bar className="h-3 w-1/2" />
          </div>
        ))}
      </div>
    </div>
  );
}

function Bar({ className }: { className: string }) {
  return <div className={`skeleton rounded-md ${className}`} />;
}
