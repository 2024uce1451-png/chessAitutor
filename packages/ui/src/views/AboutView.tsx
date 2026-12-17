import { useWorkbench } from "../workbench";

const CREDITS: { name: string; what: string; licence: string; source: string }[] = [
  { name: "Stockfish", what: "Chess engine (the Stockfish developers, see AUTHORS)", licence: "GPL-3.0", source: "https://github.com/official-stockfish/Stockfish" },
  { name: "stockfish.js 19.0.2", what: "WebAssembly build of Stockfish (Nathan Rugg and contributors)", licence: "GPL-3.0", source: "https://github.com/nmrugg/stockfish.js" },
  { name: "chess.js 1.4.0", what: "Move legality, PGN and FEN (Jeff Hlywa)", licence: "BSD-2-Clause", source: "https://github.com/jhlywa/chess.js" },
  { name: "cburnett pieces", what: "Piece artwork (Colin M.L. Burnett), via lichess-org/lila", licence: "GPL-2.0-or-later", source: "https://github.com/lichess-org/lila" },
  { name: "SQLite WASM", what: "Local database (SQLite developers)", licence: "Public domain", source: "https://sqlite.org/wasm" },
  { name: "Next.js, React", what: "Web interface", licence: "MIT", source: "https://github.com/vercel/next.js" },
  { name: "Electron", what: "Desktop shell (bundles Chromium)", licence: "MIT (Chromium: BSD and others)", source: "https://github.com/electron/electron" },
];

/** About and licences: what ChessMind is built on, under which licences, and where the source is. */
export function AboutView() {
  const wb = useWorkbench();
  return (
    <div className="cm-view cm-narrow">
      <section className="cm-panel">
        <h2>About ChessMind AI</h2>
        <p>
          ChessMind AI is a free, local-first chess analysis and training app. Analysis runs on your own device with
          Stockfish; your games stay in this browser unless you export them.
        </p>
        <p className="cm-muted">
          Running: {wb.platformLabel} · {wb.engineStatus}. Engine strength depends on the build and your hardware;
          ChessMind shows the engine and depth next to every evaluation and does not claim a rating.
        </p>
        <p>
          ChessMind&apos;s own code is licensed <strong>GPL-3.0-or-later</strong>.{" "}
          <a href="https://github.com/2024uce1451-png/chessAitutor" target="_blank" rel="noreferrer">Source code</a> ·{" "}
          <a href="./engines/STOCKFISH-COPYING.txt" target="_blank" rel="noreferrer">GPL-3.0 licence text</a>
        </p>
      </section>
      <section className="cm-panel">
        <h2>Credits and licences</h2>
        <table className="cm-table">
          <thead>
            <tr>
              <th>Component</th>
              <th>What it does</th>
              <th>Licence</th>
            </tr>
          </thead>
          <tbody>
            {CREDITS.map((c) => (
              <tr key={c.name}>
                <td>
                  <a href={c.source} target="_blank" rel="noreferrer">{c.name}</a>
                </td>
                <td>{c.what}</td>
                <td>{c.licence}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="cm-muted cm-small">
          Stockfish is free software under the GPL-3.0. You can get its source code, including the exact version
          ChessMind ships, from the links above. &quot;Stockfish&quot; is the engine&apos;s name; ChessMind is powered by Stockfish and is
          not Stockfish.
        </p>
      </section>
      <section className="cm-panel">
        <h2>Privacy</h2>
        <ul className="cm-list">
          <li>Games, settings and training data are stored only in this browser (or on this computer in the desktop app).</li>
          <li>Nothing is sent anywhere unless you use a feature that says so: importing from Lichess or Chess.com, the tablebase lookup, or an online AI provider you switch on.</li>
          <li>Local AI through Ollama talks only to the Ollama server on your own computer.</li>
        </ul>
      </section>
    </div>
  );
}
