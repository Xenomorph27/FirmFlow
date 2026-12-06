import { redirect } from "next/navigation";

/** The agent is now part of the AI Assistant. */
export default function AgentPage() {
  redirect("/assistant?mode=firm");
}
