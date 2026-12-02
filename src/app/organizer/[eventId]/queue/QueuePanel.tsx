"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { queueAction } from "./actions";
import { queueTexts as t } from "@/lib/matQueue/texts";
import type { QueueCommand } from "@/lib/matQueue/service";

export type QueueView = {
  eventId: string;
  revision: number | null;
  restBouts: number;
  groupMedals: boolean;
  matsCount: number;
  categories: { id: string; label: string; mat: number | null; pinned: boolean; started: boolean }[];
  bouts: { id: string; categoryId: string; mat: number | null; order: number | null; status: string; a: string; b: string; round: number; bronze: boolean; callable: boolean; restMinutes: number }[];
};

export default function QueuePanel({ data }: { data: QueueView }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState("");
  useEffect(() => { const timer = setInterval(() => router.refresh(), 10000); return () => clearInterval(timer); }, [router]);
  function send(command: QueueCommand) {
    start(async () => {
      const result = await queueAction(data.eventId, data.revision, command);
      setMessage(result.error ?? t.saved);
      router.refresh();
    });
  }
  return <div className="space-y-6">
    <form className="flex flex-wrap items-end gap-4 rounded border p-3" action={form => send({ type: "recompute", restBouts: Number(form.get("rest")), groupMedals: form.get("medals") === "on" })}>
      <label>{t.rest}<input className="ml-2 w-16 rounded border p-1" name="rest" type="number" min={0} max={20} defaultValue={data.restBouts} required /></label>
      <label><input type="checkbox" name="medals" defaultChecked={data.groupMedals} /> {t.medals}</label>
      <button disabled={pending} className="rounded bg-blue-700 px-3 py-2 text-white disabled:opacity-50">{t.build}</button>
      <p className="w-full text-sm text-gray-600">{t.restHint}</p>
    </form>
    {message && <p role="status">{message}</p>}
    {data.revision === null && <p>{t.disabled}</p>}
    <div className="grid gap-4 lg:grid-cols-2">
      {Array.from({ length: data.matsCount }, (_, i) => i + 1).map(mat => {
        const bouts = data.bouts.filter(m => m.mat === mat).sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity));
        const running = bouts.find(m => m.status === "RUNNING");
        const waiting = bouts.filter(m => m.status !== "RUNNING");
        const card = (m: QueueView["bouts"][number], index: number) => <li key={m.id} className="space-y-2 rounded border p-3">
          <div className="text-sm text-gray-500">{index === -1 ? t.now : index === 0 ? t.next : t.following} · {t.round} {m.round}{m.bronze ? ` · ${t.bronze}` : ""}</div>
          <Link className="font-semibold text-blue-700" href={`/judge/${m.categoryId}`}>{m.a} — {m.b}</Link>
          <p className="text-sm">{data.categories.find(c => c.id === m.categoryId)?.label}</p>
          {m.restMinutes > 0 && <p className="text-amber-700">{t.pause}: ~{m.restMinutes} {t.minutes}</p>}
          {index >= 0 && <div className="flex gap-3">
            <button className="rounded border px-2 py-1 disabled:opacity-40" disabled={pending || !m.callable} onClick={() => send({ type: "call", matchId: m.id })}>{t.call}</button>
            <button className="rounded border px-2 py-1 disabled:opacity-40" disabled={pending || index === 0} onClick={() => send({ type: "move", matchId: m.id, direction: -1 })}>{t.up}</button>
            <button className="rounded border px-2 py-1 disabled:opacity-40" disabled={pending || index === waiting.length - 1} onClick={() => send({ type: "move", matchId: m.id, direction: 1 })}>{t.down}</button>
          </div>}
        </li>;
        return <section key={mat} className="space-y-3 rounded bg-gray-50 p-4">
          <h2 className="text-xl font-semibold">{t.mat} {mat}</h2>
          {!bouts.length && <p>{t.empty}</p>}
          <ul className="space-y-3">{running && card(running, -1)}{waiting.map(card)}</ul>
        </section>;
      })}
    </div>
    <div className="space-y-2">{data.categories.map(c => <form key={c.id} className="flex flex-wrap items-center gap-3 rounded border p-3" action={form => send({ type: "category", categoryId: c.id, matNumber: form.get("mat") === "auto" ? null : Number(form.get("mat")) })}>
      <span className="flex-1">{c.label} · {c.pinned ? t.pinned : t.automatic}</span>
      <select aria-label={t.mat} name="mat" defaultValue={c.pinned && c.mat ? c.mat : "auto"} disabled={pending || c.started} className="rounded border p-2">
        <option value="auto">{t.unpin}</option>
        {Array.from({ length: data.matsCount }, (_, i) => <option key={i + 1} value={i + 1}>{t.mat} {i + 1}</option>)}
      </select>
      <button disabled={pending || c.started} className="rounded border p-2 disabled:opacity-40">{t.move}</button>
    </form>)}</div>
  </div>;
}
