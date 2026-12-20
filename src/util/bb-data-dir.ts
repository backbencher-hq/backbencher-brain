// Resolvable data-directory for bb. Indexes live at
// <dir>/projects/<sha1-of-project>/brain.db and the WASM cache at <dir>/wasm.
//
// Default: ~/.bb. Override with BB_DATA_DIR — use a workspace-local or
// otherwise reliably-persisted path when the home dir isn't writable/shared
// (sandboxes, CI, VS Code extension hosts that hide ~/.bb across processes).
import { homedir } from "os"
import path from "path"

/** The home directory the process should honour. `os.homedir()` reads the passwd
 *  entry / startup HOME; Node re-reads process.env.HOME but Bun caches it, so a
 *  fixture or extension host that pins HOME in-process would otherwise still see
 *  the developer's real ~/.bb (and real provider key). Prefer the env var the way
 *  the pool worker already does. */
export function bbHomeDir(): string {
  return process.env.HOME || process.env.USERPROFILE || homedir()
}

export function bbDataDir(): string {
  return process.env.BB_DATA_DIR ? path.resolve(process.env.BB_DATA_DIR) : path.join(bbHomeDir(), ".bb")
}

/**
 * The HOME config path, independent of BB_DATA_DIR. SYS-011.
 *
 * `bbDataDir()` is the right place for INDEXES — it is the documented override
 * for sandboxes and extension hosts that cannot share ~/.bb across processes.
 * It is the WRONG place to look for PROVIDER CREDENTIALS, because a user who
 * sets BB_DATA_DIR to a scratch dir does not thereby revoke the key they
 * configured in ~/.bb: setting the variable silently made the key invisible,
 * `hasEmbeddingConfig()` returned `{configured:false}`, and every semantic tool
 * fell back to keyword search with no explanation. That was the true cause of
 * the 2.6% embedding-coverage baseline — not a slow backfill.
 *
 * Returns null when the home config IS the data-dir config, so callers do not
 * read the same file twice.
 */
export function homeConfigPath(dataDir: string = bbDataDir()): string | null {
  const home = path.join(bbHomeDir(), ".bb", "config.json")
  return path.resolve(home) === path.resolve(path.join(dataDir, "config.json")) ? null : home
}

export function bbProjectsDir(): string {
  return path.join(bbDataDir(), "projects")
}

export function bbWasmDir(): string {
  return path.join(bbDataDir(), "wasm")
}

/**
 * Candidate locations for a WASM asset, most-specific first. The repo ships
 * grammars in <root>/wasm/; the module can sit at src/ast (source, two levels
 * down) or dist/chunk-*.js (compiled, one level down), and the data-dir cache
 * is the canonical fallback for installed binaries.
 */
export function bbWasmCandidates(moduleDir: string, name: string): string[] {
  const n = name.split("/").pop() || name
  return [
    path.join(moduleDir, "..", "..", "wasm", n), // source layout (src/ast, src/util)
    path.join(moduleDir, "..", "wasm", n), // compiled flat layout (dist/)
    path.join(bbWasmDir(), n), // data-dir cache (~/.bb/wasm or BB_DATA_DIR/wasm)
    path.join(process.cwd(), "wasm", n), // repo root when running from the repo
  ]
}

/** Candidate WASM directories to scan for assets, most-specific first. */
export function bbWasmDirs(moduleDir: string): string[] {
  return [
    path.join(moduleDir, "..", "..", "wasm"),
    path.join(moduleDir, "..", "wasm"),
    bbWasmDir(),
    path.join(process.cwd(), "wasm"),
  ]
}
