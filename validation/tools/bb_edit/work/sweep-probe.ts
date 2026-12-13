// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the independent-sweep probe for bb_edit: an in-process
//   exerciser that drives the SHIPPED executeEdit plus the SHIPPED boundary
//   table over a dedicated fixture, and proves each safety property by hashing
//   the whole fixture tree before and after every call.
// WHICH TOOL IT SERVES — bb_edit (mutability write, requiresIndex true, modes:
//   write, update, insert, delete, refactor, batch).
// WHY IT IS SHAPED THIS WAY — a refusal that half-writes is the worst defect a
//   write tool can have and no smoke test catches it, because a smoke test reads
//   the ANSWER. Every safety claim here is therefore a claim about bytes: the
//   fixture tree is hashed before the call and after it, and a refusal MUST
//   produce an identical tree. `executeEdit` is called in-process rather than
//   through the CLI so the plan→commit window the engine owns is the real one
//   (a subprocess adds an unrelated window and makes the guard test flaky).
// WHERE ITS EVIDENCE LIVES — validation/tools/bb_edit/evidence/SWEEP-refusals.out,
//   validation/tools/bb_edit/evidence/SWEEP-atomicity.out; the gates stay
//   script/m13/verify-edit-*.ts.
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/intelligence/edit/edit-engine.ts,
//   src/mcp/tool-validation.ts (the boundary table it also drives), and the
//   ledger rows it supports.
// CONTRACTS IT MUST NOT BREAK — never names this checkout or a foreign corpus as
//   an edit target; every write lands under validation/tools/bb_edit/fixtures/;
//   every check prints its measured detail; exit non-zero on any failure.
// ─────────────────────────────────────────────────────────────────────────────

import { createHash } from "node:crypto"
import { mkdirSync, readdirSync, readFileSync, symlinkSync, lstatSync, readlinkSync, unlinkSync, writeFileSync, existsSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const REPO = path.resolve(HERE, "../../../..")
export const LANE = path.join(REPO, "validation/tools/bb_edit")
export const FX = path.join(LANE, "fixtures/sweep")
export const DATA = path.join(LANE, "bbdata")
process.env.BB_DATA_DIR = DATA
process.env.BB_NO_AUTO_REFRESH = "1"

// ── hashing: the ONLY unit of proof used here ──────────────────────────────
function sha256(buf: Buffer | string): string {
  return createHash("sha256").update(buf).digest("hex")
}
/** sha256 of every regular file under the fixture, keyed by repo-relative path. */
export function treeHashes(root = FX): Record<string, string> {
  const out: Record<string, string> = {}
  const walk = (dir: string): void => {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name)
      if (ent.isSymbolicLink()) {
        out[path.relative(root, full)] = `symlink:${readlinkSync(full)}`
        continue
      }
      if (ent.isDirectory()) {
        // .bb-edit-* temp files are scrubbed by the engine; a leftover would show
        // up as an ADDED file, which is exactly what the atomicity arm checks.
        walk(full)
      } else if (ent.isFile()) {
        out[path.relative(root, full)] = sha256(readFileSync(full))
      }
    }
  }
  walk(root)
  return out
}
export function diff(a: Record<string, string>, b: Record<string, string>): { added: string[]; removed: string[]; changed: string[] } {
  return {
    added: Object.keys(b).filter((k) => !(k in a)),
    removed: Object.keys(a).filter((k) => !(k in b)),
    changed: Object.keys(a).filter((k) => k in b && a[k] !== b[k]),
  }
}
function empty(d: { added: string[]; removed: string[]; changed: string[] }): boolean {
  return d.added.length + d.removed.length + d.changed.length === 0
}

// ── fixture content (reset before every arm so one arm cannot leak into the next) ──
const A_TS = `export function one(x: number): number {
  return x + 1
}

export function caller(x: number): number {
  return one(x) * 2
}

export function shared(x: number): number {
  return x * 3
}
`
const B_TS = `export function two(x: number): number {
  return x + 2
}

export function shared(x: number): number {
  return x * 4
}
`
const PAIR_TS = `export function duo(x: number): number {
  return x + 10
}

export function duo(x: string): string {
  return x + "10"
}
`
const BIG_TS = Array.from({ length: 12 }, (_, i) => `export const line${String(i + 1).padStart(2, "0")} = ${i + 1}`).join("\n") + "\n"

export function resetFixture(): void {
  mkdirSync(path.join(FX, "src"), { recursive: true })
  // Remove anything a previous arm created. Without this a `write` arm that
  // creates a file leaves it behind, the next arm's "before" tree already holds
  // it, and an identical rewrite measures as "no change" — a probe artifact that
  // reads exactly like a tool that silently failed to write.
  const canonical = new Set(["a.ts", "b.ts", "pair.ts", "big.ts"])
  for (const name of readdirSync(path.join(FX, "src"))) {
    if (canonical.has(name)) continue
    try { unlinkSync(path.join(FX, "src", name)) } catch { /* directory: ignore */ }
  }
  restoreTrackedFixtures()
  // The symlink points at a directory this lane owns, so if a future regression
  // ever wrote through it the damage stays inside the lane's own scratch tree.
  mkdirSync(path.join(LANE, "work/escape-target"), { recursive: true })
  const link = path.join(FX, "escape-link")
  try { unlinkSync(link) } catch { /* absent on first run */ }
  symlinkSync(path.join(LANE, "work/escape-target"), link)
}

