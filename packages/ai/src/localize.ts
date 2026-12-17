import type { Explanation } from "./explain";
import type { Fact } from "./facts";
import { HABITS, type HabitId } from "./habit";

/**
 * Puts the built-in coach's English sentences into another language.
 *
 * The facts and the built-in explanation are produced in English, because the
 * verifier and the language-model prompts work on that text. For display,
 * each sentence is parsed back into its template and parameters (moves,
 * squares, numbers, sides, pieces) and written out again from the target
 * language's templates. Nothing is added: the moves and numbers are copied
 * across unchanged, and a sentence that does not match a known template is
 * left in English rather than guessed at.
 */

type Side = "w" | "b";
type PieceType = "p" | "n" | "b" | "r" | "q" | "k";
interface PieceRef {
  type: PieceType;
  color?: Side;
  sq?: string;
}
/** A parsed sentence or fragment: a template key and its parameters. */
interface Node {
  k: string;
  p: Record<string, Param>;
}
type Param = string | number | { side: Side } | { piece: PieceRef } | { node: Node } | { list: Node[]; sep: string };

export interface CoachLocale {
  /** Templates by key. `{x}` inserts a parameter, `{x:form}` asks for a form of it. Keys may have `_one` variants (used when n is 1). */
  T: Record<string, string>;
  side(s: Side, form?: string): string;
  piece(p: PieceRef, form?: string): string;
  habits: Record<HabitId, string>;
}

const PIECE: Record<string, PieceType> = { pawn: "p", knight: "n", bishop: "b", rook: "r", queen: "q", king: "k" };
const sideOf = (s: string): Side => (s.toLowerCase() === "white" ? "w" : "b");
const M = String.raw`(\S+)`;

// ---------------------------------------------------------------- parsing

function verdict(s: string): Node | null {
  let m: RegExpMatchArray | null;
  if (s === "The position is about equal") return { k: "v.equal", p: {} };
  if ((m = s.match(/^(White|Black) is (slightly better|clearly better|winning)$/))) return { k: m[2] === "winning" ? "v.winning" : m[2] === "slightly better" ? "v.slight" : "v.clear", p: { side: { side: sideOf(m[1]!) } } };
  if ((m = s.match(/^(White|Black) can force checkmate in (\d+) moves?$/))) return { k: "v.mate", p: { side: { side: sideOf(m[1]!) }, n: Number(m[2]) } };
  return null;
}

function mateIn(s: string): Node | null {
  const m = s.match(/^(White|Black) can force mate in (\d+)$/);
  return m ? { k: "sc.mate", p: { side: { side: sideOf(m[1]!) }, n: Number(m[2]) } } : null;
}

function score(s: string): Node | null {
  const exp = s.match(/^(.*), White's expected score (\d+)%$/);
  const main = exp ? exp[1]! : s;
  let n: Node | null = mateIn(main);
  const ev = main.match(/^evaluation ([+-]?\d+\.\d+) \(pawns, White's view\)$/);
  if (ev) n = { k: "sc.eval", p: { val: ev[1]! } };
  if (!n) return null;
  return exp ? { k: "sc.withExp", p: { main: { node: n }, n: Number(exp[2]) } } : n;
}

function balance(s: string): Node | null {
  if (s === "equal material") return { k: "bal.equal", p: {} };
  const m = s.match(/^(White|Black) is ahead by (\d+) points? of material$/);
  return m ? { k: "bal.ahead", p: { side: { side: sideOf(m[1]!) }, n: Number(m[2]) } } : null;
}

function label(s: string): Node | null {
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^[Ee]ngine line (\d+)$/))) return { k: "lbl.engine", p: { i: m[1]! } };
  if ((m = s.match(/^[Rr]eply line after (\S+) (\d+)$/))) return { k: "lbl.reply", p: { m: m[1]!, i: m[2]! } };
  return null;
}

const pieceAt = (color: string | undefined, name: string, sq?: string): { piece: PieceRef } => ({ piece: { type: PIECE[name]!, ...(color ? { color: sideOf(color) } : {}), ...(sq ? { sq } : {}) } });

