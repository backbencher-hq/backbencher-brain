// PROBE: SYS-011 — does BB_DATA_DIR hide the global embedding key?
//
// hasEmbeddingConfig() reads the provider key from `bbDataDir()/config.json`, and
// bbDataDir() IS BB_DATA_DIR when that variable is set. BB_DATA_DIR is the override
// bb documents for sandboxes/CI, so in exactly those environments the global key is
// invisible unless a config.json is also placed inside the override dir.
//
// This probe prints the resolved state under three environments. No key is printed.
//
// Run: npx tsx validation/tools/bb_ask/work/probe-sys011-config-resolution.mts
import path from "node:path"
import { fileURLToPath } from "node:url"
import { hasEmbeddingConfig } from "../../../../src/setup/setup-wizard"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, "..", "..", "..", "..")
const mode = process.argv[2] ?? "report"

// Start from a clean env: no direct provider vars, so only the config FILE can answer.
for (const k of ["BB_EMBEDDING_BASE_URL", "BB_EMBEDDING_MODEL", "BB_EMBEDDING_API_KEY"]) delete process.env[k]

const state = hasEmbeddingConfig(REPO, process.env)
console.log(JSON.stringify({ mode, bbDataDir: process.env.BB_DATA_DIR ?? "(unset)", resolved: state }))
