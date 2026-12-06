"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { User } from "@/lib/auth";
import { ROLE_LABEL, initials } from "@/lib/format";

/** Grey header bar matching the LambTech website. */
export function Nav({ user }: { user: User }) {
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const links = [
    { href: "/", label: "Dashboard" },
    { href: "/clients", label: "Clients" },
    { href: "/compliance", label: "Compliance" },
    { href: "/templates", label: "Templates" },
    { href: "/tickets", label: "Tickets" },
    { href: "/billing", label: "Billing" },
    { href: "/engagements", label: "Engagements" },
    { href: "/agent", label: "Agent" },
    { href: "/assistant", label: "Assistant" },
    ...(user.role === "admin" ? [{ href: "/team", label: "Team" }] : []),
  ];
  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <header
      className={`sticky top-0 z-40 border-b border-slate-400/60 bg-[#d1d5db] text-slate-900 transition-shadow ${
        scrolled ? "shadow-md shadow-slate-900/15" : ""
      }`}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-5">
        <Link href="/" className="flex items-center gap-2.5 text-lg font-extrabold tracking-tight">
          <span className="grid size-9 place-items-center rounded-full bg-white">
            <Image src="/logo.png" alt="" width={34} height={34} priority />
          </span>
          FirmFlow
        </Link>

        <nav aria-label="Main" className="hidden items-center gap-0.5 xl:flex">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              aria-current={isActive(l.href) ? "page" : undefined}
              className={`whitespace-nowrap rounded-lg px-2.5 py-2 text-sm font-semibold transition-colors ${
                isActive(l.href)
                  ? "bg-slate-900 text-white"
                  : "text-slate-700 hover:bg-slate-900/10 hover:text-slate-900"
              }`}
            >
              {l.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <div title={`${user.name} · ${ROLE_LABEL[user.role]}`} className="hidden items-center gap-2.5 rounded-full bg-white/70 p-1 sm:flex 2xl:pr-3">
            <span className="grid size-8 place-items-center rounded-full bg-slate-900 text-[11px] font-bold text-white">
              {initials(user.name)}
            </span>
            <span className="sr-only leading-tight 2xl:not-sr-only">
              <span className="block whitespace-nowrap text-sm font-bold">{user.name}</span>
              <span className="block font-mono text-[10px] uppercase tracking-wider text-slate-600">
                {ROLE_LABEL[user.role]}
              </span>
            </span>
          </div>
          <button
            type="button"
            onClick={logout}
            className="whitespace-nowrap rounded-lg bg-slate-900 px-3.5 py-2 text-sm font-semibold text-white transition hover:bg-slate-800"
          >
            Sign out
          </button>
          <button
            type="button"
            className="grid size-10 place-items-center rounded-lg text-slate-800 hover:bg-slate-900/10 xl:hidden"
            aria-label="Menu"
            aria-expanded={menuOpen}
            aria-controls="mobile-menu"
            onClick={() => setMenuOpen((o) => !o)}
          >
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden>
              {menuOpen ? (
                <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
              ) : (
                <path d="M3 6h14M3 10h14M3 14h14" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
              )}
            </svg>
          </button>
        </div>
      </div>

      {menuOpen && (
        <nav id="mobile-menu" aria-label="Mobile" className="border-t border-slate-400/60 px-5 py-3 xl:hidden">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              onClick={() => setMenuOpen(false)}
              aria-current={isActive(l.href) ? "page" : undefined}
              className={`block rounded-lg px-3 py-3 font-semibold ${
                isActive(l.href) ? "bg-slate-900 text-white" : "text-slate-700"
              }`}
            >
              {l.label}
            </Link>
          ))}
        </nav>
      )}
    </header>
  );
}
