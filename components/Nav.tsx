"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { User } from "@/lib/auth";
import { ROLE_LABEL, initials } from "@/lib/format";

/** Grey header bar matching the LambTech website. */
export function Nav({ user }: { user: User }) {
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);

  // Profile menu: closes on Escape, on a click outside it, and when the page changes.
  useEffect(() => {
    if (!profileOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!profileRef.current?.contains(e.target as Node)) setProfileOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setProfileOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [profileOpen]);
  useEffect(() => setProfileOpen(false), [pathname]);

  // Unread chat messages for the header badge; checked every 20 seconds while the tab is visible.
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    let live = true;
    const check = () => {
      if (document.hidden) return;
      fetch("/api/chat")
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => live && j && setUnread(j.unread ?? 0))
        .catch(() => {});
    };
    check();
    const t = setInterval(check, 20_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [pathname]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Six daily tabs. Each also owns the detail pages under it (Work: filings, engagements, tickets, rules).
  const links = [
    { href: "/", label: "Dashboard", match: [] as string[] },
    { href: "/clients", label: "Clients", match: ["/clients"] },
    { href: "/work", label: "Work", match: ["/work", "/compliance", "/engagements", "/tickets", "/rules"] },
    { href: "/templates", label: "Templates", match: ["/templates", "/forms"] },
    { href: "/billing", label: "Billing", match: ["/billing"] },
    { href: "/assistant", label: "AI Assistant", match: ["/assistant", "/agent"] },
  ];
  const profileLinks = [
    ...(user.role === "admin" ? [{ href: "/team", label: "Team and roles" }] : []),
    ...(user.role !== "staff" ? [{ href: "/rules", label: "Due-date rules" }] : []),
  ];
  const isActive = (l: (typeof links)[number]) => (l.href === "/" ? pathname === "/" : l.match.some((m) => pathname.startsWith(m)));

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
          <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-full bg-white ring-1 ring-slate-900/10">
            <Image src="/logo.png" alt="" width={34} height={34} priority className="size-full scale-[1.3] object-cover" />
          </span>
          FirmFlow
        </Link>

        <nav aria-label="Main" className="hidden items-center gap-1 lg:flex">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              aria-current={isActive(l) ? "page" : undefined}
              className={`whitespace-nowrap rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${
                isActive(l)
                  ? "bg-slate-900 text-white"
                  : "text-slate-700 hover:bg-slate-900/10 hover:text-slate-900"
              }`}
            >
              {l.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <Link
            href="/chat"
            aria-current={pathname.startsWith("/chat") ? "page" : undefined}
            aria-label={unread ? `Team chat, ${unread} unread` : "Team chat"}
            className={`relative inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${
              pathname.startsWith("/chat") ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-900/10 hover:text-slate-900"
            }`}
          >
            <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden>
              <path d="M4 4.5h12a1 1 0 011 1v7a1 1 0 01-1 1H9l-4 3v-3H4a1 1 0 01-1-1v-7a1 1 0 011-1z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
            </svg>
            <span className="hidden sm:inline">Chat</span>
            {unread > 0 && (
              <span className="absolute -right-1 -top-1 grid min-w-5 place-items-center rounded-full bg-rose-600 px-1 font-mono text-[10px] font-bold leading-5 text-white">
                {unread > 99 ? "99+" : unread}
              </span>
            )}
          </Link>
          <div ref={profileRef} className="relative">
            <button
              type="button"
              onClick={() => setProfileOpen((o) => !o)}
              aria-haspopup="menu"
              aria-expanded={profileOpen}
              aria-label={`${user.name}, ${ROLE_LABEL[user.role]}: account menu`}
              className="flex items-center gap-2.5 rounded-full bg-white/70 p-1 pr-2 transition hover:bg-white 2xl:pr-3"
            >
              <span className="grid size-8 place-items-center rounded-full bg-slate-900 text-[11px] font-bold text-white">{initials(user.name)}</span>
              <span className="hidden text-left leading-tight 2xl:block">
                <span className="block whitespace-nowrap text-sm font-bold">{user.name}</span>
                <span className="block font-mono text-[10px] uppercase tracking-wider text-slate-600">{ROLE_LABEL[user.role]}</span>
              </span>
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden className={`text-slate-600 transition ${profileOpen ? "rotate-180" : ""}`}>
                <path d="M3 4.5l3 3 3-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            {profileOpen && (
              <div role="menu" className="absolute right-0 top-full mt-2 w-60 overflow-hidden rounded-xl border border-slate-200 bg-white py-1.5 shadow-xl shadow-slate-900/15">
                <div className="border-b border-slate-100 px-4 pb-2.5 pt-1.5">
                  <p className="text-sm font-bold">{user.name}</p>
                  <p className="font-mono text-[10px] uppercase tracking-wider text-slate-500">{ROLE_LABEL[user.role]}</p>
                </div>
                {profileLinks.map((l) => (
                  <Link key={l.href} role="menuitem" href={l.href} className="block px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 hover:text-slate-900">
                    {l.label}
                  </Link>
                ))}
                <button role="menuitem" type="button" onClick={logout} className="block w-full px-4 py-2 text-left text-sm font-semibold text-slate-700 hover:bg-slate-50 hover:text-slate-900">
                  Sign out
                </button>
              </div>
            )}
          </div>
          <button
            type="button"
            className="grid size-10 place-items-center rounded-lg text-slate-800 hover:bg-slate-900/10 lg:hidden"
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
        <nav id="mobile-menu" aria-label="Mobile" className="border-t border-slate-400/60 px-5 py-3 lg:hidden">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              onClick={() => setMenuOpen(false)}
              aria-current={isActive(l) ? "page" : undefined}
              className={`block rounded-lg px-3 py-3 font-semibold ${
                isActive(l) ? "bg-slate-900 text-white" : "text-slate-700"
              }`}
            >
              {l.label}
            </Link>
          ))}
          {profileLinks.map((l) => (
            <Link key={l.href} href={l.href} onClick={() => setMenuOpen(false)} className="block rounded-lg px-3 py-3 font-semibold text-slate-700">
              {l.label}
            </Link>
          ))}
        </nav>
      )}
    </header>
  );
}
