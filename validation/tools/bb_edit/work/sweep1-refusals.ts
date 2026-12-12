// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — SWEEP 1: every refusal class bb_edit can reach, each one
//   proved to write NOTHING by hashing the whole fixture tree before and after.
// WHICH TOOL IT SERVES — bb_edit (mutability write, requiresIndex true).
// WHY IT IS SHAPED THIS WAY — the ledger's own rule is that a closed section is a
//   claim about the rows we FOUND, not proof the tool is good. A refusal is the
//   place a write tool fails most quietly: the answer says "refused", the caller
//   believes nothing happened, and a half-written file is invisible until someone
//   diffs. So every arm here asserts THREE things independently: (1) the call was
//   refused, (2) the refusal names its cause, (3) every byte under the fixture —
//   including .git/, node_modules/, and symlinks — is identical afterwards.
// WHERE ITS EVIDENCE LIVES — validation/tools/bb_edit/evidence/SWEEP-1-refusals.out
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/intelligence/edit/edit-engine.ts (the
//   refusal sites it reaches), src/mcp/tool-validation.ts (the boundary table).
// CONTRACTS IT MUST NOT BREAK — no arm may target anything outside
//   validation/tools/bb_edit/fixtures/sweep; every arm resets the fixture first.
// ─────────────────────────────────────────────────────────────────────────────

import { readFileSync, writeFileSync, existsSync } from "node:fs"
import path from "node:path"
import { FX, Sweep, diff, edit, resetFixture, treeHashes } from "./sweep-probe"

const s = new Sweep("SWEEP-1 refusal classes write nothing")
resetFixture()

/** Hash the tree, run the call, hash again, and assert the tree did not move. */
async function arm(
  name: string,
  args: Record<string, unknown>,
  opts: { mustMatch?: string; mustBeRefused?: boolean } = {},
): Promise<void> {
  resetFixture()
  const before = treeHashes()
  const a = await edit(args)
  const after = treeHashes()
  const d = diff(before, after)
  const refused = !a.ok
  s.check(name, "call was REFUSED", refused || opts.mustBeRefused === false, refused ? "" : `the call SUCCEEDED: ${JSON.stringify(a.json).slice(0, 300)}`)
  if (opts.mustMatch) {
    s.check(name, `refusal names its cause (/${opts.mustMatch}/)`, new RegExp(opts.mustMatch).test(a.error), a.error.slice(0, 400))
  }
  s.check(
    name,
    "ZERO BYTES CHANGED on disk (whole-tree sha256)",
    d.added.length + d.removed.length + d.changed.length === 0,
    JSON.stringify(d),
  )
  if (!a.ok && a.door === "engine") {
    // Whether bytes were ever written is a property of the STAGE that refused, and
    // the envelope says which. A plan-stage refusal must report zero committed; a
    // commit-stage failure legitimately reports the files it wrote and then
    // restored. Both must report ZERO failed restores, and a commit-stage refusal
    // must be able to name a file it actually wrote — otherwise the rollback
    // claim is about nothing.
    const env = a.json?.envelope
    const plannedOnly = env?.entries?.every((e: any) => e.committed === false) ?? true
    s.check(name, "envelope claims nothing left committed", (env?.committed ?? 0) === 0 || (env?.restored ?? 0) === (env?.committed ?? 0), JSON.stringify(env))
    s.check(name, "every written file was restored (failed list empty)", (env?.failed?.length ?? 0) === 0, JSON.stringify(env))
    s.check(name, "rolledBack is true (no failed restore)", a.json?.rolledBack === true, JSON.stringify(a.json))
    if (plannedOnly) s.check(name, "plan-stage refusal carries refusedBeforeWriting", a.json?.refusedBeforeWriting === true, JSON.stringify(a.json?.refusedBeforeWriting))
  }
}

await (async () => {
  // ── 1 · unknown symbol ───────────────────────────────────────────────────
  await arm("unknown-symbol/update", { mode: "update", symbolName: "doesNotExist", newContent: "export function doesNotExist() {}", format: false }, { mustMatch: "doesNotExist" })
  await arm("unknown-symbol/delete", { mode: "delete", symbolName: "doesNotExist", format: false }, { mustMatch: "doesNotExist" })
  await arm("unknown-symbol/refactor", { mode: "refactor", symbolName: "doesNotExist", newName: "renamed", format: false }, { mustMatch: "doesNotExist" })
  await arm("unknown-symbol/insert-target", { mode: "insert", targetSymbolName: "doesNotExist", newContent: "const x = 1", format: false }, { mustMatch: "doesNotExist" })

  // ── 2 · ambiguous symbol across FILES and within ONE file ───────────────
  await arm("ambiguous/cross-file", { mode: "update", symbolName: "shared", newContent: "export function shared(x: number): number { return 0 }", format: false }, { mustMatch: "ambiguous" })
  await arm("ambiguous/one-file-overload", { mode: "update", symbolName: "duo", newContent: "export function duo(x: number): number { return 0 }", format: false }, { mustMatch: "ambiguous" })
  // the remedy named must actually work, and is proved in SWEEP-2 (lineStart selection)

  // ── 3 · out-of-scope paths: ../ traversal, symlink escape, protected dirs ──
  await arm("path/dotdot-traversal", { mode: "write", filePath: "../../../../etc/bb-sweep-should-not-exist.ts", content: "x", format: false }, { mustMatch: "escapes project root" })
  await arm("path/dotdot-traversal-deep", { mode: "write", filePath: "src/../../outside.ts", content: "x", format: false }, { mustMatch: "escapes project root" })
  await arm("path/absolute-outside", { mode: "write", filePath: "<corpus-root>/.bb-no-such-dir/out.ts", content: "x", format: false }, { mustMatch: "escapes project root" })
  await arm("path/symlink-escape-existing", { mode: "write", filePath: "escape-link/leaked.ts", content: "x", format: false }, { mustMatch: "through symlink" })
  await arm("path/symlink-escape-update", { mode: "write", filePath: "escape-link/newfile.ts", content: "x", format: false }, { mustMatch: "through symlink" })
  await arm("path/protected-git", { mode: "write", filePath: ".git/hooks/pre-commit", content: "#!/bin/sh\necho pwned\n", format: false }, { mustMatch: "protected path" })
  await arm("path/protected-node_modules", { mode: "write", filePath: "node_modules/dep.js", content: "export const dep = 2\n", format: false }, { mustMatch: "protected path" })

  // ── 4 · the overwrite guard (write replacing most of a file) ────────────
  await arm("overwrite-guard/most-of-file", { mode: "write", filePath: "src/big.ts", content: "export const only = 1\n", format: false }, { mustMatch: "overwrite" })
  await arm("overwrite-guard/create-only-exists", { mode: "write", filePath: "src/big.ts", content: BIG_REPLACEMENT(), format: false, overwrite: false }, { mustMatch: "overwrite" })

  // ── 5 · invalid refactor names ──────────────────────────────────────────
  for (const bad of ["1nope", "has space", "has-dash", "", "class"]) {
    await arm(`refactor/invalid-name:${JSON.stringify(bad)}`, { mode: "refactor", symbolName: "one", newName: bad, format: false })
  }
  await arm("refactor/same-name", { mode: "refactor", symbolName: "one", newName: "one", format: false }, { mustMatch: "same|current name" })

  // ── 6 · delete with a live caller, no force ─────────────────────────────
  await arm("delete/live-caller", { mode: "delete", symbolName: "one", format: false }, { mustMatch: "caller|force" })

  // ── 7 · boundary-table refusals (per-mode option contract) ─────────────
  await arm("boundary/wrong-option-per-mode", { mode: "delete", symbolName: "one", newName: "x" }, { mustMatch: "does not accept|unknown" })
  await arm("boundary/missing-mode", { symbolName: "one" })
  await arm("boundary/unknown-option", { mode: "update", symbolName: "one", newContent: "x", bogusOption: true }, { mustMatch: "unknown|irrelevant" })
  await arm("boundary/batch-nested", { mode: "batch", edits: [{ mode: "batch", edits: [] }] }, { mustMatch: "batch" })
  await arm("boundary/batch-empty", { mode: "batch", edits: [] }, { mustMatch: "edits" })
  await arm("boundary/batch-per-entry-dryRun", { mode: "batch", edits: [{ mode: "update", symbolName: "one", newContent: "x", dryRun: true }] }, { mustMatch: "dryRun|batch entry" })
  await arm("boundary/batch-per-entry-format", { mode: "batch", edits: [{ mode: "update", symbolName: "one", newContent: "x", format: true }] }, { mustMatch: "format|batch entry" })

  // ── 8 · batch two entries on ONE file (double-write hazard) ─────────────
  await arm("batch/duplicate-file", {
    mode: "batch",
    format: false,
    edits: [
      { mode: "update", symbolName: "one", newContent: "export function one(x: number): number { return 100 }" },
      { mode: "insert", targetSymbolName: "caller", newContent: "const z = 1", position: "inside-top" },
    ],
  }, { mustMatch: "both resolve|same file|discard" })

  // ── 9 · batch whose SECOND entry is invalid (plan-stage atomicity) ─────
  await arm("batch/second-entry-unknown", {
    mode: "batch",
    format: false,
    edits: [
      { mode: "update", symbolName: "one", newContent: "export function one(x: number): number { return 101 }" },
      { mode: "update", symbolName: "doesNotExist", newContent: "export function doesNotExist() {}" },
    ],
  }, { mustMatch: "batch entry 1" })

  // ── 10 · a refusal that reaches the commit stage after planning ────────
  // `write` with a filePath that names a DIRECTORY: the plan succeeds (the guard
  // sees an empty existing target), so the refusal must come from the write
  // itself, and the tree must still be intact.
  await arm("write/target-is-a-directory", { mode: "write", filePath: "src", content: "x", format: false })

  // ── 11 · the control: a valid edit DOES change bytes ───────────────────
  resetFixture()
  {
    const before = treeHashes()
    const a = await edit({ mode: "update", symbolName: "one", newContent: "export function one(x: number): number {\n  return x + 41\n}", format: false })
    const after = treeHashes()
    const d = diff(before, after)
    s.check("CONTROL/valid-edit", "the valid edit SUCCEEDS", a.ok, a.error)
    s.check("CONTROL/valid-edit", "exactly one file changed (the control is live)", d.changed.length === 1 && d.added.length === 0 && d.removed.length === 0, JSON.stringify(d))
    s.check("CONTROL/valid-edit", "the changed file is src/a.ts", d.changed[0] === "src/a.ts", JSON.stringify(d.changed))
    s.check("CONTROL/valid-edit", "the write landed the new bytes", readFileSync(path.join(FX, "src/a.ts"), "utf8").includes("x + 41"), readFileSync(path.join(FX, "src/a.ts"), "utf8").slice(0, 120))
  }

  // ── 12 · the symlink target was NOT written through ────────────────────
  {
    const leaked = path.join(path.resolve(FX, "../../work/escape-target"), "leaked.ts")
    const leaked2 = path.join(path.resolve(FX, "../../work/escape-target"), "newfile.ts")
    s.check("path/symlink-escape", "nothing was created THROUGH the symlink", !existsSync(leaked) && !existsSync(leaked2), `${leaked} exists=${existsSync(leaked)} ${leaked2} exists=${existsSync(leaked2)}`)
  }
  // ── 13 · protected dirs still hold their original bytes ────────────────
  {
    const git = readFileSync(path.join(FX, ".git/hooks/pre-commit"), "utf8")
    const dep = readFileSync(path.join(FX, "node_modules/dep.js"), "utf8")
    s.check("path/protected", ".git/hooks/pre-commit is unchanged", git === "#!/bin/sh\n", JSON.stringify(git))
    s.check("path/protected", "node_modules/dep.js is unchanged", dep === "export const dep = 1\n", JSON.stringify(dep))
  }

  // ── 14 · the refused keyword rename left the ORIGINAL bytes, not the new ones ──
  // `refactor one -> class` reaches the commit stage (the identifier is valid) and
  // dies in the reparse, so this is the one refusal class that can prove a RESTORE
  // rather than an untouched tree. Both facts are asserted separately.
  {
    resetFixture()
    const original = readFileSync(path.join(FX, "src/a.ts"), "utf8")
    const a = await edit({ mode: "refactor", symbolName: "one", newName: "class", format: false })
    const restored = readFileSync(path.join(FX, "src/a.ts"), "utf8")
    s.check("refactor/keyword-name-rollback", "the call was refused", !a.ok, a.error.slice(0, 300))
    s.check("refactor/keyword-name-rollback", "the file holds its ORIGINAL bytes again", restored === original, restored.slice(0, 200))
    s.check("refactor/keyword-name-rollback", "the new name is NOT on disk", !restored.includes("function class"), restored.slice(0, 200))
    s.check("refactor/keyword-name-rollback", "envelope reports committed==restored", (a.json?.envelope?.committed ?? 0) === (a.json?.envelope?.restored ?? 0) && (a.json?.envelope?.committed ?? 0) > 0, JSON.stringify(a.json?.envelope))
  }

  process.exit(s.verdict())
})()

function BIG_REPLACEMENT(): string {
  return Array.from({ length: 12 }, (_, i) => `export const line${String(i + 1).padStart(2, "0")} = ${i + 100}`).join("\n") + "\n"
}
