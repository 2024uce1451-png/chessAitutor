import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, chmodSync, renameSync } from "node:fs";
import { join, relative, sep } from "node:path";

/**
 * Native Stockfish manager for the desktop app: finds the official release for
 * this platform, downloads it from GitHub, verifies its SHA-256 and installs it
 * under the user's data folder.
 *
 * Security rules:
 *  - Only the official repository is used, and only HTTPS GitHub URLs.
 *  - The archive's SHA-256 must match the digest GitHub publishes for the
 *    asset; for known releases it must also match the digest pinned below.
 *  - Nothing runs until the checksum has been verified.
 */

export const RELEASES_API = "https://api.github.com/repos/official-stockfish/Stockfish/releases/latest";
const DOWNLOAD_PREFIX = "https://github.com/official-stockfish/Stockfish/releases/download/";

/** SHA-256 of official sf_19 archives, as published on the release page (defence in depth). */
export const PINNED_DIGESTS: Record<string, string> = {
  "sf_19/stockfish-windows-x86-64-universal.zip": "3c8bf1f9ea66a09350a40df4f632288285ac206d99f33ab5842c408fc30b48a7",
  "sf_19/stockfish-windows-arm64-universal.zip": "8372ad3f0d7276deb2c70f801f541ec7db463219fc6d9c7592864e542aa4f401",
  "sf_19/stockfish-linux-x86-64-universal.tar.gz": "9defc0d4e55d49c65a6d042f3e571a39fcea499ade6dbe741b53b8c65e03611f",
  "sf_19/stockfish-linux-arm64-universal.tar.gz": "fe26cfd1d9db4c8af3d21e24d9ff34cacb31c1f940085a7583da11796f2bac01",
  "sf_19/stockfish-macos-universal.tar.gz": "a1f0e3bcc5a6927a11fe6fc8e54a779754645f3c2bae2cf13420fd1957adaa77",
};

export interface ReleaseAsset {
  name: string;
  browser_download_url: string;
  size: number;
  /** "sha256:<hex>" on current GitHub releases. */
  digest?: string | null;
}

export interface Release {
  tag_name: string;
  assets: ReleaseAsset[];
}

/**
 * The asset for this platform. Since Stockfish 18 the official builds are
 * "universal": one binary that detects the CPU's features (SSE, AVX2,
 * AVX-512, VNNI, NEON…) when it starts and uses the fastest code path, so we
 * only choose by operating system and architecture.
 */
export function pickAsset(release: Release, platform: NodeJS.Platform, arch: string): ReleaseAsset | null {
  const os = platform === "win32" ? "windows" : platform === "darwin" ? "macos" : platform === "linux" ? "linux" : null;
  if (!os) return null;
  const cpu = arch === "x64" ? "x86-64" : arch === "arm64" ? "arm64" : null;
  const candidates = release.assets.filter((a) => {
    if (!a.browser_download_url.startsWith(DOWNLOAD_PREFIX)) return false;
    if (os === "macos") return /^stockfish-macos-.*\.tar\.gz$/.test(a.name);
    return cpu !== null && a.name.startsWith(`stockfish-${os}-${cpu}`) && /\.(zip|tar\.gz)$/.test(a.name);
  });
  // Prefer the universal build; otherwise the plain (most compatible) one.
  return (
    candidates.find((a) => a.name.includes("universal")) ??
    candidates.find((a) => a.name === `stockfish-${os}-${cpu}.zip` || a.name === `stockfish-${os}-${cpu}.tar.gz`) ??
    null
  );
}

/** The digest the archive must have, or an error if GitHub's and the pinned digest disagree. */
export function expectedDigest(tag: string, asset: ReleaseAsset): { sha256: string } | { error: string } {
  const published = asset.digest?.startsWith("sha256:") ? asset.digest.slice(7).toLowerCase() : null;
  const pinned = PINNED_DIGESTS[`${tag}/${asset.name}`];
  if (published && pinned && published !== pinned) return { error: `Published checksum for ${asset.name} does not match the pinned one` };
  const sha = published ?? pinned;
  if (!sha || !/^[0-9a-f]{64}$/.test(sha)) return { error: `No checksum is published for ${asset.name}; refusing to install it` };
  return { sha256: sha };
}

export function sha256File(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = createHash("sha256");
    createReadStream(path)
      .on("data", (d) => h.update(d))
      .on("error", reject)
      .on("end", () => resolve(h.digest("hex")));
  });
}

export interface InstalledEngine {
  tag: string;
  asset: string;
  sha256: string;
  path: string;
  installedAt: string;
}

export interface ManagerDeps {
  dataDir: string;
  platform: NodeJS.Platform;
  arch: string;
  fetch: typeof fetch;
  /** Extracts an archive into a folder (defaults to the system `tar`, which reads .zip on Windows 10+). */
  extract?: (archive: string, into: string) => Promise<void>;
  onProgress?: (p: { phase: string; received?: number; total?: number }) => void;
}

