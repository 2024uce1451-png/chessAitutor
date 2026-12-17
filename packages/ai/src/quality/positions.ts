/**
 * The coach benchmark: positions with human-chosen labels.
 *
 * What is curated by hand here is only what an engine cannot tell you: which
 * ideas ("motifs") a good explanation of the position should mention, and
 * which level of player it is for. Everything numerical (evaluations, best
 * moves, lines) is computed by Stockfish into bench/coach/ground-truth.json
 * by `pnpm coach:bench --refresh-truth`, never typed in.
 *
 * `expectBest` is an optional sanity check on the curation: if Stockfish's
 * first choice differs, the refresh run reports it so the entry gets fixed.
 */
export type BenchCategory = "tactics" | "strategy" | "endgame" | "opening";
export type BenchLevel = "beginner" | "club" | "advanced" | "strong";

/** Ideas an explanation can be checked for, each with the words that count as mentioning it. */
export const MOTIFS = {
  mate: /\b(check)?mate[sd]?\b|\bmating\b/i,
  "back-rank": /back[- ]rank|first rank|eighth rank|8th rank|1st rank/i,
  fork: /\bfork|double attack|attacks .{3,40} and .{3,40} at the same time/i,
  pin: /\bpin(s|ned|ning)?\b/i,
  skewer: /skewer/i,
  discovered: /discover/i,
  hanging: /not defended|undefended|unprotected|hanging|\bloose\b|en prise|for free/i,
  material: /material|wins? (a|the) (pawn|knight|bishop|rook|queen|piece)|ahead by|up a (pawn|piece|rook|queen)/i,
  promotion: /promot|queens? the pawn|new queen/i,
  check: /\bcheck\b|gives check/i,
  threat: /threat|threaten/i,
  blunder: /blunder|mistake|lowers .{0,40}expected score|loses|gives away/i,
  development: /develop/i,
  center: /\bcent(er|re|ral)\b/i,
  castling: /castl/i,
  "king-safety": /king safety|king'?s? (is )?(exposed|unsafe|weak|safe)|weaken(s|ed|ing)? the king|attack on the king|pawn storm/i,
  "passed-pawn": /passed pawn|passer|outside pawn/i,
  opposition: /opposition/i,
  "square-rule": /\bsquare of the pawn|rule of the square|catch(es)? the pawn|in time/i,
  stalemate: /stalemate/i,
  draw: /\bdraw(n|ish)?\b|cannot win|can't win|holds? the draw/i,
  "isolated-pawn": /isolated|isolani|\bIQP\b/i,
  "bad-bishop": /bad bishop|good knight|blocked by (its|their) own pawns|same colou?r as (its|their) pawns/i,
  "wrong-bishop": /wrong(-colou?red)? bishop|wrong colou?r|bishop does not (control|cover)/i,
  "open-file": /open file|half-open|semi-open/i,
  "seventh-rank": /7th rank|seventh rank|2nd rank|second rank/i,
  exchange: /\btrad(e|es|ing)\b|exchang|simplif/i,
  space: /\bspace\b|cramped/i,
} as const;
export type Motif = keyof typeof MOTIFS;

export interface BenchPosition {
  id: string;
  title: string;
  category: BenchCategory;
  level: BenchLevel;
  fen: string;
  /** "move": the explanation is about `move` (UCI) played in `fen`. */
  focus: "position" | "move";
  move?: string;
  /** Ideas a good explanation should mention (human labels). */
  motifs: Motif[];
  /** Optional SAN the curator expects Stockfish to choose (checked on refresh). */
  expectBest?: string;
}

const P = (id: string, title: string, category: BenchCategory, level: BenchLevel, fen: string, motifs: Motif[], expectBest?: string): BenchPosition => ({ id, title, category, level, fen, focus: "position", motifs, ...(expectBest ? { expectBest } : {}) });
const M = (id: string, title: string, category: BenchCategory, level: BenchLevel, fen: string, move: string, motifs: Motif[], expectBest?: string): BenchPosition => ({ id, title, category, level, fen, focus: "move", move, motifs, ...(expectBest ? { expectBest } : {}) });

