import { requireUser } from "@/lib/auth";
import { chatPeople, listChannels, markRead, messages } from "@/lib/chat";
import { ROLE_LABEL } from "@/lib/format";
import { TeamChat } from "@/components/TeamChat";

export const metadata = { title: "Chat" };

export default async function ChatPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const user = await requireUser();
  const { c } = await searchParams;
  const channels = listChannels(user);
  const current = channels.find((x) => x.id === Number(c)) ?? channels.find((x) => x.name === "general") ?? channels[0] ?? null;
  const initial = current ? messages(user, current.id) : [];
  if (current && initial.length) markRead(user, current.id, initial[initial.length - 1].id);
  return (
    <TeamChat
      me={{ id: user.id, name: user.name }}
      initialChannels={channels.map((x) => (x.id === current?.id ? { ...x, unread: 0 } : x))}
      initialMessages={initial}
      currentId={current?.id ?? null}
      people={chatPeople(user).map((p) => ({ ...p, roleLabel: ROLE_LABEL[p.role as keyof typeof ROLE_LABEL] ?? p.role }))}
    />
  );
}