/**
 * Restore every TRACKED fixture file to its canonical content, and do it on the
 * way OUT as well as on the way in.
 *
 * The per-arm reset was not enough. Several arms deliberately exercise SUCCESSFUL
 * edits, so whichever arm ran last left the fixture holding a probe's value —
 * `x + 5555` reached a COMMITTED baseline, which then reads as a real source diff
 * to every later `git status` and invites a lane to commit debris. Resetting on
 * entry hid this from the probe's own verdict and exposed it only to the working
 * tree.
 *
 * `process.on("exit")` runs synchronously for both a clean exit and a non-zero
 * one, which is what a probe needs: the tree must be canonical whether the verdict
 * was GREEN, RED, or a crash.
 */
const TRACKED: Array<[string, () => string]> = [
  ["package.json", () => `{ "name": "edit-fx-sweep", "version": "0.0.1", "private": true }\n`],
  ["src/a.ts", () => A_TS],
  ["src/b.ts", () => B_TS],
  ["src/pair.ts", () => PAIR_TS],
  ["src/big.ts", () => BIG_TS],
  ["node_modules/dep.js", () => "export const dep = 1\n"],
  [".git/hooks/pre-commit", () => "#!/bin/sh\n"],
]

export function restoreTrackedFixtures(): void {
  for (const [rel, content] of TRACKED) {
    try {
      const full = path.join(FX, rel)
      mkdirSync(path.dirname(full), { recursive: true })
      writeFileSync(full, content())
    } catch { /* best effort: a restore that throws must not mask the verdict */ }
  }
  // Files an arm created are NOT tracked, so they are removed rather than written.
  try {
    for (const name of readdirSync(path.join(FX, "src"))) {
      if (["a.ts", "b.ts", "pair.ts", "big.ts"].includes(name)) continue
      try { unlinkSync(path.join(FX, "src", name)) } catch { /* dir */ }
    }
  } catch { /* no src dir yet */ }
}

process.on("exit", () => { restoreTrackedFixtures() })

/** Re-index the fixture so a symbol resolved by an earlier arm cannot be read as
 *  stale by the next one. The probe sets BB_NO_AUTO_REFRESH=1 (a measurement must
 *  not mutate the index behind the caller's back), so an arm that follows a real
 *  write would otherwise hit the pre-image guard LEGITIMATELY — the file did
 *  change on disk after it was indexed. That is the tool being correct, so the
 *  probe removes the confound instead of asserting around it. */
export async function indexFixture(): Promise<void> {
  const { getProjectId } = await import("../../../../src/cli/index")
  const { indexProjectParallel } = await import("../../../../src/ast/parallel-indexer")
  await indexProjectParallel(getProjectId(FX) as any, FX, {})
}
/** Write one fixture source file and re-index, so a file created by an arm is
 *  RESOLVABLE through the index the tool consults. Without this, an arm that
 *  writes its own file and then edits a symbol in it measures "symbol not found"
 *  — the probe's own bug, which reads exactly like a tool defect. */
export async function writeAndIndex(relPath: string, bytes: Buffer | string): Promise<void> {
  const full = path.join(FX, relPath)
  mkdirSync(path.dirname(full), { recursive: true })
  writeFileSync(full, bytes)
  await indexFixture()
}

/** Reset the fixture AND re-index it: the state every arm starts from. */
export async function resetAndIndex(): Promise<void> {
  resetFixture()
  await indexFixture()
}

// ── the two refusal doors, driven exactly as a caller reaches them ─────────
export type Answer = { ok: boolean; json: any; error: string; door: "engine" | "boundary" }

/** Drive the BOUNDARY table the MCP server runs before the engine exists. */
async function boundary(args: Record<string, unknown>): Promise<Answer | null> {
  const mod: any = await import("../../../../src/mcp/tool-validation")
  const { descriptor } = await import("../../../../src/mcp/tools/bb_edit/descriptor")
  try {
    mod.validateToolArguments(descriptor, args)
    return null
  } catch (e: any) {
    return { ok: false, json: null, error: e?.message ?? String(e), door: "boundary" }
  }
}

/** Drive the shipped engine exactly as the handler does. */
export async function edit(args: Record<string, unknown>): Promise<Answer> {
  const b = await boundary(args)
  if (b) return b
  const { executeEdit } = await import("../../../../src/intelligence/edit/edit-engine")
  const { getProjectId } = await import("../../../../src/cli/index")
  const projectId = getProjectId(FX)
  try {
    const json = await executeEdit(FX, projectId as any, args as any)
    return { ok: true, json, error: "", door: "engine" }
  } catch (e: any) {
    return {
      ok: false,
      json: {
        error: e?.message ?? String(e),
        rolledBack: !(Array.isArray(e?.rollbackFailures) && e.rollbackFailures.length > 0),
        envelope: e?.envelope,
        refusedBeforeWriting: e?.refusedBeforeWriting,
      },
      error: e?.message ?? String(e),
      door: "engine",
    }
  }
}

// ── assertion surface ─────────────────────────────────────────────────────
export type Check = { arm: string; name: string; ok: boolean; detail: string }
export class Sweep {
  readonly checks: Check[] = []
  constructor(readonly title: string) {}
  check(arm: string, name: string, ok: boolean, detail = ""): void {
    this.checks.push({ arm, name, ok, detail })
    console.log(`  ${ok ? "PASS" : "FAIL"} [${arm}] ${name}${ok || !detail ? "" : ` — ${detail}`}`)
  }
  verdict(): number {
    const failed = this.checks.filter((c) => !c.ok)
    const arms = [...new Set(this.checks.map((c) => c.arm))]
    console.log(JSON.stringify({
      title: this.title,
      verdict: failed.length === 0 ? "GREEN" : "RED",
      passed: this.checks.length - failed.length,
      checks: this.checks.length,
      arms,
      failures: failed,
    }, null, 2))
    return failed.length === 0 ? 0 : 1
  }
}
