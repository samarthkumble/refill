"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function StartDemo({ label = "Open the live demo", emergency = false, plain = false }: { label?: string; emergency?: boolean; plain?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const start = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await fetch("/api/demo", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ emergency }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      router.push(`/c/${j.clinicId}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };
  return (
    <>
      <button className={plain ? "btn" : "btn primary"} onClick={start} disabled={busy}>{busy ? "Setting up your clinic…" : label}</button>
      {err && <span className="err">Couldn&apos;t start the demo: {err}</span>}
    </>
  );
}
