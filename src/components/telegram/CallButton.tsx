"use client";
import { useState } from "react";
import { texts } from "@/lib/telegram/texts";
export default function CallButton({ matchId, called = false, disabled = false }: { matchId: string; called?: boolean; disabled?: boolean }) {
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState(false);
  return <span>
    <button type="button" title={texts.callOnlineOnly} disabled={disabled || pending || called || done} className="rounded border px-2 py-1 text-sm disabled:opacity-50" onClick={async () => {
      setPending(true); setError(false);
      try {
        const response = await fetch("/api/matches/call", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ matchId }), signal: AbortSignal.timeout(8000) });
        if (!response.ok) throw new Error("Call failed");
        setDone(true);
      } catch { setError(true); }
      finally { setPending(false); }
    }}>{pending ? texts.calling : called || done ? texts.called : texts.call}</button>
    {error && <span role="alert" className="ml-2 text-sm text-red-600">{texts.callFailed}</span>}
  </span>;
}
