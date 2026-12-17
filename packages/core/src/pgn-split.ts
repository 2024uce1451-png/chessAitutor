/**
 * Splits a PGN file holding many games into one string per game. A new game
 * starts at a tag line ("[Key "value"]") that follows movetext. Braced
 * comments are respected, so a "[" inside a comment never splits a game.
 */
export function splitPgnGames(text: string): string[] {
  const games: string[] = [];
  let cur: string[] = [];
  let sawMoves = false;
  let inComment = false;
  for (const line of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!inComment && /^\[[A-Za-z0-9_]+\s+"/.test(trimmed) && sawMoves) {
      games.push(cur.join("\n").trim());
      cur = [];
      sawMoves = false;
    }
    cur.push(line);
    if (!inComment && !trimmed.startsWith("[") && trimmed) sawMoves = true;
    for (const ch of line) {
      if (ch === "{") inComment = true;
      else if (ch === "}") inComment = false;
    }
  }
  const last = cur.join("\n").trim();
  if (last) games.push(last);
  return games.filter((g) => g.length > 0);
}
