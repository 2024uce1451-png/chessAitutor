import { build } from "esbuild";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const common = { bundle: true, platform: "node", format: "cjs", target: "node22", external: ["electron", "stockfish"], sourcemap: true, logLevel: "info" };
await build({ ...common, entryPoints: [join(root, "src/main.ts")], outfile: join(root, "build/main.cjs") });
await build({ ...common, entryPoints: [join(root, "src/preload.ts")], outfile: join(root, "build/preload.cjs") });
