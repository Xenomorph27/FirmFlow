import { redirect } from "next/navigation";

/** The list now lives in the Work tab; old links keep their filters. */
export default async function Page({ searchParams }: { searchParams: Promise<{ view?: string, area?: string, q?: string }> }) {
  const sp = await searchParams;
  const qs = new URLSearchParams({ type: "filings" });
  for (const [k, v] of Object.entries(sp)) if (typeof v === "string" && v) qs.set(k, v);
  redirect(`/work?${qs}`);
}
