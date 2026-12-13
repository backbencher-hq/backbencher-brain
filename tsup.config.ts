import { defineConfig } from "tsup"
import { execFileSync } from "node:child_process"
import { existsSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

/**
 * ── REFUSE TO BUILD WHILE AN INDEX IS RUNNING, FROM *THIS* FILE ──────────────────────────────────
 *
 * `npm run build` was guarded by a `prebuild` script and the guard was bypassed anyway: the kotlin
 * lane took the fleet mutex at 12:10:05, another lane invoked tsup DIRECTLY at 12:10:46, and the
 * rebuild deleted the hashed chunks the running index had imported. Its resolution died and its
 * previous 101,256 resolved rows were gone — a full run destroyed by a build that never went through
 * npm.
 *
 * A guard on ONE entry point protects one entry point. `tsup.config.ts` is loaded by EVERY path that
 * builds — `npm run build`, `npx tsup`, `bun run build`, an editor task — because it is the config
 * the bundler itself reads. Refusing here is the only place the guarantee actually holds.
 *
 * It POLLS rather than throwing immediately: a build during an index is not wrong, it is EARLY, and
 * waiting converts a lost run into a delayed build. It gives up after 30 minutes and fails loudly
 * rather than building into a live index.
 */
const HERE = dirname(fileURLToPath(import.meta.url))
const INDEX_LOCK = join(HERE, ".fleet-index.lock")

function blockOnLiveIndex(): void {
  if (process.env.BB_ALLOW_BUILD_DURING_INDEX === "1") {
    console.warn("[tsup] build guard BYPASSED by BB_ALLOW_BUILD_DURING_INDEX=1 — an index may lose its chunks")
    return
  }
  let waited = 0
  while (existsSync(INDEX_LOCK)) {
    if (waited >= 1800) {
      throw new Error(
        "[tsup] an index has held .fleet-index.lock for over 30 minutes. Refusing to build into a " +
          "live index: the rebuild deletes hashed chunks the running index imports (ledger §45), " +
          "which destroys its resolution and its previously-resolved rows. Check " +
          "`script/index-lock.sh status`, or set BB_ALLOW_BUILD_DURING_INDEX=1 to override.",
      )
    }
    if (waited === 0) console.log("[tsup] waiting for an in-flight index to release .fleet-index.lock…")
    execFileSync(process.execPath, ["-e", "setTimeout(()=>{},10000)"])
    waited += 10
  }
}

blockOnLiveIndex()


export default defineConfig({
  entry: {
    index: "src/index.ts",
    "cli/index": "src/cli/index.ts",
    "mcp/server": "src/mcp/server.ts",
    "lsp/server": "src/lsp/server.ts",
    // Stable worker entry for the parallel indexer pool. Forked directly by
    // the compiled dist: node dist/pool-worker.js (self-executing worker).
    "pool-worker": "src/ast/pool-worker.ts",
  },
  format: ["esm"],
  platform: "node",
  target: "node20",
  bundle: true,
  external: ["better-sqlite3", "../brain/worker/client", "web-tree-sitter"],
  outDir: "dist",
  sourcemap: false,
  clean: true,
  // The #db conditional import (bun:sqlite / better-sqlite3) resolves to the
  // node driver at build time; Bun users can still run from source.
  esbuildOptions(options) {
    options.conditions = ["node"]
    options.alias = { "#db": "./src/storage/db.node.ts", "bun:sqlite": "./build-shims/bun-sqlite-stub.ts" }
  },
})
