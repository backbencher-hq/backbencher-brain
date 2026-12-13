// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — SWEEP 7: the `batch` atomicity promise under the two failure
//   shapes an atomicity claim usually misses, plus reindex honesty after a failure.
// WHICH TOOL IT SERVES — bb_edit (mutability write, requiresIndex true).
// WHY IT IS SHAPED THIS WAY — pass 1 proved a PLAN-stage refusal writes nothing.
//   That is the easy half. The hard half is a batch whose LAST entry fails while
//   earlier ones have already been written, and a batch whose write fails at COMMIT
//   time on a filesystem condition the plan could not see. In both, the promise
//   "every file restored, `committed == restored`" is the only thing standing
//   between a caller and a half-applied repository. The assertions are hashes and
//   the tool's own envelope, never its prose.
//
//   The reindex half is here because a refusal that has already touched the index
//   makes the NEXT edit wrong: a stale index whose rows disagree with disk is a
//   failure that surfaces one call later, in someone else's edit.
// WHERE ITS EVIDENCE LIVES — validation/tools/bb_edit/evidence/SWEEP-7-batch-shapes.out
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/intelligence/edit/edit-engine.ts
//   (planBatch, commitPlan's write loop and catch block, the reindex call).
// CONTRACTS IT MUST NOT BREAK — every target under fixtures/sweep; the fixture is
//   restored on exit by the harness.
// ─────────────────────────────────────────────────────────────────────────────

import { chmodSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import { FX, Sweep, diff, edit, resetAndIndex, treeHashes } from "./sweep-probe"

const s = new Sweep("SWEEP-7 batch failure shapes + reindex honesty after a failure")

const A = path.join(FX, "src/a.ts")
const B = path.join(FX, "src/b.ts")
const PAIR = path.join(FX, "src/pair.ts")

async function reader() {
  const { getProjectId } = await import("../../../../src/cli/index")
  const { ASTEngine } = await import("../../../../src/ast/engine")
  const { BrainDatabase } = await import("../../../../src/brain/database")
  const { checkSymbolFreshness } = await import("../../../../src/brain/freshness")
  const { checkFileFreshness } = await import("../../../../src/brain/freshness")
  const projectId = getProjectId(FX)
  return {
    projectId,
    find: async (name: string) => ASTEngine.findSymbol(projectId, name),
    fresh: async (symbolId: string) => checkSymbolFreshness(await BrainDatabase.getRawInstance(projectId), symbolId),
    fileFresh: async (fileId: string) => checkFileFreshness(await BrainDatabase.getRawInstance(projectId), fileId),
  }
}

await (async () => {
  // ══ 1 · VALID entry 1, INVALID entry 3 → nothing written ════════════════
  // The in-between entries matter: a plan loop that validated as it went could
  // have staged entry 1 before reaching entry 3's refusal.
  {
    await resetAndIndex()
    const before = treeHashes()
    const res = await edit({
      mode: "batch",
      format: false,
      edits: [
        { mode: "update", symbolName: "one", newContent: "export function one(x: number): number {\n  return x + 501\n}" },
        { mode: "update", symbolName: "two", newContent: "export function two(x: number): number {\n  return x + 502\n}" },
        { mode: "update", symbolName: "doesNotExist", newContent: "export function doesNotExist() {}" },
      ],
    })
    const d = diff(before, treeHashes())
    s.check("1-valid-then-invalid", "the batch is REFUSED", !res.ok, res.error.slice(0, 240))
    s.check("1-valid-then-invalid", "the refusal names ENTRY 2 (the third entry, zero-based)", /batch entry 2/.test(res.error), res.error.slice(0, 200))
    s.check("1-valid-then-invalid", "ZERO bytes changed across the whole tree", d.added.length + d.removed.length + d.changed.length === 0, JSON.stringify(d))
    s.check("1-valid-then-invalid", "entry 1's value is NOT on disk", !readFileSync(A, "utf8").includes("501"), readFileSync(A, "utf8").slice(0, 100))
    s.check("1-valid-then-invalid", "entry 2's value is NOT on disk", !readFileSync(B, "utf8").includes("502"), readFileSync(B, "utf8").slice(0, 100))
    s.check("1-valid-then-invalid", "refusedBeforeWriting is declared", res.json?.refusedBeforeWriting === true, JSON.stringify(res.json?.refusedBeforeWriting))
  }

  // ══ 2 · VALID entries, but a COMMIT-time write failure on the LAST target ══
  // All entries pass planning; the write loop fails when it reaches a target in a
  // directory it cannot create a temp file in. The earlier writes MUST be restored.
  {
    await resetAndIndex()
    const guardedDir = path.join(FX, "src/sealed")
    mkdirSync(guardedDir, { recursive: true })
    // An ordinary file first, so the batch has one target it CAN write and one it
    // cannot — a batch whose every target fails proves nothing about rollback.
    const okTarget = path.join(FX, "src/sealed/first.ts")
    const { writeFileSync } = await import("node:fs")
    writeFileSync(okTarget, "export function firstFn(x: number): number {\n  return x + 1\n}\n")
    const { getProjectId } = await import("../../../../src/cli/index")
    const { indexProjectParallel } = await import("../../../../src/ast/parallel-indexer")
    await indexProjectParallel(getProjectId(FX) as any, FX, {})

    const before = treeHashes()
    const firstBefore = readFileSync(okTarget, "utf8")
    // Make the DIRECTORY unwritable so the temp write for the second target fails.
    chmodSync(guardedDir, 0o555)
    let res: any = null
    let err = ""
    try {
      res = await edit({
        mode: "batch",
        format: false,
        edits: [
          { mode: "update", symbolName: "one", newContent: "export function one(x: number): number {\n  return x + 601\n}" },
          { mode: "update", symbolName: "firstFn", filePath: "src/sealed/first.ts", newContent: "export function firstFn(x: number): number {\n  return x + 602\n}" },
        ],
      })
    } catch (e: any) {
      err = String(e?.message ?? e)
    }
    chmodSync(guardedDir, 0o755)
    const d = diff(before, treeHashes())
    const committedOnError = (res as any)?.json?.envelope?.committed
    const restoredOnError = (res as any)?.json?.envelope?.restored
    const applied = (res as any)?.ok === true
    s.check("2-commit-time-failure", "the commit-time failure is reported (refused, not ok)", !applied, applied ? `SUCCEEDED — first.ts now ${JSON.stringify(readFileSync(okTarget, "utf8"))}` : err.slice(0, 200))
    if (!applied) {
      s.check("2-commit-time-failure", "the envelope reports committed == restored", (committedOnError ?? -1) === (restoredOnError ?? -2) && (committedOnError ?? 0) > 0, `committed=${committedOnError} restored=${restoredOnError} envelope=${JSON.stringify((res as any)?.json?.envelope)}`)
      s.check("2-commit-time-failure", "the envelope's failed list is empty (nothing left behind)", ((res as any)?.json?.envelope?.failed?.length ?? 0) === 0, JSON.stringify((res as any)?.json?.envelope?.failed))
      s.check("2-commit-time-failure", "ZERO bytes changed across the whole tree", d.added.length + d.removed.length + d.changed.length === 0, JSON.stringify(d))
      s.check("2-commit-time-failure", "the earlier write was RESTORED byte-for-byte", readFileSync(okTarget, "utf8") === firstBefore, JSON.stringify(readFileSync(okTarget, "utf8")).slice(0, 120))
      s.check("2-commit-time-failure", "no .bb-edit-* temp file leaked into the sealed dir", (await import("node:fs")).readdirSync(guardedDir).filter((f: string) => f.includes(".bb-edit-")).length === 0, "")
    } else {
      for (const name of ["committed == restored", "failed list empty", "zero bytes changed", "earlier write restored", "no temp leaked"]) {
        s.check("2-commit-time-failure", name, false, "the batch succeeded, so this arm did not exercise the failure")
      }
    }
  }

  // ══ 3 · REINDEX HONESTY after a REFUSED edit ═══════════════════════════
  // A refusal must not touch the index. The observable claim: every indexed row for
  // these files is still `fresh` (the index still agrees with disk), and no new
  // symbol appeared.
  {
    await resetAndIndex()
    const r = await reader()
    const beforeSymbols = (await r.find("one"))?.matches?.length ?? 0
    const beforeRows = (await r.find("doesNotExist"))?.matches?.length ?? 0
    const res = await edit({ mode: "update", symbolName: "doesNotExist", newContent: "export function doesNotExist() {}", format: false })
    s.check("3-reindex/refused", "the edit is refused", !res.ok, res.error.slice(0, 200))
    s.check("3-reindex/refused", "the refused edit does not claim to have reindexed", res.json?.reindexed !== true, JSON.stringify(res.json?.reindexed))
    const afterRows = (await r.find("doesNotExist"))?.matches?.length ?? 0
    s.check("3-reindex/refused", "no symbol appeared in the index", afterRows === beforeRows, `${beforeRows} -> ${afterRows}`)
    const hit = (await r.find("one"))?.matches?.[0]
    s.check("3-reindex/refused", "the existing row is still fresh (index agrees with disk)", hit ? (await r.fresh(String(hit.id)))?.status === "fresh" : false, JSON.stringify(hit ? await r.fresh(String(hit.id)) : null))
    s.check("3-reindex/refused", "the source file is untouched", beforeSymbols > 0 && readFileSync(A, "utf8").includes("x + 1"), readFileSync(A, "utf8").slice(0, 80))
  }

  // ══ 4 · REINDEX HONESTY after a ROLLED-BACK edit ═══════════════════════
  // The index must match DISK after a rollback — not the planned bytes. If the
  // reindex ran on the plan (or ran before the restore) the index would describe a
  // file that no longer exists on disk, and the next edit would act on those rows.
  {
    await resetAndIndex()
    const r = await reader()
    const res = await edit({
      mode: "batch",
      format: false,
      edits: [
        { mode: "update", symbolName: "one", newContent: "export function one(x: number): number {\n  return x + 701\n}" },
        { mode: "update", symbolName: "two", newContent: "export function two(x: number): number {\n  return ((((\n}" },
      ],
    })
    s.check("4-reindex/rolled-back", "the batch is refused at validation", !res.ok, res.error.slice(0, 200))
    s.check("4-reindex/rolled-back", "the rollback ran (committed == restored)", (res.json?.envelope?.committed ?? 0) === (res.json?.envelope?.restored ?? 0) && (res.json?.envelope?.committed ?? 0) > 0, JSON.stringify(res.json?.envelope))
    s.check("4-reindex/rolled-back", "disk holds the ORIGINAL bytes", readFileSync(A, "utf8").includes("x + 1") && !readFileSync(A, "utf8").includes("701"), readFileSync(A, "utf8").slice(0, 100))
    // The index must agree with the restored disk, which is what `fresh` means.
    const hit = (await r.find("one"))?.matches?.[0]
    const f = hit ? await r.fresh(String(hit.id)) : null
    s.check("4-reindex/rolled-back", "the index still agrees with the restored file (row is fresh)", f?.status === "fresh", JSON.stringify(f))
    // And the reader must NOT see the rolled-back value as source truth: the
    // symbol still resolves at the ORIGINAL byte span.
    if (hit) {
      const disk = readFileSync(A, "utf8")
      const slice = disk.slice(Number(hit.byteStart), Number(hit.byteEnd))
      s.check("4-reindex/rolled-back", "the indexed byte bounds still select the ORIGINAL body", slice.includes("x + 1") && !slice.includes("701"), JSON.stringify(slice.slice(0, 120)))
    } else {
      s.check("4-reindex/rolled-back", "the indexed byte bounds still select the ORIGINAL body", false, "symbol one not found")
    }
  }

  // ══ 5 · a SUCCESSFUL batch reindexes EVERY file it wrote ════════════════
  // The control for 3/4: a batch that lands must leave the index current for all
  // of its targets, or "reindexed: true" is a claim about the last file only.
  {
    await resetAndIndex()
    const r = await reader()
    const res = await edit({
      mode: "batch",
      format: false,
      edits: [
        { mode: "update", symbolName: "one", newContent: "export function one(x: number): number {\n  return x + 801\n}" },
        { mode: "update", symbolName: "two", newContent: "export function two(x: number): number {\n  return x + 802\n}" },
      ],
    })
    s.check("5-reindex/success", "the batch succeeds", res.ok, res.error.slice(0, 200))
    s.check("5-reindex/success", "reindexed is declared true", res.json?.reindexed === true, String(res.json?.reindexed))
    for (const [name, file, marker] of [["one", A, "801"], ["two", B, "802"]] as const) {
      const hit = (await r.find(name))?.matches?.[0]
      const fresh = hit ? (await r.fresh(String(hit.id)))?.status : "no-row"
      s.check("5-reindex/success", `${name}: row is fresh after the batch`, fresh === "fresh", JSON.stringify(fresh))
      if (hit) {
        const slice = readFileSync(file, "utf8").slice(Number(hit.byteStart), Number(hit.byteEnd))
        s.check("5-reindex/success", `${name}: indexed bounds select the NEW body`, slice.includes(marker), JSON.stringify(slice.slice(0, 100)))
      } else {
        s.check("5-reindex/success", `${name}: indexed bounds select the NEW body`, false, "no row")
      }
    }
  }

  // ══ 6 · reindex-after-failure leaves no half-updated rows for OTHER files ══
  // The rollback restores A and B; PAIR was never a target and must be untouched in
  // BOTH disk and index.
  {
    await resetAndIndex()
    const r = await reader()
    const pairHit = (await r.find("duo"))?.matches?.[0]
    const pairFreshBefore = pairHit ? (await r.fresh(String(pairHit.id)))?.status : "no-row"
    const res = await edit({
      mode: "batch",
      format: false,
      edits: [
        { mode: "update", symbolName: "one", newContent: "export function one(x: number): number {\n  return x + 901\n}" },
        { mode: "update", symbolName: "two", newContent: "export function two(x: number): number {\n  return ((((\n}" },
      ],
    })
    s.check("6-reindex/untouched-file", "the batch is refused", !res.ok, res.error.slice(0, 160))
    const pairHit2 = (await r.find("duo"))?.matches?.[0]
    const pairFreshAfter = pairHit2 ? (await r.fresh(String(pairHit2.id)))?.status : "no-row"
    s.check("6-reindex/untouched-file", "an untargeted file keeps the same freshness", pairFreshBefore === "fresh" && pairFreshAfter === "fresh", `${pairFreshBefore} -> ${pairFreshAfter}`)
    s.check("6-reindex/untouched-file", "the untargeted file is byte-identical on disk", readFileSync(PAIR, "utf8").includes("x + 10") && readFileSync(PAIR, "utf8").includes('x + "10"'), readFileSync(PAIR, "utf8").slice(0, 100))
    void statSync; void existsSync
  }

  process.exit(s.verdict())
})()