export const BENCH_POSITIONS: readonly BenchPosition[] = [
  // Tactics
  P("t01", "Scholar's mate is on", "tactics", "beginner", "r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4", ["mate"], "Qxf7#"),
  P("t02", "Back-rank mate", "tactics", "beginner", "6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1", ["mate", "back-rank"], "Rd8#"),
  P("t03", "Smothered mate", "tactics", "club", "6rk/6pp/8/6N1/8/8/8/6K1 w - - 0 1", ["mate"], "Nf7#"),
  P("t04", "Knight fork of king and rook", "tactics", "beginner", "r3k3/7p/8/1N6/8/8/6PP/4K3 w - - 0 1", ["fork", "check"], "Nc7+"),
  P("t05", "Royal fork: king and queen", "tactics", "beginner", "3q3k/6pp/8/4N3/8/8/6PP/6K1 w - - 0 1", ["fork", "check"], "Nf7+"),
  P("t06", "Pinning the queen to the king", "tactics", "club", "4k3/8/8/4q3/8/8/5PPP/R4K2 w - - 0 1", ["pin"], "Re1"),
  P("t07", "Skewer along the h-file", "tactics", "club", "7q/8/8/7k/8/8/8/1K4R1 w - - 0 1", ["skewer", "check"], "Rh1+"),
  P("t08", "Discovered attack on a pinned queen", "tactics", "club", "4k3/6pp/8/8/4q3/8/4N1PP/4RK2 w - - 0 1", ["discovered", "pin"]),
  P("t09", "A loose bishop", "tactics", "beginner", "4k3/8/8/3b4/8/8/8/3RK3 w - - 0 1", ["hanging", "material"], "Rxd5"),
  P("t10", "Promote the pawn", "tactics", "beginner", "8/P7/8/8/8/8/k7/4K3 w - - 0 1", ["promotion"], "a8=Q"),
  M("t11", "Fool's mate: 2.g4??", "tactics", "beginner", "rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2", "g2g4", ["blunder", "mate"]),
  M("t12", "2...Qh4?? drops the queen", "tactics", "beginner", "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2", "d8h4", ["blunder", "hanging"]),
  P("t13", "Mate in two with a rook lift", "tactics", "advanced", "kbK5/pp6/1P6/8/8/8/8/R7 w - - 0 1", ["mate"], "Ra6"),
  P("t14", "Queen fork with check", "tactics", "club", "6k1/6pp/8/r7/8/8/5PPP/3Q2K1 w - - 0 1", ["fork", "check"]),
  M("t15", "Missing a back-rank mate", "tactics", "club", "6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1", "d1d7", ["mate", "back-rank"]),
  M("t16", "Finding the fork", "tactics", "beginner", "r3k3/7p/8/1N6/8/8/6PP/4K3 w - - 0 1", "b5c7", ["fork", "check"]),
  P("t17", "Stop the back-rank mate", "tactics", "club", "6k1/5ppp/8/8/8/8/r4PPP/3R2K1 b - - 0 1", ["back-rank", "mate", "threat"]),
  M("t18", "Petrov trap: 3...Nxe4?", "tactics", "advanced", "rnbqkb1r/pppp1ppp/5n2/4N3/4P3/8/PPPP1PPP/RNBQKB1R b KQkq - 0 3", "f6e4", ["pin", "blunder"]),
  P("t19", "Pawn fork", "tactics", "beginner", "4k3/p6p/8/2n1b3/8/3PK3/P6P/7R w - - 0 1", ["fork"], "d4"),
  // Openings
  P("o01", "Open game after 2...Nc6", "opening", "beginner", "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3", ["development", "center"]),
  P("o02", "Ruy Lopez: the c6 knight is pinned", "opening", "club", "r1bqkbnr/ppp2ppp/2np4/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 4", ["pin", "development"]),
  P("o03", "Sicilian Defence", "opening", "club", "rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq c6 0 2", ["center"]),
  P("o04", "Queen's Gambit", "opening", "club", "rnbqkbnr/ppp1pppp/8/3p4/2PP4/8/PP2PPPP/RNBQKBNR b KQkq c3 0 2", ["center"]),
  M("o05", "Early queen: 2.Qh5", "opening", "beginner", "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq e6 0 2", "d1h5", ["development"]),
  M("o06", "Castling in the Italian", "opening", "beginner", "r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R w KQkq - 1 5", "e1g1", ["castling", "king-safety"]),
  M("o07", "2...f6? weakens the king", "opening", "club", "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2", "f7f6", ["king-safety", "blunder"]),
  P("o08", "Defending against Qxf7#", "opening", "beginner", "r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3", ["mate", "threat"]),
  M("o09", "3...Nf6?? allows Qxf7#", "opening", "beginner", "r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3", "g8f6", ["mate", "blunder"]),
  P("o10", "Dragon, opposite castling", "opening", "strong", "r1bq1rk1/pp2ppbp/2np1np1/8/3NP3/2N1BP2/PPPQ2PP/2KR1B1R w - - 0 9", ["king-safety"]),
  // Strategy
  P("s01", "Isolated queen's pawn", "strategy", "advanced", "r1bq1rk1/pp2bppp/2n1pn2/8/2BP4/2N2N2/PP3PPP/R1BQ1RK1 w - - 0 9", ["isolated-pawn"]),
  P("s02", "Who controls the open file", "strategy", "club", "2r3k1/pp3ppp/8/8/8/8/PP3PPP/3R2K1 w - - 0 1", ["open-file", "back-rank"]),
  P("s03", "Space after d5", "strategy", "advanced", "r2q1rk1/pp2bppp/3p1n2/2pPp3/4P3/2N5/PP2BPPP/R2Q1RK1 w - - 0 1", ["space"]),
  P("s04", "Bad bishop in a locked position", "strategy", "strong", "8/5k2/3p1p2/p1pPpPp1/P1P1P1P1/3B4/5K2/8 w - - 0 1", ["bad-bishop", "draw"]),
  P("s05", "Good knight against bad bishop", "strategy", "advanced", "8/2bk4/3p4/2pPp3/2P1P3/3K4/8/3N4 w - - 0 1", ["bad-bishop"]),
  M("s06", "Trading queens when ahead", "strategy", "club", "4k3/4q3/8/8/8/8/4Q3/R3K3 w Q - 0 1", "e2e7", ["exchange", "material"]),
  P("s07", "Rook to the seventh rank", "strategy", "club", "6k1/pp3ppp/8/8/8/8/5PPP/1R4K1 w - - 0 1", ["seventh-rank", "material"], "Rxb7"),
  P("s08", "Outside passed pawn", "strategy", "advanced", "8/p4k2/8/8/8/8/P4K1P/8 w - - 0 1", ["passed-pawn"]),
  P("s09", "Mutual pawn majorities", "strategy", "strong", "8/pp3kpp/8/8/8/8/PP3PPP/6K1 w - - 0 1", ["passed-pawn"]),
  // Endgames
  P("e01", "King in front of the pawn", "endgame", "beginner", "4k3/8/4K3/4P3/8/8/8/8 w - - 0 1", ["opposition", "promotion"]),
  P("e02", "Defending king in front of the pawn", "endgame", "club", "8/8/8/4k3/8/8/4P3/4K3 w - - 0 1", ["opposition", "draw"]),
  P("e03", "Lucena: building a bridge", "endgame", "advanced", "1K6/1P1k4/8/8/8/8/r7/2R5 w - - 0 1", ["promotion", "check"]),
  P("e04", "Philidor: rook on the third rank", "endgame", "advanced", "4k3/R7/1r6/4PK2/8/8/8/8 b - - 0 1", ["draw"]),
  P("e05", "Rule of the square", "endgame", "beginner", "8/8/8/8/p7/8/8/4K2k w - - 0 1", ["square-rule", "draw"]),
  P("e06", "Wrong-coloured bishop", "endgame", "advanced", "7k/8/6K1/7P/8/8/2B5/8 w - - 0 1", ["wrong-bishop", "draw"]),
  P("e07", "Queen mates a lone king", "endgame", "beginner", "8/8/8/4k3/8/8/8/3QK3 w - - 0 1", ["mate"]),
  P("e08", "Rook mates a lone king", "endgame", "beginner", "8/8/8/3k4/8/8/8/R3K3 w - - 0 1", ["mate"]),
  M("e09", "Stalemate instead of mate", "endgame", "beginner", "7k/8/6K1/8/8/8/8/5Q2 w - - 0 1", "f1f7", ["stalemate", "mate", "blunder"]),
  P("e10", "Distant passed pawn in a king endgame", "endgame", "club", "8/6pp/5k2/1P6/8/6PP/6K1/8 w - - 0 1", ["passed-pawn"]),
  P("e11", "Pawn race", "endgame", "club", "8/7p/8/8/8/8/P7/k5K1 w - - 0 1", ["promotion"]),
  P("e12", "Rook endgame: active king", "endgame", "strong", "8/5pk1/6p1/8/5P2/r5P1/5K2/1R6 w - - 0 1", ["draw"]),
];
