// script/lib/gate_input_fingerprint.ts — the one owner of a gate's input fingerprint.
//
// THE DEFECT THIS CLOSES. Evidence freshness used to be keyed on the commit id
// (`currentCommit` compared with HEAD or an ancestor). That made a record stale
// whenever ANY commit landed — including a commit to an unrelated doc, a
// version bump, or a history rewrite — and made every gate ceremony about
// re-running whole lanes so that "the evidence commit matches HEAD again". The
// invariant was self-invalidating: the more the repo legitimately moved, the
// less of its evidence could be trusted.
//
// THE RULE. A gate's evidence is FRESH when the bytes of the inputs it declares
// have not changed — not when the commit has. The registry (`script/verify/gates.json`)
// already declares each gate's `inputs` (path globs); this module turns that
// declaration into one digest:
//
//   inputFingerprint = sha256( command NUL
//                             for each matched path, SORTED by path:
//                               path NUL sha256(file bytes) NUL )
//
// `command` is included because two gates reading the same files can prove
// different things; a changed command is a changed claim. `currentCommit` stays
// in a record as PROVENANCE (which tree the run happened on), never as a
// pass/fail input.
//
// This generalizes the existing `script/m61/source_fingerprint.ts` convention
// (sha256 over declared paths, per-file sha256 of raw bytes) to the gate
// registry's glob declarations. `sourceFingerprint` (M61 §8.4) stays for
// per-claim coverage; this is for gate-level freshness.
import { createHash } from "node:crypto"
import { readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"

export const INPUT_FINGERPRINT_ALGORITHM =
  "sha256 over the gate command, NUL, then every input file matched by the registry's globs in sorted path order: <repo-relative path> NUL <64-hex sha256 of raw bytes> NUL"

/** Directories never walked when expanding a gate's input globs. */
const SKIP_DIRS = new Set(["node_modules", ".git", "dist", ".corpus", ".corpus2", ".corpus3", ".corpus4", ".corpus5", ".corpus-tail", ".bbdata-verify", ".bb-data"])

/** A glob → RegExp with `**`, `*`, `?` semantics (same shape as script/verify/run.ts). */
export function globToRegExp(glob: string): RegExp {
  let out = ""
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]
    if (c === "*") {
      if (glob[i + 1] === "*") {
        out += ".*"
        i++
        if (glob[i + 1] === "/") i++
      } else out += "[^/]*"
    } else if (c === "?") out += "[^/]"
    else out += c.replace(/[.+^${}()|[\]\\]/g, "\\$&")
  }
  return new RegExp(`^${out}$`)
}

interface WalkEntry {
  rel: string
  abs: string
}

function walk(root: string, dirRel: string, out: WalkEntry[], maxFiles: number): void {
  if (out.length >= maxFiles) return
  const abs = path.join(root, dirRel)
  let entries
  try {
    entries = readdirSync(abs, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of entries) {
    if (out.length >= maxFiles) return
    const rel = dirRel ? `${dirRel}/${e.name}` : e.name
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name)) continue
      walk(root, rel, out, maxFiles)
    } else if (e.isFile() || e.isSymbolicLink()) {
      out.push({ rel, abs: path.join(root, rel) })
    }
  }
}

/** All files under `root` matching any of the declared globs (deduplicated, sorted). */
export function resolveInputFiles(globs: readonly string[], root: string, maxFiles = 20000): string[] {
  if (globs.length === 0) return []
  // A literal path with no magic is checked directly (fast path, and it lets a
  // declaration name a file in a directory the walk would skip).
  const literal = globs.filter((g) => !/[*?]/.test(g))
  const magic = globs.filter((g) => /[*?]/.test(g)).map(globToRegExp)
  const found = new Set<string>()
  for (const g of literal) {
    try {
      if (statSync(path.join(root, g)).isFile()) found.add(g)
    } catch {
      /* absent literal: the gate owns that failure, not the fingerprint */
    }
  }
  if (magic.length) {
    const entries: WalkEntry[] = []
    walk(root, "", entries, maxFiles)
    for (const e of entries) {
      if (magic.some((re) => re.test(e.rel))) found.add(e.rel)
    }
  }
  return [...found].sort()
}

export interface InputFingerprint {
  inputFingerprint: string
  inputFingerprintAlgorithm: string
  inputFingerprintCovers: number
}

/** The digest for one gate: declared globs expanded, plus the exact command. */
export function inputFingerprintOf(command: string, globs: readonly string[], root: string): InputFingerprint {
  const covers = resolveInputFiles(globs, root)
  const hash = createHash("sha256")
  hash.update(command, "utf8")
  hash.update("\0", "utf8")
  for (const rel of covers) {
    let bytes: Buffer
    try {
      bytes = readFileSync(path.join(root, rel))
    } catch {
      continue
    }
    hash.update(rel, "utf8")
    hash.update("\0", "utf8")
    hash.update(createHash("sha256").update(bytes).digest("hex"), "utf8")
    hash.update("\0", "utf8")
  }
  return {
    inputFingerprint: hash.digest("hex"),
    inputFingerprintAlgorithm: INPUT_FINGERPRINT_ALGORITHM,
    inputFingerprintCovers: covers.length,
  }
}

/** A record's stored fingerprint is valid when it is 64 lowercase hex. */
export const INPUT_FINGERPRINT_HEX_64 = /^[0-9a-f]{64}$/
