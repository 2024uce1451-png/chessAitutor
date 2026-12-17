import type { NextConfig } from "next";

/**
 * Fully static export: the web app has no server-side code, so the same build
 * can be hosted on any static host and loaded by the Electron shell.
 * The Stockfish WASM files are copied into public/engines by scripts/copy-engine.mjs.
 */
const config: NextConfig = {
  output: "export",
  reactStrictMode: true,
  transpilePackages: ["@chessmind/core", "@chessmind/engine", "@chessmind/ui", "@chessmind/ai", "@chessmind/storage", "@chessmind/analysis"],
  images: { unoptimized: true },
};

export default config;
