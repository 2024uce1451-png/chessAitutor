import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { StockfishManager, expectedDigest, pickAsset, type Release } from "../src/stockfish-manager";
import { resolveEngine } from "../src/engine-resolver";

const DL = "https://github.com/official-stockfish/Stockfish/releases/download/sf_19/";
const release: Release = {
  tag_name: "sf_19",
  assets: [
    "stockfish-windows-x86-64-universal.zip",
    "stockfish-windows-arm64-universal.zip",
    "stockfish-linux-x86-64-universal.tar.gz",
    "stockfish-linux-arm64-universal.tar.gz",
    "stockfish-macos-universal.tar.gz",
  ].map((name) => ({ name, browser_download_url: DL + name, size: 1, digest: null })),
};

describe("native Stockfish manager", () => {
  it("picks the official universal build for the platform", () => {
    expect(pickAsset(release, "win32", "x64")?.name).toBe("stockfish-windows-x86-64-universal.zip");
    expect(pickAsset(release, "win32", "arm64")?.name).toBe("stockfish-windows-arm64-universal.zip");
    expect(pickAsset(release, "linux", "x64")?.name).toBe("stockfish-linux-x86-64-universal.tar.gz");
    expect(pickAsset(release, "darwin", "arm64")?.name).toBe("stockfish-macos-universal.tar.gz");
    expect(pickAsset(release, "win32", "ia32")).toBeNull();
    const evil = { tag_name: "x", assets: [{ name: "stockfish-linux-x86-64-universal.tar.gz", browser_download_url: "https://evil.example/sf.tar.gz", size: 1 }] };
    expect(pickAsset(evil, "linux", "x64")).toBeNull();
  });

  it("requires a checksum and rejects conflicting ones", () => {
    const a = release.assets[0]!;
    expect(expectedDigest("sf_19", a)).toEqual({ sha256: "3c8bf1f9ea66a09350a40df4f632288285ac206d99f33ab5842c408fc30b48a7" });
    expect(expectedDigest("sf_19", { ...a, digest: `sha256:${"0".repeat(64)}` })).toHaveProperty("error");
    expect(expectedDigest("sf_99", a)).toHaveProperty("error");
    expect(expectedDigest("sf_99", { ...a, digest: `sha256:${"a".repeat(64)}` })).toEqual({ sha256: "a".repeat(64) });
  });

  function fakeRelease(content: Buffer, digest: string) {
    const name = "stockfish-linux-x86-64-universal.tar.gz";
    const rel: Release = { tag_name: "sf_test", assets: [{ name, browser_download_url: DL + name, size: content.length, digest: `sha256:${digest}` }] };
    const fetchFn = (async (url: string) => {
      if (url.includes("api.github.com")) return new Response(JSON.stringify(rel), { status: 200 });
      return new Response(new Uint8Array(content), { status: 200 });
    }) as unknown as typeof fetch;
    return fetchFn;
  }

  function makeArchive(): Buffer {
    const src = mkdtempSync(join(tmpdir(), "sfsrc-"));
    mkdirSync(join(src, "stockfish"));
    writeFileSync(join(src, "stockfish", "stockfish-ubuntu-x86-64"), "#!/bin/sh\necho fake\n");
    writeFileSync(join(src, "stockfish", "README.md"), "readme");
    const out = join(src, "a.tar.gz");
    execFileSync("tar", ["-czf", out, "-C", src, "stockfish"]);
    return readFileSync(out);
  }

  it("downloads, verifies, installs and is picked up by the resolver", async () => {
    const archive = makeArchive();
    const sha = createHash("sha256").update(archive).digest("hex");
    const dataDir = mkdtempSync(join(tmpdir(), "sfdata-"));
    const phases: string[] = [];
    const m = new StockfishManager({ dataDir, platform: "linux", arch: "x64", fetch: fakeRelease(archive, sha), onProgress: (p) => phases.push(p.phase) });
    const inst = await m.install();
    expect(inst.tag).toBe("sf_test");
    expect(existsSync(inst.path)).toBe(true);
    expect(m.installed()?.path).toBe(inst.path);
    expect(phases).toContain("Verifying checksum");
    const r = resolveEngine({ managedPath: inst.path, bundledDir: "/none", platform: "linux", execPath: "/e" });
    expect(r).toMatchObject({ kind: "native", command: inst.path });
    m.remove();
    expect(m.installed()).toBeNull();
  });

  it("refuses an archive whose checksum does not match", async () => {
    const archive = makeArchive();
    const dataDir = mkdtempSync(join(tmpdir(), "sfdata-"));
    const m = new StockfishManager({ dataDir, platform: "linux", arch: "x64", fetch: fakeRelease(archive, "b".repeat(64)) });
    await expect(m.install()).rejects.toThrow(/Checksum mismatch/);
    expect(m.installed()).toBeNull();
  });
});
