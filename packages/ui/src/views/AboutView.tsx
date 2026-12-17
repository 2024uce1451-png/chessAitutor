import { tk } from "../i18n";
import { useT, useWorkbench } from "../workbench";

const CREDITS: { name: string; what: string; licence: string; source: string }[] = [
  { name: "Stockfish", what: tk("Chess engine (the Stockfish developers, see AUTHORS)"), licence: "GPL-3.0", source: "https://github.com/official-stockfish/Stockfish" },
  { name: "stockfish.js 19.0.2", what: tk("WebAssembly build of Stockfish (Nathan Rugg and contributors)"), licence: "GPL-3.0", source: "https://github.com/nmrugg/stockfish.js" },
  { name: "chess.js 1.4.0", what: tk("Move legality, PGN and FEN (Jeff Hlywa)"), licence: "BSD-2-Clause", source: "https://github.com/jhlywa/chess.js" },
  { name: "cburnett pieces", what: tk("Piece artwork (Colin M.L. Burnett), via lichess-org/lila"), licence: "GPL-2.0-or-later", source: "https://github.com/lichess-org/lila" },
  { name: "SQLite WASM", what: tk("Local database (SQLite developers)"), licence: tk("Public domain"), source: "https://sqlite.org/wasm" },
  { name: "Next.js, React", what: tk("Web interface"), licence: "MIT", source: "https://github.com/vercel/next.js" },
  { name: "Electron", what: tk("Desktop shell (bundles Chromium)"), licence: tk("MIT (Chromium: BSD and others)"), source: "https://github.com/electron/electron" },
];

/** About and licences: what ChessMind is built on, under which licences, and where the source is. */
export function AboutView() {
  const wb = useWorkbench();
  const t = useT();
  return (
    <div className="cm-view cm-narrow">
      <section className="cm-panel">
        <h2>{t("About ChessMind AI")}</h2>
        <p>
          {t("ChessMind AI is a free, local-first chess analysis and training app. Analysis runs on your own device with Stockfish; your games stay in this browser unless you export them.")}
        </p>
        <p className="cm-muted">
          {t("Running: {platform} · {engine}.", { platform: t(wb.platformLabel), engine: wb.engineStatus })}{" "}
          {t("Engine strength depends on the build and your hardware; ChessMind shows the engine and depth next to every evaluation and does not claim a rating.")}
        </p>
        <p>
          {t("ChessMind's own code is licensed GPL-3.0-or-later.")}{" "}
          <a href="https://github.com/2024uce1451-png/chessAitutor" target="_blank" rel="noreferrer">{t("Source code")}</a> ·{" "}
          <a href="./engines/STOCKFISH-COPYING.txt" target="_blank" rel="noreferrer">{t("GPL-3.0 licence text")}</a>
        </p>
      </section>
      <section className="cm-panel">
        <h2>{t("Credits and licences")}</h2>
        <table className="cm-table">
          <thead>
            <tr>
              <th>{t("Component")}</th>
              <th>{t("What it does")}</th>
              <th>{t("Licence")}</th>
            </tr>
          </thead>
          <tbody>
            {CREDITS.map((c) => (
              <tr key={c.name}>
                <td>
                  <a href={c.source} target="_blank" rel="noreferrer">{c.name}</a>
                </td>
                <td>{t(c.what)}</td>
                <td>{t(c.licence)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="cm-muted cm-small">
          {t("Stockfish is free software under the GPL-3.0. You can get its source code, including the exact version ChessMind ships, from the links above. \"Stockfish\" is the engine's name; ChessMind is powered by Stockfish and is not Stockfish.")}
        </p>
      </section>
      <section className="cm-panel">
        <h2>{t("Privacy")}</h2>
        <ul className="cm-list">
          <li>{t("Games, settings and training data are stored only in this browser (or on this computer in the desktop app).")}</li>
          <li>{t("Nothing is sent anywhere unless you use a feature that says so: importing from Lichess or Chess.com, the tablebase lookup, or an online AI provider you switch on.")}</li>
          <li>{t("Local AI through Ollama talks only to the Ollama server on your own computer.")}</li>
        </ul>
      </section>
    </div>
  );
}
