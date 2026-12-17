"use client";

import { useEffect, useState } from "react";
import { AnalysisApp } from "@chessmind/ui";
import { createPlatformEngine, hashCapMb, platformLabel } from "../src/engine";

export default function Page() {
  // The engine only exists in the browser; render after mount to avoid SSR/export mismatch.
  const [label, setLabel] = useState<string | null>(null);
  useEffect(() => setLabel(platformLabel()), []);
  if (!label) return <p style={{ padding: 16 }}>Loading ChessMind…</p>;
  return <AnalysisApp createEngine={createPlatformEngine} platformLabel={label} hashCapMb={hashCapMb()} />;
}