/** "captures a pawn, gives check, after it the knight on f7 attacks ..." */
function desc(s: string): Node | null {
  const parts: Node[] = [];
  for (const part of s.split(", ")) {
    let m: RegExpMatchArray | null;
    if ((m = part.match(/^captures a (\w+)$/))) parts.push({ k: "d.capture", p: { piece: pieceAt(undefined, m[1]!) } });
    else if ((m = part.match(/^promotes to a (\w+)$/))) parts.push({ k: "d.promote", p: { piece: pieceAt(undefined, m[1]!) } });
    else if (part === "is checkmate") parts.push({ k: "d.mate", p: {} });
    else if (part === "gives check") parts.push({ k: "d.check", p: {} });
    else if (part === "castles") parts.push({ k: "d.castle", p: {} });
    else if ((m = part.match(/^after it the (\w+) on ([a-h][1-8]) attacks (.*) at the same time \(a double attack\)$/))) {
      const targets: Node[] = [];
      for (const t of m[3]!.split(" and ")) {
        const tm = t.match(/^the (\w+) on ([a-h][1-8])$/);
        if (!tm || !PIECE[tm[1]!]) return null;
        targets.push({ k: "d.target", p: { piece: pieceAt(undefined, tm[1]!, tm[2]!) } });
      }
      if (!PIECE[m[1]!]) return null;
      parts.push({ k: "d.fork", p: { piece: pieceAt(undefined, m[1]!, m[2]!), targets: { list: targets, sep: "and" } } });
    } else return null;
    if (m && m[1] && /^(captures|promotes)/.test(part) && !PIECE[m[1]]) return null;
  }
  return parts.length ? { k: "d.list", p: { parts: { list: parts, sep: "comma" } } } : null;
}

type Rule = [RegExp, (m: RegExpMatchArray) => Node | null];
const node = (k: string, p: Record<string, Param | null>): Node | null => (Object.values(p).some((v) => v === null) ? null : { k, p: p as Record<string, Param> });
const sub = (n: Node | null) => (n ? { node: n } : null);
const S = (x: string) => ({ side: sideOf(x) });

