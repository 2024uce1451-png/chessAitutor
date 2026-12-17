# Coach quality benchmark

`pnpm coach:bench` measures how good the AI coach's explanations are, so every
change to the prompt, the fact builder, the verifier or the model can be
compared with the last one.

## What is in it

- **50 positions** (`packages/ai/src/quality/positions.ts`): 19 tactics,
  10 openings, 9 strategy, 12 endgames; 20 beginner, 17 club, 9 advanced,
  4 strong. 15 of them ask about a move that was played (blunders, good
  moves, a stalemate instead of mate); the rest ask about the position.
- **Human labels**: for each position, the ideas ("motifs") a good
  explanation should mention, such as `fork`, `back-rank`, `opposition`,
  `isolated-pawn` or `wrong-bishop`, and the level it is written for. The
  first set of labels was written by Claude and needs review by a strong
  player (see below). The words that count as mentioning a motif are the
  regular expressions in `MOTIFS`.
- **Ground truth** (`bench/coach/ground-truth.json`): Stockfish's top three
  lines at depth 18 for every position, and two lines after the move for
  move positions. Nothing in it is typed by hand: regenerate it with
  `pnpm coach:bench --refresh-truth` (add `--engine /path/to/stockfish` for
  a native build, `--depth N` for another depth). The refresh warns when a
  curated `expectBest` move differs from Stockfish's choice.

## Scores

Each explanation is checked against the ground truth, independently of the
claim verifier in `verify.ts`, so a regression in the verifier lowers the
score instead of hiding. Per position:

| Metric | Meaning | Weight |
|---|---|---|
| Grounding | Shown statements that cite facts and pass every check below | 30% |
| Dropped | Share of the model's own text the verifier had to remove (rejected claims, a replaced summary). Scored as 1 - dropped | 20% |
| Motifs | Share of the labelled ideas the shown text mentions | 25% |
| Eval | Evaluation statements ("White is winning", "+1.20", "53%", "equal", "Black can force mate") that agree with Stockfish; not counted when there are none | 15% |
| Key move | The text names Stockfish's first choice | 10% |

The checks on shown text: every move named must be legal in the position (or
the position after the move, or as a threat) or appear in an engine line;
every decimal must be within 0.30 of an engine evaluation; every percentage
within 2 points of an engine expected score; every evaluation word must agree
with Stockfish's number. Anything that fails is listed under "Problems in
shown text" in the report. That list should always be empty.

The report gives the overall score and the same metrics by category and by
level, with the change against the baseline in brackets.

## Running it

```sh
pnpm coach:bench                                      # built-in explainer (no model)
pnpm coach:bench --provider ollama --model qwen3:8b   # local model (Ollama running)
OPENAI_API_KEY=... pnpm coach:bench --provider openai --model <model> [--base-url https://...]
ANTHROPIC_API_KEY=... pnpm coach:bench --provider anthropic --model claude-opus-5-5
pnpm coach:bench --only t01,e09                       # a few positions
pnpm coach:bench --language hi                        # ask for Hindi output
pnpm coach:bench --min-score 80                       # exit 1 below 80 (for CI)
pnpm coach:bench --save-baseline                      # make this run the baseline
```

Reports are written to `bench/coach/reports/` (Markdown and JSON, not
committed). The committed baseline is `bench/coach/baseline-builtin.json`; the
unit tests fail if the built-in explainer drops more than half a point below
it or shows any unsupported statement. After a change that improves the
built-in explainer, run `pnpm coach:bench --save-baseline` and commit the file.

Model runs send the positions and the engine facts to the provider you choose;
with Ollama nothing leaves the machine. A model that fails to answer scores
zero for that position, so a flaky setup shows up as a low score.

Current built-in baseline: **83.0 / 100** (grounding 100%, motifs 42%, key
move 100%, no problems in shown text). Its weak spot is strategy and endgame
ideas (motif coverage 11% and 18%): the built-in explainer only says what the
rules and the engine report, so a model has to add the "why".

## Human ratings from strong players

Automatic scores cannot tell whether an explanation teaches anything. For that:

1. Run the explainer you want rated and write a sheet:
   `pnpm coach:bench --provider ollama --model qwen3:8b --sheet ratings.csv`
2. Send `ratings.csv` to each rater (it opens in Excel, Google Sheets or
   LibreOffice). Each row has the position (FEN and move), the explanation
   as shown in the app, and empty columns to fill in:
   - `correct` 1-5: is everything it says true?
   - `useful` 1-5: would it help a player at this level understand the position?
   - `level_fit` 1-5: is it pitched right for the level (beginner to strong)?
   - `errors`: any concrete mistake, in the rater's words
   - `rater`: name or initials
   Raters can skip positions; empty rows are ignored.
3. Add the ratings to a report: `pnpm coach:bench --provider ollama --model qwen3:8b --ratings filled.csv`.
   The report gets a "Human ratings" section with the mean of each column and
   every reported error. Several raters can be merged by pasting their rows
   into one file.

Raters should also check the labels: if a position's motifs are wrong or
missing, change them in `positions.ts`; if a FEN or move changes, run
`--refresh-truth` and `--save-baseline`.
