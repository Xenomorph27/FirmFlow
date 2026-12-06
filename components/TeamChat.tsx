"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { call } from "@/lib/client";
import { initials } from "@/lib/format";
import type { Channel, ChatMessage } from "@/lib/chat";
import { buttonClass, inputClass } from "./ui";

type Person = { id: number; name: string; role: string; title: string; roleLabel: string };

const POLL_MS = 3000;
const AVATAR = ["bg-indigo-600", "bg-emerald-600", "bg-rose-600", "bg-amber-600", "bg-sky-600", "bg-fuchsia-600", "bg-teal-600"];
const avatarColor = (id: number) => AVATAR[id % AVATAR.length];

const timeOf = (ms: number) => new Date(ms).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
const dayOf = (ms: number) => {
  const d = new Date(ms);
  const today = new Date();
  const y = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" });
};

/** Highlights @mentions and links ticket numbers (T-0002) to the ticket. */
function Body({ text, people, me }: { text: string; people: { name: string }[]; me: string }) {
  const names = [me, ...people.map((p) => p.name)].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`(@(?:${names.join("|")})|\\bT-\\d{4}\\b)`, "g");
  const parts: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > last) parts.push(text.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith("@"))
      parts.push(
        <span key={m.index} className={`rounded px-1 font-semibold ${tok.slice(1) === me ? "bg-amber-100 text-amber-900" : "bg-indigo-50 text-indigo-700"}`}>
          {tok}
        </span>,
      );
    else
      parts.push(
        <Link key={m.index} href={`/tickets/${Number(tok.slice(2))}`} className="font-mono font-semibold text-indigo-700 hover:underline">
          {tok}
        </Link>,
      );
    last = m.index! + tok.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <p className="whitespace-pre-wrap break-words leading-relaxed text-slate-800">{parts}</p>;
}

