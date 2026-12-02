import { subscriptionLink } from "@/lib/telegram/token";
import { texts } from "@/lib/telegram/texts";
export default function SubscribeLink({ athleteId, coachId }: { athleteId?: string; coachId?: string }) {
  const id = athleteId ?? coachId;
  const href = id ? subscriptionLink({ kind: athleteId ? "a" : "c", id }) : null;
  if (!href) return null;
  return <a href={href} target="_blank" rel="noopener noreferrer" className="my-2 block text-sm text-blue-500 underline">{athleteId ? texts.subscribe : texts.subscribeAll}</a>;
}