const RULES: Rule[] = [
  [/^(White|Black) to move\.$/, (m) => node("turn", { side: S(m[1]!) })],
  [/^(White|Black) to move, and is in check\.$/, (m) => node("turnCheck", { side: S(m[1]!) })],
  [/^Material \(pawn 1, knight 3, bishop 3, rook 5, queen 9\): White (\d+), Black (\d+); (.*)\.$/, (m) => node("material", { w: m[1]!, b: m[2]!, bal: sub(balance(m[3]!)) })],
  [/^The (white|black) (\w+) on ([a-h][1-8]) is attacked by (\d+) (White|Black) pieces? and not defended\.$/, (m) => node("loose", { piece: pieceAt(m[1], m[2]!, m[3]), n: Number(m[4]), side: S(m[5]!) })],
  [/^The (white|black) (\w+) on ([a-h][1-8]) is attacked by the (white|black) (\w+) on ([a-h][1-8]), a less valuable piece\.$/, (m) => node("cheaper", { piece: pieceAt(m[1], m[2]!, m[3]), by: pieceAt(m[4], m[5]!, m[6]) })],
  [/^The (white|black) (\w+) on ([a-h][1-8]) is pinned to its king by the (white|black) (\w+) on ([a-h][1-8])\.$/, (m) => node("pin", { piece: pieceAt(m[1], m[2]!, m[3]), by: pieceAt(m[4], m[5]!, m[6]) })],
  [new RegExp(String.raw`^If it were (White|Black)'s turn, ${M} would be checkmate: that is a threat to watch\.$`), (m) => node("threatMate", { side: S(m[1]!), m: m[2]! })],
  [new RegExp(String.raw`^If it were (White|Black)'s turn, ${M} would win material \(captures a (\w+)( that is not defended)?\)\.$`), (m) => node(m[4] ? "threatWinFree" : "threatWin", { side: S(m[1]!), m: m[2]!, piece: pieceAt(undefined, m[3]!) })],
  [/^(White|Black) has (\d+) legal moves?\.$/, (m) => node("legal", { side: S(m[1]!), n: Number(m[2]) })],
  [/^((?:Engine line|Reply line after \S+) \d+) \((.*), depth (\d+)\): (.*?)\. ((?:evaluation|White can|Black can).*)\.$/, (m) => node("line", { label: sub(label(m[1]!)), engine: m[2]!, depth: m[3]!, line: m[4]!, score: sub(score(m[5]!)) })],
  [/^In plain words, (.*? \d+) means: (.*)\.$/, (m) => node("plain", { label: sub(label(m[1]!)), v: sub(verdict(m[2]!)) })],
  [new RegExp(String.raw`^(\d+\.(?:\.\.)?) ${M} \(first move of (.*? \d+)\) (.*)\.$`), (m) => node("first", { no: m[1]!, m: m[2]!, label: sub(label(m[3]!)), desc: sub(desc(m[4]!)) })],
  [new RegExp(String.raw`^The move under discussion is (\d+\.(?:\.\.)?) ${M}, played by (White|Black)\.$`), (m) => node("played", { no: m[1]!, m: m[2]!, side: S(m[3]!) })],
  [new RegExp(String.raw`^The move under discussion is (\d+\.(?:\.\.)?) ${M}, played by (White|Black); it (.*)\.$`), (m) => node("playedDesc", { no: m[1]!, m: m[2]!, side: S(m[3]!), desc: sub(desc(m[4]!)) })],
  [new RegExp(String.raw`^${M} is the engine's first choice \(engine line 1\)\.$`), (m) => node("rankFirst", { m: m[1]! })],
  [new RegExp(String.raw`^${M} is the engine's choice number (\d+) \(engine line \d+\); its first choice was ${M}\.$`), (m) => node("rankN", { m: m[1]!, k: m[2]!, best: m[3]! })],
  [new RegExp(String.raw`^${M} is not among the engine's top (\d+) lines?; its first choice was ${M}\.$`), (m) => node("rankOut", { m: m[1]!, n: Number(m[2]), best: m[3]! })],
  [new RegExp(String.raw`^${M} checkmates: (White|Black) wins\.$`), (m) => node("checkmates", { m: m[1]!, side: S(m[2]!) })],
  [new RegExp(String.raw`^${M} stalemates: the game is drawn\.$`), (m) => node("stalemates", { m: m[1]! })],
  [new RegExp(String.raw`^By the engine's figures, ${M} lowers (White|Black)'s expected score from (\d+)% to (\d+)% \((\d+) points\)\.$`), (m) => node("costLower", { m: m[1]!, side: S(m[2]!), a: m[3]!, b: m[4]!, n: m[5]! })],
  [new RegExp(String.raw`^By the engine's figures, ${M} keeps (White|Black)'s expected score at about (\d+)% \(it gives away less than (\d+) points\)\.$`), (m) => node("costKeep", { m: m[1]!, side: S(m[2]!), a: m[3]!, n: m[4]! })],
  [new RegExp(String.raw`^By the engine's figures, ${M} is (a blunder|a mistake|an inaccuracy): .*\.$`), (m) => node(m[2] === "a blunder" ? "begBlunder" : m[2] === "a mistake" ? "begMistake" : "begInaccuracy", { m: m[1]! })],
  [/^Playing out the first (\d+) half-moves of (.*? \d+) changes the material from (.*) to (.*)\.$/, (m) => node("matChange", { n: Number(m[1]), label: sub(label(m[2]!)), b0: sub(balance(m[3]!)), b1: sub(balance(m[4]!)) })],
  [/^The opponent's best reply, according to the engine: (.*)\.$/, (m) => node("replyBest", { line: m[1]! })],
  [/^The engine's first choice: (.*?)\. ((?:White|Black) can force mate in \d+)\.$/, (m) => node("firstChoiceMate", { line: m[1]!, mate: sub(mateIn(m[2]!)) })],
  [/^(?:The engine's|Engine's) first choice: (.*)\.$/, (m) => node("firstChoice", { line: m[1]! })],
  [/^Alternatives the engine considered: (.*)\.$/, (m) => node("alternatives", { lines: m[1]! })],
  [/^The engine has not analysed this position yet\.$/, () => node("notAnalysed", {})],
  [new RegExp(String.raw`^${M} was the engine's top choice\.$`), (m) => node("topChoice", { m: m[1]! })],
  [new RegExp(String.raw`^The engine preferred ${M} to ${M}\.$`), (m) => node("preferred", { a: m[1]!, b: m[2]! })],
  [new RegExp(String.raw`^With ${M} instead: (.*)\.$`), (m) => node("instead", { m: m[1]!, v: sub(verdict(m[2]!)) })],
  [new RegExp(String.raw`^The opponent's best answer is ${M}\.$`), (m) => node("answer", { m: m[1]! })],
  [new RegExp(String.raw`^The opponent's best answer is ${M}, which (.*)\.$`), (m) => node("answerWhich", { m: m[1]!, desc: sub(desc(m[2]!)) })],
  [new RegExp(String.raw`^What the best move does: ${M} (.*)\.$`), (m) => node("whatBest", { m: m[1]!, desc: sub(desc(m[2]!)) })],
  [new RegExp(String.raw`^Why ${M} is better: ${M} (.*)\.$`), (m) => node("whyBetter", { a: m[1]!, m: m[2]!, desc: sub(desc(m[3]!)) })],
  [new RegExp(String.raw`^(.*)\. The engine's best move is ${M}\.$`), (m) => node("summVerdict", { v: sub(verdict(m[1]!)), m: m[2]! })],
  [new RegExp(String.raw`^After ${M}: (.*)$`), (m) => node("after", { m: m[1]!, s: sub(parseSentence(m[2]!)) })],
  [/^(.*)\.$/, (m) => node("verdict", { v: sub(verdict(m[1]!)) })],
  [new RegExp(String.raw`^${M} (.*)\.$`), (m) => node("does", { m: m[1]!, desc: sub(desc(m[2]!)) })],
];

function parseSentence(s: string): Node | null {
  for (const [re, f] of RULES) {
    const m = s.match(re);
    if (!m) continue;
    const n = f(m);
    if (n) return n;
  }
  return null;
}

// ---------------------------------------------------------------- rendering

function render(L: CoachLocale, n: Node): string {
  const one = n.p.n === 1 && L.T[`${n.k}_one`] !== undefined;
  const tpl = L.T[one ? `${n.k}_one` : n.k];
  if (tpl === undefined) throw new Error(`no template ${n.k}`);
  return tpl.replace(/\{(\w+)(?::(\w+))?\}/g, (_, name: string, form?: string) => {
    const v = n.p[name];
    if (v === undefined) throw new Error(`no param ${name} for ${n.k}`);
    if (typeof v === "string" || typeof v === "number") return String(v);
    if ("side" in v) return L.side(v.side, form);
    if ("piece" in v) return L.piece(v.piece, form);
    if ("node" in v) return render(L, v.node);
    const items = v.list.map((x) => render(L, x));
    if (v.sep === "and" && items.length > 1) return items.slice(0, -1).join(L.T["sep.comma"]!) + L.T["sep.and"]! + items[items.length - 1];
    return items.join(L.T[`sep.${v.sep}`]!);
  });
}

// ---------------------------------------------------------------- Hindi

const HI_PIECE: Record<PieceType, string> = { p: "प्यादा", n: "घोड़ा", b: "ऊँट", r: "हाथी", q: "रानी", k: "राजा" };

export const HI: CoachLocale = {
  side: (s, form) => (s === "w" ? "सफ़ेद" : form === "gen" ? "काले" : "काला"),
  piece: (p, form) => {
    const fem = p.type === "q";
    const name = HI_PIECE[p.type];
    const color = p.color ? `${p.color === "w" ? "सफ़ेद" : fem ? "काली" : "काला"} ` : "";
    if (form === "bare") return name;
    if (form === "paren") return `${color}${name}${p.sq ? ` (${p.sq})` : ""}`;
    return `${p.sq ? `${p.sq} ${fem ? "वाली" : "वाला"} ` : ""}${color}${name}`;
  },
  T: {
    "sep.comma": ", ",
    "sep.and": " और ",
    "v.equal": "पोज़ीशन लगभग बराबर है",
    "v.slight": "{side} थोड़ा बेहतर है",
    "v.clear": "{side} साफ़ तौर पर बेहतर है",
    "v.winning": "{side} जीत रहा है",
    "v.mate_one": "{side} 1 चाल में शह-मात दे सकता है",
    "v.mate": "{side} {n} चालों में शह-मात दे सकता है",
    "sc.mate_one": "{side} 1 चाल में मात दे सकता है",
    "sc.mate": "{side} {n} चालों में मात दे सकता है",
    "sc.eval": "इवैल्यूएशन {val} (प्यादों में, सफ़ेद की नज़र से)",
    "sc.withExp": "{main}, सफ़ेद का अपेक्षित स्कोर {n}%",
    "bal.equal": "मटेरियल बराबर",
    "bal.ahead_one": "{side} 1 पॉइंट आगे",
    "bal.ahead": "{side} {n} पॉइंट आगे",
    "lbl.engine": "इंजन लाइन {i}",
    "lbl.reply": "{m} के बाद जवाबी लाइन {i}",
    "d.list": "{parts}",
    "d.capture": "{piece:bare} मारती है",
    "d.promote": "{piece:bare} बनाती है (प्रमोशन)",
    "d.mate": "शह-मात करती है",
    "d.check": "शह देती है",
    "d.castle": "कैसलिंग करती है",
    "d.fork": "डबल अटैक बनाती है: इसके बाद {piece} एक साथ {targets} पर हमला करता है",
    "d.target": "{piece:paren}",
    turn: "{side:gen} की चाल।",
    turnCheck: "{side:gen} की चाल है, और उस पर शह है।",
    material: "मटेरियल (प्यादा 1, घोड़ा 3, ऊँट 3, हाथी 5, रानी 9): सफ़ेद {w}, काला {b}; यानी {bal}।",
    loose_one: "{piece} खतरे में है: उस पर {side:gen} का 1 मोहरा हमला कर रहा है, और कोई उसे बचा नहीं रहा।",
    loose: "{piece} खतरे में है: उस पर {side:gen} के {n} मोहरे हमला कर रहे हैं, और कोई उसे बचा नहीं रहा।",
    cheaper: "{piece} खतरे में है: उस पर कम कीमत वाला मोहरा, {by:paren}, हमला कर रहा है।",
    pin: "{piece} पिन है: {by:paren} ने उसे उसके राजा के साथ एक लाइन में बाँध रखा है।",
    threatMate: "अगर {side:gen} की चाल होती, तो {m} शह-मात होती: इस खतरे पर नज़र रखें।",
    threatWin: "अगर {side:gen} की चाल होती, तो {m} से मटेरियल जीता जा सकता था ({piece:bare} मारकर)।",
    threatWinFree: "अगर {side:gen} की चाल होती, तो {m} से मटेरियल जीता जा सकता था (बिना बचाव वाला {piece:bare} मारकर)।",
    legal_one: "{side:gen} के पास 1 वैध चाल है।",
    legal: "{side:gen} के पास {n} वैध चालें हैं।",
    line: "{label} ({engine}, गहराई {depth}): {line}। {score}।",
    plain: "आसान शब्दों में, {label} का मतलब: {v}।",
    first: "{no} {m} ({label} की पहली चाल): यह चाल {desc}।",
    played: "जिस चाल की बात हो रही है: {no} {m}, जो {side:gen} ने खेली।",
    playedDesc: "जिस चाल की बात हो रही है: {no} {m}, जो {side:gen} ने खेली; यह चाल {desc}।",
    rankFirst: "{m} इंजन की पहली पसंद है (इंजन लाइन 1)।",
    rankN: "{m} इंजन की पसंद नंबर {k} है (इंजन लाइन {k}); उसकी पहली पसंद {best} थी।",
    rankOut_one: "{m} इंजन की टॉप 1 लाइन में नहीं है; उसकी पहली पसंद {best} थी।",
    rankOut: "{m} इंजन की टॉप {n} लाइनों में नहीं है; उसकी पहली पसंद {best} थी।",
    checkmates: "{m} से शह-मात: {side} जीत गया।",
    stalemates: "{m} से स्टेलमेट: गेम ड्रॉ है।",
    costLower: "इंजन के आँकड़ों के हिसाब से, {m} से {side:gen} का अपेक्षित स्कोर {a}% से घटकर {b}% रह जाता है ({n} पॉइंट)।",
    costKeep: "इंजन के आँकड़ों के हिसाब से, {m} के बाद {side:gen} का अपेक्षित स्कोर लगभग {a}% रहता है ({n} पॉइंट से कम का नुकसान)।",
    begBlunder: "इंजन के आँकड़ों के हिसाब से, {m} बड़ी भूल है: इससे बहुत नुकसान होता है।",
    begMistake: "इंजन के आँकड़ों के हिसाब से, {m} गलती है: इससे काफ़ी नुकसान होता है।",
    begInaccuracy: "इंजन के आँकड़ों के हिसाब से, {m} चूक है: इससे थोड़ा नुकसान होता है।",
    matChange_one: "{label} की पहली आधी-चाल खेलने पर मटेरियल बदल जाता है: पहले {b0}, बाद में {b1}।",
    matChange: "{label} की पहली {n} आधी-चालें खेलने पर मटेरियल बदल जाता है: पहले {b0}, बाद में {b1}।",
    replyBest: "इंजन के हिसाब से विरोधी का सबसे अच्छा जवाब: {line}।",
    firstChoiceMate: "इंजन की पहली पसंद: {line}। {mate}।",
    firstChoice: "इंजन की पहली पसंद: {line}।",
    alternatives: "इंजन ने ये विकल्प भी देखे: {lines}।",
    notAnalysed: "इंजन ने अभी यह पोज़ीशन नहीं जाँची है।",
    topChoice: "{m} इंजन की पहली पसंद थी।",
    preferred: "इंजन ने {b} की जगह {a} को बेहतर माना।",
    instead: "इसकी जगह {m} खेलने पर: {v}।",
    answer: "विरोधी का सबसे अच्छा जवाब {m} है।",
    answerWhich: "विरोधी का सबसे अच्छा जवाब {m} है, जो {desc}।",
    whatBest: "सबसे अच्छी चाल क्या करती है: {m} {desc}।",
    whyBetter: "{a} बेहतर क्यों है: {m} {desc}।",
    summVerdict: "{v}। इंजन की सबसे अच्छी चाल {m} है।",
    after: "{m} के बाद: {s}",
    verdict: "{v}।",
    does: "{m}: यह चाल {desc}।",
  },
  habits: {
    "in-check": "आप पर शह है। कुछ और सोचने से पहले, बचने के सारे तरीके गिनें: राजा को हटाएँ, शह को बीच में रोकें, या शह देने वाले मोहरे को मार दें।",
    threat: "पहले यह पूछें: मेरा विरोधी आगे क्या करना चाहता है? यहाँ एक असली खतरा है (तथ्य देखें), इसलिए अपने प्लान से पहले उससे निपटें।",
    "loose-own": "अपने मोहरों को देखें: कौन से मोहरे हमले में हैं और उनका बचाव काफ़ी नहीं है? ऐसे ढीले मोहरों पर ही टैक्टिक्स बनती हैं।",
    forcing: "पहले फ़ोर्सिंग चालें देखें: शह, मारना और हमले। यहाँ इंजन की चाल इन्हीं में से एक है, इसलिए देखने से पहले खुद ढूँढने की कोशिश करें।",
    plan: "कोई मोहरा खतरे में नहीं है और कोई सीधी टैक्टिक नहीं है। प्लान के बारे में सोचें: आपका कौन सा मोहरा सबसे कम काम कर रहा है, और वह कहाँ ज़्यादा काम आएगा?",
    "blunder-check": "मोहरा छोड़ने से पहले एक सेफ़्टी चेक करें: मेरी चाल के बाद मेरे कौन से मोहरे हमले में होंगे और बिना बचाव के होंगे?",
    "opponent-reply": "चाल चलने से पहले सोचें कि विरोधी का सबसे अच्छा जवाब क्या होगा: वह कहाँ शह दे सकता है, क्या मार सकता है, किस पर हमला कर सकता है?",
    "why-it-works": "यह इंजन की चाल से मेल खाती है। खुद से पूछें कि यह क्यों काम करती है, ताकि ऐसी चालें आप खुद ढूँढ सकें।",
  },
};

export const COACH_LOCALES: Record<string, CoachLocale> = { hi: HI };

/** True when the built-in coach can write in this language (English always can). */
export function builtinSpeaks(lang: string): boolean {
  return lang === "en" || lang in COACH_LOCALES;
}

/** One built-in sentence in `lang`; the English text when the language or the sentence is not covered. */
export function localizeText(text: string, lang: string): string {
  const L = COACH_LOCALES[lang];
  if (!L) return text;
  const habit = (Object.keys(HABITS) as HabitId[]).find((id) => HABITS[id] === text);
  if (habit) return L.habits[habit];
  const n = parseSentence(text);
  if (!n) return text;
  try {
    return render(L, n);
  } catch {
    return text;
  }
}

/** True when `localizeText` has a template for this sentence (used by tests). */
export function isLocalizable(text: string): boolean {
  return (Object.values(HABITS) as string[]).includes(text) || parseSentence(text) !== null;
}

/**
 * The built-in parts of an explanation in `lang`: the summary, claims, habit
 * and fact texts when they came from the rules and the engine. A model's own
 * text is already in the language it was asked for and is left alone. The
 * fact sheet keeps its English text for checking; copies are made for display.
 */
export function localizeExplanation(e: Explanation, lang: string): Explanation {
  if (!COACH_LOCALES[lang]) return e;
  const tf = (f: Fact): Fact => ({ ...f, text: localizeText(f.text, lang) });
  const builtin = e.locality === "builtin";
  return {
    ...e,
    summary: builtin || e.summaryReplaced ? localizeText(e.summary, lang) : e.summary,
    claims: e.claims.map((c) => ({ ...c, text: builtin ? localizeText(c.text, lang) : c.text, facts: c.facts.map(tf) })),
    habit: { ...e.habit, text: localizeText(e.habit.text, lang) },
    sheet: { ...e.sheet, facts: e.sheet.facts.map(tf) },
  };
}
