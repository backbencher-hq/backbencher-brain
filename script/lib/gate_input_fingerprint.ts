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

/** The repo root this module resolves relative to (overridable for a sandbox). */
export const REPO_ROOT = path.resolve(import.meta.dirname ?? ".", "../..")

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
    // Walk only the directories a glob can match. Walking the whole repo first
    // exhausted the file cap on the big top-level trees (validation/ has 20k
    // files) and returned zero for `src/**` — the resolver must be prefix-driven,
    // never a full-repo walk with a cap.
    const docRoots = new Set<string>()
    for (let g of globs) {
      if (!/[*?]/.test(g)) continue
      // Strip the magic tail to find the literal directory prefix.
      const segs = g.split("/")
      const literal: string[] = []
      for (const s of segs) {
        if (/[*?]/.test(s)) break
        literal.push(s)
      }
      if (literal[0] && /[*?]/.test(literal[0])) {
        // glob starts with magic (e.g. `**/*.json`): walk from root
        docRoots.add("")
      } else {
        docRoots.add(literal.join("/"))
      }
    }
    const entries: WalkEntry[] = []
    for (const dir of docRoots) {
      const dabs = path.join(root, dir)
      try {
        if (!statSync(dabs).isDirectory()) continue
      } catch {
        continue
      }
      walk(root, dir, entries, maxFiles)
    }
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

// ── registry lookup + freshness rule ─────────────────────────────────────────

export interface RegistryGateLite {
  id: string
  command: string
  inputs: string[]
}

/** The script path in a command, or null. Works for `npx tsx script/x.ts`,
 *  `bun run script/x.ts`, `npm run <alias>` (null), and args after the path. */
export function scriptOfCommand(command: string): string | null {
  const m = command.match(/script\/[A-Za-z0-9_./-]+\.(?:ts|mts|js|mjs)/)
  return m ? m[0] : null
}

/** The registry gate a verifier command names. Command shapes differ between a
 *  record (npx tsx / bun run) and the registry (npx tsx / bun run / npm run), so
 *  the match is on the SCRIPT PATH, not on the full command string.
 *
 *  A verifier command whose script exists on disk but is NOT in the registry
 *  (a lane's own verifier, run by its closure gate) still gets a content basis:
 *  its own script + package.json + the shared library. Recording "no
 *  fingerprint" for those records kept them on the legacy commit rule forever,
 *  which is the orthodoxy this module exists to end. */
export function gateForVerifierCommand(
  registry: { gates: RegistryGateLite[] },
  verifierCommand: string,
  root?: string,
): RegistryGateLite | undefined {
  const script = scriptOfCommand(verifierCommand)
  if (!script) return undefined
  const registered = registry.gates.find((g) => g.command.includes(script))
  if (registered) return registered
  if (root !== undefined) {
    try {
      if (statSync(path.join(root, script)).isFile()) {
        return { id: `script:${script}`, command: verifierCommand, inputs: [script, "package.json", "script/lib/**"] }
      }
    } catch {
      /* script absent: no basis */
    }
  }
  return undefined
}

// A gate checks many records, all naming the same verifierCommand; hashing the
// full input set per record would read the same bytes N times. One process run
// sees one tree, so memoizing by (root, command, globs) is exact for the run.
const fingerprintMemo = new Map<string, InputFingerprint>()

/** The fingerprint for a gate record: its registry gate's inputs + command. */
export function fingerprintForGate(gate: RegistryGateLite, root: string): InputFingerprint {
  const key = `${root}\0${gate.command}\0${gate.inputs.join("\0")}`
  const hit = fingerprintMemo.get(key)
  if (hit) return hit
  const fp = inputFingerprintOf(gate.command, gate.inputs, root)
  fingerprintMemo.set(key, fp)
  return fp
}

export type FreshnessVerdict =
  | { fresh: true; basis: "input-fingerprint"; fingerprint: string }
  | { fresh: false; basis: "input-fingerprint"; fingerprint: string; stored: string; gate: string }
  | { fresh: null; basis: "no-fingerprint"; reason: string }

/**
 * The one freshness rule for an evidence record.
 *
 *   fresh:   record.inputFingerprint === recomputed fingerprint of the gate's
 *            declared inputs (the bytes the gate read have not moved).
 *   stale:   the fingerprint exists and differs (an input changed, or the gate
 *            command changed) — re-run the gate through `evidence:update`.
 *   null:    no fingerprint on the record yet (legacy record). The caller may
 *            fall back to its old provenance rule; it is NOT fresh by default.
 *
 * `currentCommit` is deliberately not consulted: it is provenance, not a
 * pass/fail input.
 */
export function classifyRecordFreshness(
  record: Record<string, unknown>,
  registry: { gates: RegistryGateLite[] },
  root: string,
): FreshnessVerdict {
  const stored = record.inputFingerprint
  const cmd = record.verifierCommand
  if (typeof stored !== "string" || !INPUT_FINGERPRINT_HEX_64.test(stored)) {
    return {
      fresh: null,
      basis: "no-fingerprint",
      reason: typeof cmd === "string" ? `record for ${cmd} carries no inputFingerprint yet` : "record carries no verifierCommand",
    }
  }
  if (typeof cmd !== "string") return { fresh: null, basis: "no-fingerprint", reason: "record carries no verifierCommand" }
  const gate = gateForVerifierCommand(registry, cmd, root)
  if (!gate) return { fresh: null, basis: "no-fingerprint", reason: `no registry gate for ${cmd}` }
  const now = fingerprintForGate(gate, root)
  if (now.inputFingerprint === stored) return { fresh: true, basis: "input-fingerprint", fingerprint: stored }
  return { fresh: false, basis: "input-fingerprint", fingerprint: now.inputFingerprint, stored, gate: gate.id }
}

