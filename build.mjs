import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const coreRepo = resolve(process.env.DECKS_CORE_DIR ?? join(here, "../../packages/decks-core"));
const { decksCoreRef } = JSON.parse(readFileSync(join(here, "package.json"), "utf8"));

// Build from the core commit named in package.json, unpacked from the core checkout's history.
const coreDir = join(here, ".core");
rmSync(coreDir, { recursive: true, force: true });
mkdirSync(coreDir);
const archive = execFileSync("git", ["-C", coreRepo, "archive", "--format=tar", decksCoreRef], { maxBuffer: 1 << 28 });
execFileSync("tar", ["-x", "-C", coreDir], { input: archive });
symlinkSync(join(coreRepo, "node_modules"), join(coreDir, "node_modules"));

const esbuild = createRequire(join(coreDir, "package.json"))("esbuild");

await esbuild.build({
  entryPoints: [join(here, "src/check-note.ts")],
  outfile: join(here, "skills/flashcards/scripts/check-note.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node18",
  alias: { "@decks/core-src": join(coreDir, "src") },
  nodePaths: [join(coreDir, "node_modules")],
  banner: {
    js: [
      `// Built from src/check-note.ts and decks-core ${decksCoreRef} by build.mjs. Edit the source, not this file.`,
      'import { createRequire as __createRequire } from "node:module";',
      "const require = __createRequire(import.meta.url);",
    ].join("\n"),
  },
  legalComments: "none",
  logLevel: "info",
});
