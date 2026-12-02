"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function StartDemo({ label = "Open the live demo" }: { label?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const start = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await fetch("/api/demo", { method: "POST" });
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
      <button className="btn primary" onClick={start} disabled={busy}>{busy ? "Setting up your clinic…" : label}</button>
      {err && <span className="err">Couldn&apos;t start the demo: {err}</span>}
    </>
  );
}
