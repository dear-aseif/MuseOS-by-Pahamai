"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";

export function SatpamToggle({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function toggle() {
    setBusy(true);
    try {
      await fetch("/api/satpam/toggle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !enabled }),
      });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="text-right">
      <div className="mb-2 text-[13px] text-slate-500">
        Kill switch: pilot {enabled ? "berjalan" : "mati"}
      </div>
      <Button
        variant={enabled ? "secondary-destructive" : "primary"}
        onClick={toggle}
        disabled={busy}
      >
        {enabled ? "Matikan Pilot" : "Nyalakan Pilot"}
      </Button>
    </div>
  );
}