function defaultExtract(archive: string, into: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn("tar", ["-xf", archive, "-C", into], { stdio: "ignore", windowsHide: true });
    p.on("error", reject);
    p.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`tar exited with code ${code}`))));
  });
}

/** Finds the engine executable inside an extracted release folder. */
export function findExecutable(dir: string, platform: NodeJS.Platform): string | null {
  const out: { path: string; size: number }[] = [];
  const walk = (d: string, depth: number) => {
    if (depth > 4) return;
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      const st = statSync(p);
      if (st.isDirectory()) walk(p, depth + 1);
      else if (/^stockfish/i.test(name) && (platform === "win32" ? /\.exe$/i.test(name) : !name.includes("."))) out.push({ path: p, size: st.size });
    }
  };
  walk(dir, 0);
  out.sort((a, b) => b.size - a.size);
  return out[0]?.path ?? null;
}

export class StockfishManager {
  constructor(private readonly deps: ManagerDeps) {}

  private get root() {
    return join(this.deps.dataDir, "engines");
  }
  private get manifestPath() {
    return join(this.root, "installed.json");
  }

  installed(): InstalledEngine | null {
    try {
      const m = JSON.parse(readFileSync(this.manifestPath, "utf8")) as InstalledEngine;
      // Only trust a path inside our own folder that still exists.
      const rel = relative(this.root, m.path);
      if (rel.startsWith("..") || rel.includes(`..${sep}`) || !existsSync(m.path)) return null;
      return m;
    } catch {
      return null;
    }
  }

  async latest(): Promise<{ tag: string; asset: ReleaseAsset } | { error: string }> {
    const res = await this.deps.fetch(RELEASES_API, { headers: { Accept: "application/vnd.github+json", "User-Agent": "ChessMind-AI" } });
    if (!res.ok) return { error: `GitHub answered ${res.status}` };
    const rel = (await res.json()) as Release;
    const asset = pickAsset(rel, this.deps.platform, this.deps.arch);
    if (!asset) return { error: `No official Stockfish build for ${this.deps.platform}/${this.deps.arch}` };
    return { tag: rel.tag_name, asset };
  }

  /** Downloads, verifies and installs the latest official release. */
  async install(): Promise<InstalledEngine> {
    const p = this.deps.onProgress ?? (() => {});
    p({ phase: "Checking the latest release" });
    const latest = await this.latest();
    if ("error" in latest) throw new Error(latest.error);
    const { tag, asset } = latest;
    const want = expectedDigest(tag, asset);
    if ("error" in want) throw new Error(want.error);

    mkdirSync(this.root, { recursive: true });
    const work = join(this.root, `.download-${Date.now()}`);
    mkdirSync(work, { recursive: true });
    try {
      const archive = join(work, asset.name);
      p({ phase: `Downloading ${asset.name}`, received: 0, total: asset.size });
      const res = await this.deps.fetch(asset.browser_download_url, { headers: { "User-Agent": "ChessMind-AI" } });
      if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`);
      const chunks: Uint8Array[] = [];
      let received = 0;
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        received += value.length;
        p({ phase: `Downloading ${asset.name}`, received, total: asset.size });
      }
      writeFileSync(archive, Buffer.concat(chunks));

      p({ phase: "Verifying checksum" });
      const got = await sha256File(archive);
      if (got !== want.sha256) throw new Error(`Checksum mismatch for ${asset.name}: expected ${want.sha256}, got ${got}. Nothing was installed.`);

      p({ phase: "Unpacking" });
      const unpack = join(work, "unpacked");
      mkdirSync(unpack);
      await (this.deps.extract ?? defaultExtract)(archive, unpack);
      const exe = findExecutable(unpack, this.deps.platform);
      if (!exe) throw new Error("The archive did not contain a Stockfish executable");

      const dest = join(this.root, tag);
      rmSync(dest, { recursive: true, force: true });
      mkdirSync(dest, { recursive: true });
      const finalPath = join(dest, this.deps.platform === "win32" ? "stockfish.exe" : "stockfish");
      renameSync(exe, finalPath);
      if (this.deps.platform !== "win32") chmodSync(finalPath, 0o755);
      const manifest: InstalledEngine = { tag, asset: asset.name, sha256: got, path: finalPath, installedAt: new Date().toISOString() };
      writeFileSync(this.manifestPath, JSON.stringify(manifest, null, 2));
      p({ phase: "Installed" });
      return manifest;
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }

  remove(): void {
    const m = this.installed();
    if (m) rmSync(join(this.root, m.tag), { recursive: true, force: true });
    rmSync(this.manifestPath, { force: true });
  }
}
