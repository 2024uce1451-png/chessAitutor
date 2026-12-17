import type { EngineScore, UciInfo, UciMessage, UciOptionDef } from "./types";

const INT_FIELDS = new Set([
  "depth",
  "seldepth",
  "multipv",
  "nodes",
  "nps",
  "hashfull",
  "tbhits",
  "time",
  "currmovenumber",
]);

function toInt(s: string | undefined): number | undefined {
  if (s === undefined || !/^-?\d+$/.test(s)) return undefined;
  return Number(s);
}

/** Parses the tokens after `info`. Unknown tokens are skipped, never guessed. */
export function parseInfo(tokens: string[]): UciInfo {
  const info: UciInfo = {};
  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i]!;
    if (INT_FIELDS.has(t)) {
      const v = toInt(tokens[i + 1]);
      if (v !== undefined) (info as Record<string, number>)[t] = v;
      i += 2;
    } else if (t === "score") {
      const kind = tokens[i + 1];
      const v = toInt(tokens[i + 2]);
      i += 3;
      if ((kind === "cp" || kind === "mate") && v !== undefined) {
        const score: EngineScore = { kind, value: v };
        if (tokens[i] === "lowerbound") {
          score.bound = "lower";
          i++;
        } else if (tokens[i] === "upperbound") {
          score.bound = "upper";
          i++;
        }
        info.score = score;
      }
    } else if (t === "wdl") {
      const w = toInt(tokens[i + 1]);
      const d = toInt(tokens[i + 2]);
      const l = toInt(tokens[i + 3]);
      if (w !== undefined && d !== undefined && l !== undefined) info.wdl = { win: w, draw: d, loss: l };
      i += 4;
    } else if (t === "currmove") {
      if (tokens[i + 1]) info.currmove = tokens[i + 1];
      i += 2;
    } else if (t === "pv") {
      // pv runs until the next known keyword (Stockfish puts it last, but be safe).
      const pv: string[] = [];
      i++;
      while (i < tokens.length && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(tokens[i]!)) pv.push(tokens[i++]!);
      info.pv = pv;
    } else if (t === "string") {
      info.string = tokens.slice(i + 1).join(" ");
      break;
    } else {
      i++;
    }
  }
  return info;
}

function parseOption(rest: string): UciOptionDef | null {
  // option name <name...> type <t> [default <x...>] [min <n>] [max <n>] [var <v>]*
  const m = /^name (.+?) type (check|spin|combo|button|string)(?: (.*))?$/.exec(rest);
  if (!m) return null;
  const opt: UciOptionDef = { name: m[1]!, type: m[2] as UciOptionDef["type"] };
  const tail = m[3] ?? "";
  const re = /(default|min|max|var)(?: (.*?))?(?= (?:default|min|max|var)(?: |$)|$)/g;
  let mm: RegExpExecArray | null;
  while ((mm = re.exec(tail))) {
    const key = mm[1]!;
    const val = mm[2] ?? "";
    if (key === "default") opt.default = val === "<empty>" ? "" : val;
    else if (key === "min") opt.min = Number(val);
    else if (key === "max") opt.max = Number(val);
    else (opt.vars ??= []).push(val);
    if (mm[0].length === 0) re.lastIndex++;
  }
  return opt;
}

/** Parses one line of UCI engine output. */
export function parseUciLine(raw: string): UciMessage {
  const line = raw.trim();
  const tokens = line.split(/\s+/);
  const head = tokens[0];
  switch (head) {
    case "uciok":
      return { type: "uciok" };
    case "readyok":
      return { type: "readyok" };
    case "id": {
      const field = tokens[1];
      if (field === "name" || field === "author")
        return { type: "id", field, value: tokens.slice(2).join(" ") };
      break;
    }
    case "option": {
      const opt = parseOption(line.slice("option ".length));
      if (opt) return { type: "option", option: opt };
      break;
    }
    case "bestmove": {
      const mv = tokens[1];
      const move = !mv || mv === "(none)" || mv === "0000" ? null : mv;
      const ponder = tokens[2] === "ponder" && tokens[3] ? tokens[3] : undefined;
      return ponder ? { type: "bestmove", move, ponder } : { type: "bestmove", move };
    }
    case "info":
      return { type: "info", info: parseInfo(tokens.slice(1)) };
  }
  return { type: "unknown", raw: line };
}

/**
 * Rejects anything that could smuggle extra commands into the engine's stdin
 * (newlines, control characters) or is unreasonably long.
 */
export function sanitizeUciCommand(cmd: string): string {
  if (typeof cmd !== "string") throw new TypeError("UCI command must be a string");
  if (cmd.length > 4096) throw new Error("UCI command too long");
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(cmd)) throw new Error("UCI command contains control characters");
  return cmd.trim();
}

const ALLOWED_COMMANDS = new Set(["uci", "isready", "setoption", "ucinewgame", "position", "go", "stop", "ponderhit", "quit"]);

/** Allowlist used by privileged hosts (e.g. Electron main) before forwarding a command. */
export function isAllowedUciCommand(cmd: string): boolean {
  let clean: string;
  try {
    clean = sanitizeUciCommand(cmd);
  } catch {
    return false;
  }
  const head = clean.split(" ")[0] ?? "";
  if (!ALLOWED_COMMANDS.has(head)) return false;
  // Do not let an untrusted renderer point the engine at arbitrary files.
  if (head === "setoption" && /name\s+(SyzygyPath|EvalFile|EvalFileSmall|Debug Log File|NNUE)/i.test(clean)) return false;
  return true;
}