export function TeamChat({
  me,
  initialChannels,
  initialMessages,
  currentId,
  people,
}: {
  me: { id: number; name: string };
  initialChannels: Channel[];
  initialMessages: ChatMessage[];
  currentId: number | null;
  people: Person[];
}) {
  const router = useRouter();
  const [channels, setChannels] = useState(initialChannels);
  const [msgs, setMsgs] = useState(initialMessages);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [adding, setAdding] = useState<"" | "channel" | "dm">("");
  const [newName, setNewName] = useState("");
  const [newTopic, setNewTopic] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const lastId = msgs.length ? msgs[msgs.length - 1].id : 0;
  const current = channels.find((c) => c.id === currentId) ?? null;

  // Server props change when switching conversations.
  useEffect(() => setMsgs(initialMessages), [initialMessages]);
  useEffect(() => setChannels(initialChannels), [initialChannels]);

  // Keep the view pinned to the newest message unless the reader has scrolled up.
  useEffect(() => {
    const el = box.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [msgs]);
  useEffect(() => {
    atBottom.current = true;
    const el = box.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [currentId]);

  const poll = useCallback(async () => {
    if (document.hidden) return;
    try {
      if (currentId) {
        const { messages } = await call<{ messages: ChatMessage[] }>(`/api/chat/${currentId}?after=${lastId}`, "GET");
        if (messages.length) setMsgs((m) => [...m, ...messages.filter((x) => !m.some((y) => y.id === x.id))]);
      }
      const { channels: list } = await call<{ channels: Channel[] }>("/api/chat", "GET");
      setChannels(list.map((c) => (c.id === currentId ? { ...c, unread: 0 } : c)));
    } catch {
      /* a missed poll is retried in a few seconds */
    }
  }, [currentId, lastId]);

  useEffect(() => {
    const t = setInterval(poll, POLL_MS);
    return () => clearInterval(t);
  }, [poll]);

  async function send() {
    const body = text.trim();
    if (!body || !currentId || sending) return;
    setSending(true);
    setError("");
    try {
      const { message } = await call<{ message: ChatMessage }>(`/api/chat/${currentId}`, "POST", { body });
      atBottom.current = true;
      setMsgs((m) => [...m, message]);
      setText("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  }

  async function create() {
    setError("");
    try {
      const { id } = await call<{ id: number }>("/api/chat", "POST", { name: newName, topic: newTopic });
      setAdding("");
      setNewName("");
      setNewTopic("");
      router.push(`/chat?c=${id}`);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function dmWith(userId: number) {
    setError("");
    try {
      const { id } = await call<{ id: number }>("/api/chat", "POST", { userId });
      setAdding("");
      router.push(`/chat?c=${id}`);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const title = (c: Channel) => (c.kind === "dm" ? (c.other_name ?? "Direct message") : `# ${c.name}`);
  const publicChannels = channels.filter((c) => c.kind === "channel");
  const dms = channels.filter((c) => c.kind === "dm");

  const Item = ({ c }: { c: Channel }) => {
    const on = c.id === currentId;
    return (
      <Link
        href={`/chat?c=${c.id}`}
        aria-current={on ? "page" : undefined}
        className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm transition-colors ${
          on ? "bg-slate-900 text-white" : c.unread ? "font-bold text-slate-900 hover:bg-slate-100" : "text-slate-600 hover:bg-slate-100"
        }`}
      >
        {c.kind === "dm" ? (
          <span className={`grid size-5 shrink-0 place-items-center rounded-full text-[9px] font-bold text-white ${avatarColor(c.other_id ?? 0)}`}>
            {initials(c.other_name ?? "?")}
          </span>
        ) : (
          <span className={`w-5 shrink-0 text-center ${on ? "text-slate-300" : "text-slate-400"}`}>#</span>
        )}
        <span className="min-w-0 flex-1 truncate">{c.kind === "dm" ? c.other_name : c.name}</span>
        {c.unread > 0 && !on && <span className="rounded-full bg-rose-600 px-1.5 font-mono text-[10px] font-bold text-white">{c.unread}</span>}
      </Link>
    );
  };

  return (
    <div className="grid h-[calc(100vh-15rem)] min-h-[32rem] grid-cols-1 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm md:grid-cols-[16rem_minmax(0,1fr)]">
      {/* Sidebar */}
      <aside className="hidden flex-col border-r border-slate-100 bg-slate-50/70 md:flex">
        <div className="border-b border-slate-100 px-4 py-3.5">
          <p className="font-bold">Team chat</p>
          <p className="text-xs text-slate-500">Everyone in the firm</p>
        </div>
        <nav aria-label="Conversations" className="min-h-0 flex-1 space-y-5 overflow-y-auto p-3">
          <div>
            <div className="mb-1 flex items-center justify-between px-2.5">
              <p className="font-mono text-[11px] uppercase tracking-wider text-slate-500">Channels</p>
              <button type="button" onClick={() => setAdding(adding === "channel" ? "" : "channel")} aria-label="New channel" className="text-lg leading-none text-slate-500 hover:text-slate-900">
                +
              </button>
            </div>
            {publicChannels.map((c) => (
              <Item key={c.id} c={c} />
            ))}
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between px-2.5">
              <p className="font-mono text-[11px] uppercase tracking-wider text-slate-500">Direct messages</p>
              <button type="button" onClick={() => setAdding(adding === "dm" ? "" : "dm")} aria-label="New direct message" className="text-lg leading-none text-slate-500 hover:text-slate-900">
                +
              </button>
            </div>
            {dms.map((c) => (
              <Item key={c.id} c={c} />
            ))}
            {dms.length === 0 && <p className="px-2.5 text-xs text-slate-500">None yet. Press + to message someone.</p>}
          </div>
        </nav>
      </aside>

      {/* Conversation */}
      <section className="flex min-h-0 min-w-0 flex-col">
        <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
          <div className="min-w-0">
            <p className="truncate font-bold">{current ? title(current) : "No conversation"}</p>
            <p className="truncate text-xs text-slate-500">
              {current?.kind === "dm" ? `Direct message · only you and ${current.other_name} can see this` : current?.topic || "Visible to everyone in the firm"}
            </p>
          </div>
          {/* Small screens: pick a conversation here. */}
          <select
            aria-label="Conversation"
            value={currentId ?? ""}
            onChange={(e) => router.push(`/chat?c=${e.target.value}`)}
            className="max-w-[45%] shrink-0 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm md:hidden"
          >
            {channels.map((c) => (
              <option key={c.id} value={c.id}>
                {title(c)}
                {c.unread ? ` (${c.unread})` : ""}
              </option>
            ))}
          </select>
        </header>

        {adding && (
          <div className="border-b border-slate-100 bg-slate-50 px-5 py-4">
            {adding === "channel" ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  create();
                }}
                className="flex flex-wrap items-end gap-3"
              >
                <label className="text-sm font-medium">
                  Channel name
                  <input autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. tds-desk" className={`${inputClass} w-48`} />
                </label>
                <label className="min-w-48 flex-1 text-sm font-medium">
                  What it&apos;s for
                  <input value={newTopic} onChange={(e) => setNewTopic(e.target.value)} placeholder="TDS returns and TRACES notices" className={inputClass} />
                </label>
                <button className={buttonClass.dark}>Create channel</button>
                <button type="button" onClick={() => setAdding("")} className={buttonClass.ghost}>
                  Cancel
                </button>
              </form>
            ) : (
              <div>
                <p className="mb-2 text-sm font-medium">Message someone</p>
                <div className="flex flex-wrap gap-2">
                  {people.map((p) => (
                    <button key={p.id} type="button" onClick={() => dmWith(p.id)} className="flex items-center gap-2 rounded-full border border-slate-200 bg-white py-1 pl-1 pr-3 text-sm hover:border-slate-400">
                      <span className={`grid size-6 place-items-center rounded-full text-[10px] font-bold text-white ${avatarColor(p.id)}`}>{initials(p.name)}</span>
                      <span className="font-semibold">{p.name}</span>
                      <span className="text-xs text-slate-500">{p.roleLabel}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <div
          ref={box}
          onScroll={(e) => {
            const el = e.currentTarget;
            atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
          }}
          className="min-h-0 flex-1 overflow-y-auto px-5 py-4"
          aria-live="polite"
        >
          {msgs.length === 0 && <p className="py-10 text-center text-sm text-slate-500">No messages yet. Say hello.</p>}
          {msgs.map((m, i) => {
            const prev = msgs[i - 1];
            const newDay = !prev || dayOf(prev.created_at) !== dayOf(m.created_at);
            const grouped = !newDay && prev && prev.user_id === m.user_id && m.created_at - prev.created_at < 5 * 60_000;
            return (
              <Fragment key={m.id}>
                {newDay && (
                  <div className="my-4 flex items-center gap-3 text-xs font-semibold text-slate-500">
                    <span className="h-px flex-1 bg-slate-200" />
                    {dayOf(m.created_at)}
                    <span className="h-px flex-1 bg-slate-200" />
                  </div>
                )}
                <div className={`group flex gap-3 rounded-lg px-2 hover:bg-slate-50 ${grouped ? "py-0.5" : "mt-2 py-1.5"}`}>
                  {grouped ? (
                    <span className="w-9 shrink-0 pt-1 text-right font-mono text-[10px] text-transparent group-hover:text-slate-400">{timeOf(m.created_at)}</span>
                  ) : (
                    <span className={`grid size-9 shrink-0 place-items-center rounded-lg text-xs font-bold text-white ${avatarColor(m.user_id)}`}>{initials(m.name)}</span>
                  )}
                  <div className="min-w-0 flex-1">
                    {!grouped && (
                      <p className="flex items-baseline gap-2">
                        <span className="font-bold">{m.user_id === me.id ? `${m.name} (you)` : m.name}</span>
                        <span className="font-mono text-[11px] text-slate-500">{timeOf(m.created_at)}</span>
                      </p>
                    )}
                    <Body text={m.body} people={people} me={me.name} />
                  </div>
                </div>
              </Fragment>
            );
          })}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
          className="border-t border-slate-100 p-4"
        >
          {error && (
            <p role="alert" className="mb-3 rounded-lg bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <textarea
              aria-label="Message"
              rows={2}
              value={text}
              disabled={!current}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              placeholder={current ? `Message ${title(current)} (Enter to send, Shift+Enter for a new line; @Name to mention, T-0002 to link a ticket)` : ""}
              className={`${inputClass} !mt-0 resize-none`}
            />
            <button disabled={sending || !text.trim() || !current} className={`${buttonClass.primary} self-stretch`}>
              Send
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
