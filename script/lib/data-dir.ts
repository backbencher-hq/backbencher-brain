// SYS-007 — a gate that indexes a fixture must NOT depend on an undeclared
// writable BB_DATA_DIR.
//
// WHY THIS EXISTS. Every gate that indexes a fixture stores its index at
// `<BB_DATA_DIR>/projects/<sha1>/brain.db`, defaulting to `~/.bb`. In a
// sandboxed or read-only HOME that default is not writable, so the gate dies
// with `EROFS`/`ENOENT: mkdir '~/.bb/projects/<id>'` — a red that describes the
// ENVIRONMENT, not the product. The campaign's workaround was for the Lead to
// tell each owner "set BB_DATA_DIR before running the gate", which means:
//   · a green gate result depended on a variable nobody declared,
//   · a new contributor's first run failed for a reason unrelated to the code,
//   · and a gate could pass locally and fail in CI (or the reverse) with no
//     code change at all.
//
// THE FIX is to make the choice explicit and self-provisioning: if the caller
// has NOT chosen a data dir, the gate creates a private one for the run and
// SAYS SO. An explicit caller choice is always honoured — this only fills in a
// default that would otherwise be unwritable.
//
// USAGE — call once at the top of a gate, before any indexing:
//   import { ensureWritableDataDir } from "../lib/data-dir"
//   ensureWritableDataDir()
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

/** True when a caller (or CI) has already chosen where indexes live. */
export function hasExplicitDataDir(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.BB_DATA_DIR && env.BB_DATA_DIR.trim())
}

/**
 * Guarantee a writable data dir for this process and return it.
 *
 * Returns `{ dir, provisioned }` — `provisioned: false` means the caller's own
 * `BB_DATA_DIR` was used, which a gate can assert if it needs to.
 */
export function ensureWritableDataDir(
  env: NodeJS.ProcessEnv = process.env,
  label = "bb-gate-data-",
): { dir: string; provisioned: boolean } {
  if (hasExplicitDataDir(env)) {
    return { dir: String(env.BB_DATA_DIR), provisioned: false }
  }
  const dir = mkdtempSync(path.join(tmpdir(), label))
  env.BB_DATA_DIR = dir
  // Say it out loud. A gate that silently changes where state lives is the same
  // defect as one that silently depends on it — the difference is only which
  // way the reader is surprised.
  console.log(`  BB_DATA_DIR not set — using a private data dir for this run (${dir})`)
  return { dir, provisioned: true }
}
