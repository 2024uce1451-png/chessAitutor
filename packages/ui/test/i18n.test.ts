import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { localeDict, makeT, translate, UI_LANGS } from "../src/i18n";

/** Every folder with interface code: the shared UI and the web/desktop shell. */
const SRC_DIRS = [join(__dirname, "../src"), join(__dirname, "../../../apps/web/src"), join(__dirname, "../../../apps/web/app")];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return f === "locales" ? [] : files(p);
    return /\.tsx?$/.test(f) ? [p] : [];
  });
}

const STR = String.raw`"((?:[^"\\]|\\.)*)"`;
const unescape = (s: string) => JSON.parse(`"${s}"`) as string;

/** Every English key used in the interface: t("..."), tr("..."), tk("...") and both forms of t.n(count, "...", "..."). */
export function usedKeys(): Map<string, string> {
  const keys = new Map<string, string>();
  for (const f of SRC_DIRS.flatMap(files)) {
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(new RegExp(String.raw`\b(?:t|tr|tk)\(\s*${STR}`, "g"))) keys.set(unescape(m[1]!), f);
    for (const m of src.matchAll(new RegExp(String.raw`\bt\.n\([^,]+,\s*${STR},\s*${STR}`, "g"))) {
      keys.set(unescape(m[1]!), f);
      keys.set(unescape(m[2]!), f);
    }
  }
  return keys;
}

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("interface translations", () => {
  const keys = usedKeys();

  it("finds the interface strings", () => {
    expect(keys.size).toBeGreaterThan(50);
  });

  it("never builds a key from a template literal", () => {
    for (const f of SRC_DIRS.flatMap(files)) {
      const src = readFileSync(f, "utf8");
      expect(src.match(/\b(?:t|tr|tk)\(\s*`[^`]*\$\{/), f).toBeNull();
    }
  });

  for (const lang of ["hi", "es", "fr", "de", "pt", "ru", "zh"]) {
    it(`${lang} translates every interface string`, () => {
      const dict = localeDict(lang)!;
      const missing = [...keys.keys()].filter((k) => !(k in dict));
      expect(missing).toEqual([]);
    });
    it(`${lang} has no stale entries and keeps every placeholder`, () => {
      const dict = localeDict(lang)!;
      expect(Object.keys(dict).filter((k) => !keys.has(k))).toEqual([]);
      for (const [en, tr] of Object.entries(dict)) expect(placeholders(tr), en).toEqual(placeholders(en));
    });
  }

  it("lists Hindi and falls back to English for unknown strings", () => {
    expect(UI_LANGS.some((l) => l.id === "hi")).toBe(true);
    expect(translate("hi", "not a key {x}", { x: 1 })).toBe("not a key 1");
    expect(makeT("hi").n(1, "{n} game", "{n} games")).toMatch(/1/);
  });
});

describe("coach language", () => {
  it("follows the interface by default and keeps an explicit choice", async () => {
    const { coachLanguage, parseAiPrefs } = await import("../src/aiPrefs");
    expect(parseAiPrefs("{}").language).toBe("auto");
    expect(coachLanguage(parseAiPrefs("{}"), "hi")).toBe("hi");
    expect(coachLanguage(parseAiPrefs('{"language":"en"}'), "hi")).toBe("en");
    expect(coachLanguage(parseAiPrefs('{"language":"auto"}'), "xx")).toBe("en");
  });
});
