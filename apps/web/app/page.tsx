"use client";

import { useEffect, useState } from "react";
import { ChessMindApp, type EngineChoice } from "@chessmind/ui";
import { hashCapMb, platformEngines, platformLabel } from "../src/engine";
import { DesktopEnginePanel } from "../src/DesktopEnginePanel";
import { openLocalDb } from "../src/db";

export default function Page() {
  // The engines only exist in the browser; render after mount to avoid SSR/export mismatch.
  const [env, setEnv] = useState<{ label: string; engines: EngineChoice[]; hashCap: number } | null>(null);
  useEffect(() => setEnv({ label: platformLabel(), engines: platformEngines(), hashCap: hashCapMb() }), []);
  if (!env) return <p style={{ padding: 16 }}>Loading ChessMind…</p>;
  const sf = window.chessmindDesktop?.stockfish;
  return (
    <ChessMindApp
      engines={env.engines}
      platformLabel={env.label}
      hashCapMb={env.hashCap}
      openDb={openLocalDb}
      platformSettings={sf ? <DesktopEnginePanel api={sf} /> : undefined}
    />
  );
}