// ── closure-audit rule (replaces the "share one commit" orthodoxy) ───────────
//
// The closure gates used to require that a milestone's evidence files were all
// written at ONE commit and that the audit ran at/after that commit. That is
// commit orthodoxy: a version bump, an unrelated doc fix, or a history rewrite
// made correct evidence stale, and re-earning it meant re-running whole lanes.
//
// The fingerprint rule: evidence is consistent when every record is FRESH by
// input fingerprint. Legacy records (no fingerprint yet) keep the old rule as a
// fallback so a tree mid-migration still audits honestly.

export interface EvidenceLike {
  file: string
  record: Record<string, unknown>
}

export interface ClosureFreshness {
  /** true when every record with a fingerprint is fresh (or no record has one). */
  ok: boolean
  /** records whose stored fingerprint differs from a fresh computation. */
  stale: Array<{ file: string; gate: string; stored: string; fresh: string }>
  /** records with a fingerprint: count of fresh ones. */
  freshCount: number
  /** records with no fingerprint yet (legacy; commit fallback applies). */
  legacy: string[]
}

export function closureFreshness(records: EvidenceLike[], registry: { gates: RegistryGateLite[] }, root: string): ClosureFreshness {
  const stale: ClosureFreshness["stale"] = []
  const legacy: string[] = []
  let freshCount = 0
  for (const { file, record } of records) {
    const v = classifyRecordFreshness(record, registry, root)
    if (v.fresh === true) freshCount++
    else if (v.fresh === false) stale.push({ file, gate: v.gate, stored: v.stored, fresh: v.fingerprint })
    else legacy.push(file)
  }
  return { ok: stale.length === 0, stale, freshCount, legacy }
}

/** Distinct provenance commits of a set of records (kept as provenance for the
 *  ledger, no longer a pass/fail input). */
export function provenanceCommits(records: EvidenceLike[]): Set<string> {
  const out = new Set<string>()
  for (const { record } of records) {
    if (typeof record.currentCommit === "string" && record.currentCommit.length > 0) out.add(record.currentCommit)
  }
  return out
}

/**
 * The decision helper for a gate that checks whether a persisted record is
 * stale. Fingerprint first; the old commit rule only for a legacy record that
 * carries no fingerprint yet (so a tree mid-migration still audits honestly).
 *
 *   { stale: false, basis: "input-fingerprint" }  inputs unchanged → fresh
 *   { stale: true,  basis: "input-fingerprint" }  an input (or the command) moved
 *   { stale: <commit rule>, basis: "commit-fallback" }  legacy record, no fingerprint
 */
export function evidenceIsStale(
  record: Record<string, unknown>,
  root: string,
  opts: {
    registry: { gates: RegistryGateLite[] }
    commitFallback: () => boolean
  },
): { stale: boolean; basis: "input-fingerprint" | "commit-fallback" } {
  const v = classifyRecordFreshness(record, opts.registry, root)
  if (v.fresh === true) return { stale: false, basis: "input-fingerprint" }
  if (v.fresh === false) return { stale: true, basis: "input-fingerprint" }
  return { stale: opts.commitFallback(), basis: "commit-fallback" }
}

/**
 * The closure-audit consistency rule (replaces "all evidence written at one
 * commit"):
 *
 *   - a record that carries an inputFingerprint is CONSISTENT when the digest
 *     matches the gate's declared inputs now; a mismatch is STALE (fail).
 *   - a record with no fingerprint yet (legacy) is judged by the old rule: all
 *     legacy commits must agree.
 *
 * `currentCommit` stays in every record as provenance; it is no longer the
 * passing condition once a record is fingerprinted.
 */
export interface ClosureConsistency {
  ok: boolean
  freshCount: number
  legacyCount: number
  stale: Array<{ file: string; gate: string; stored: string; fresh: string }>
  legacyCommits: Set<string>
  provenance: Set<string>
  reason: string
}

export function closureConsistency(
  records: Array<{ file: string; record: Record<string, unknown> }>,
  registry: { gates: RegistryGateLite[] },
  root: string,
): ClosureConsistency {
  const stale: Array<{ file: string; gate: string; stored: string; fresh: string }> = []
  const legacyCommits = new Set<string>()
  const provenance = new Set<string>()
  let freshCount = 0
  let legacyCount = 0
  for (const { file, record } of records) {
    const commit = record.currentCommit
    if (typeof commit === "string" && commit.length > 0) provenance.add(commit)
    const v = classifyRecordFreshness(record, registry, root)
    if (v.fresh === true) freshCount++
    else if (v.fresh === false) stale.push({ file, gate: v.gate, stored: v.stored, fresh: v.fingerprint })
    else {
      legacyCount++
      if (typeof commit === "string" && commit.length > 0) legacyCommits.add(commit)
    }
  }
  let reason = ""
  if (stale.length) {
    reason = `stale by input fingerprint: ${stale.map((s) => `${s.file}(${s.gate})`).join(", ")}`
  } else if (legacyCount > 0 && legacyCommits.size > 1) {
    reason = `legacy records (no inputFingerprint) disagree on provenance commit: ${[...legacyCommits].map((c) => c.slice(0, 8)).join(", ")}`
  }
  return {
    ok: stale.length === 0 && !(legacyCount > 0 && legacyCommits.size > 1),
    freshCount,
    legacyCount,
    stale,
    legacyCommits,
    provenance,
    reason,
  }
}
