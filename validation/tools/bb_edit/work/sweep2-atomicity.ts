// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — SWEEP 2/3/4/5: rollback under a mid-commit failure, dry-run
//   fidelity, the overwrite guard, and batch atomicity — each proved by hashing.
// WHICH TOOL IT SERVES — bb_edit (mutability write, requiresIndex true).
// WHY IT IS SHAPED THIS WAY — these four properties are the ones a smoke test
//   cannot reach, because each is about a state that only exists BETWEEN two
//   writes. The probe therefore never trusts the answer's prose: it hashes the
//   tree before, during (where observable) and after, and for a rollback it
//   plants the failure in the second of two targets so the FIRST one's restore is
//   the thing measured. Dry-run fidelity is checked in BOTH directions — the dry
//   answer must write nothing AND agree byte-for-byte with the real run's plan —
//   because a preview that lies in the safe-looking direction is worse than none.
// WHERE ITS EVIDENCE LIVES — validation/tools/bb_edit/evidence/SWEEP-2-atomicity.out
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/intelligence/edit/edit-engine.ts
//   (commitPlan, the write guard, planBatch), validation/tools/bb_edit/work/sweep-probe.ts.
// CONTRACTS IT MUST NOT BREAK — every target is under fixtures/sweep; every arm
//   resets the fixture first; a control arm proves each assertion is able to fail.
// ─────────────────────────────────────────────────────────────────────────────

import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs"
import path from "node:path"
import { FX, Sweep, diff, edit, resetAndIndex, treeHashes } from "./sweep-probe"

const s = new Sweep("SWEEP-2/3/4/5 rollback, dry-run, overwrite guard, batch atomicity")

const A = path.join(FX, "src/a.ts")
const B = path.join(FX, "src/b.ts")
const PAIR = path.join(FX, "src/pair.ts")
const BIG = path.join(FX, "src/big.ts")
const A_ORIG = readFileSync(A, "utf8")
const B_ORIG = readFileSync(B, "utf8")
const BIG_ORIG = readFileSync(BIG, "utf8")

function tempsIn(): string[] {
  return readdirSync(path.join(FX, "src")).filter((f) => f.includes(".bb-edit-"))
}

await (async () => {
  // ══ SWEEP 2 · ROLLBACK under a mid-commit validation failure ═══════════
  // The failure must happen AFTER the first file was written, or the rollback is
  // never exercised. `update` on a TypeScript file with newContent that names the
  // symbol but does not PARSE is such a plant: the plan is accepted, the write
  // lands, then validateFile rejects the written bytes and the catch block must
  // restore both files.
  {
    await resetAndIndex()
    const before = treeHashes()
    const aOrig = readFileSync(A, "utf8")
    const bOrig = readFileSync(B, "utf8")
    // Entry 0 is valid; entry 1 writes syntactically broken TypeScript into b.ts.
    const res = await edit({
      mode: "batch",
      format: false,
      edits: [
        { mode: "update", symbolName: "one", newContent: "export function one(x: number): number {\n  return x + 500\n}" },
        { mode: "update", symbolName: "two", newContent: "export function two(x: number): number {\n  return ((((\n}" },
      ],
    })
    const after = treeHashes()
    const d = diff(before, after)
    s.check("2-rollback/commit-stage", "the mid-commit failure is REFUSED", !res.ok, res.error.slice(0, 400))
    s.check("2-rollback/commit-stage", "the refusal names the validation failure", /validation failed|does not parse|cannot parse|unexpected|expected/i.test(res.error), res.error.slice(0, 400))
    s.check("2-rollback/commit-stage", "a file WAS written then restored (committed>0, restored==committed)", (res.json?.envelope?.committed ?? 0) > 0 && res.json?.envelope?.committed === res.json?.envelope?.restored, JSON.stringify(res.json?.envelope))
    s.check("2-rollback/commit-stage", "src/a.ts is BYTE-IDENTICAL to its pre-edit bytes", readFileSync(A, "utf8") === aOrig, `len ${readFileSync(A, "utf8").length} vs ${aOrig.length}`)
    s.check("2-rollback/commit-stage", "src/b.ts is BYTE-IDENTICAL to its pre-edit bytes", readFileSync(B, "utf8") === bOrig, `len ${readFileSync(B, "utf8").length} vs ${bOrig.length}`)
    s.check("2-rollback/commit-stage", "the intended new value is NOT on disk", !readFileSync(A, "utf8").includes("x + 500"), readFileSync(A, "utf8").slice(0, 160))
    s.check("2-rollback/commit-stage", "ZERO BYTES CHANGED across the whole tree", d.added.length + d.removed.length + d.changed.length === 0, JSON.stringify(d))
    s.check("2-rollback/commit-stage", "no .bb-edit-* temp file leaked", tempsIn().length === 0, tempsIn().join(","))
    s.check("2-rollback/commit-stage", "rolledBack is true and failed is empty", res.json?.rolledBack === true && (res.json?.envelope?.failed?.length ?? 0) === 0, JSON.stringify(res.json))
  }

  // ══ SWEEP 2b · ROLLBACK of a THREE-file plan where the LAST fails ══════
  {
    await resetAndIndex()
    const before = treeHashes()
    const res = await edit({
      mode: "batch",
      format: false,
      edits: [
        { mode: "update", symbolName: "one", newContent: "export function one(x: number): number {\n  return 901\n}" },
        { mode: "update", symbolName: "two", newContent: "export function two(x: number): number {\n  return 902\n}" },
        { mode: "update", symbolName: "line01", newContent: "export const line01 = ((((" },
      ],
    })
    const after = treeHashes()
    const d = diff(before, after)
    s.check("2b-rollback/three-files", "refused", !res.ok, res.error.slice(0, 300))
    s.check("2b-rollback/three-files", "all three targets were written then restored", (res.json?.envelope?.committed ?? 0) === 3 && (res.json?.envelope?.restored ?? 0) === 3, JSON.stringify(res.json?.envelope))
    s.check("2b-rollback/three-files", "ZERO BYTES CHANGED across the whole tree", d.added.length + d.removed.length + d.changed.length === 0, JSON.stringify(d))
    s.check("2b-rollback/three-files", "no temp file leaked", tempsIn().length === 0, tempsIn().join(","))
  }

  // ══ SWEEP 3 · DRY RUN writes nothing, and IS the real plan ═════════════
  const DRY_CASES: Array<{ name: string; args: Record<string, unknown> }> = [
    { name: "update", args: { mode: "update", symbolName: "one", newContent: "export function one(x: number): number {\n  return x + 7\n}" } },
    { name: "insert", args: { mode: "insert", targetSymbolName: "caller", position: "inside-top", newContent: "const dryProbe = 1" } },
    { name: "delete", args: { mode: "delete", symbolName: "caller", force: true } },
    { name: "refactor", args: { mode: "refactor", symbolName: "one", newName: "oneRenamed" } },
    { name: "write-create", args: { mode: "write", filePath: "src/created.ts", content: "export const created = 1\n" } },
    {
      name: "batch",
      args: {
        mode: "batch",
        edits: [
          { mode: "update", symbolName: "one", newContent: "export function one(x: number): number {\n  return 11\n}" },
          { mode: "update", symbolName: "two", newContent: "export function two(x: number): number {\n  return 22\n}" },
        ],
      },
    },
  ]
  for (const c of DRY_CASES) {
    await resetAndIndex()
    const before = treeHashes()
    const dry = await edit({ ...c.args, dryRun: true, format: false })
    const afterDry = treeHashes()
    const dDry = diff(before, afterDry)
    s.check(`3-dryrun/${c.name}`, "dry run was NOT refused (a refused-vs-refused compare would prove nothing)", dry.ok, dry.error)
    s.check(`3-dryrun/${c.name}`, "the whole tree is hash-identical after the dry run", dDry.added.length + dDry.removed.length + dDry.changed.length === 0, JSON.stringify(dDry))
    s.check(`3-dryrun/${c.name}`, "answer says dryRun:true and committed:0", dry.json?.dryRun === true && (dry.json?.envelope?.committed ?? -1) === 0, JSON.stringify(dry.json?.envelope))
    s.check(`3-dryrun/${c.name}`, "answer does NOT claim validated/reindexed work it skipped", dry.json?.validated === false && dry.json?.reindexed === false, `validated=${dry.json?.validated} reindexed=${dry.json?.reindexed}`)
    // then the real run on a fresh fixture, and compare the PLANS byte-for-byte
    await resetAndIndex()
    const real = await edit({ ...c.args, format: false })
    const afterReal = treeHashes()
    const plannedPaths = (dry.json?.changes ?? []).map((ch: any) => path.relative(FX, ch.path)).sort()
    const changed = diff(before, afterReal)
    const realPaths = [...changed.changed, ...changed.added].sort()
    s.check(`3-dryrun/${c.name}`, "the real run landed exactly the files the dry plan named", JSON.stringify(plannedPaths) === JSON.stringify(realPaths), `dry=${JSON.stringify(plannedPaths)} real=${JSON.stringify(realPaths)}`)
    let planMatchesDisk = true
    let detail = ""
    for (const ch of dry.json?.changes ?? []) {
      const onDisk = readFileSync(ch.path, "utf8")
      if (onDisk !== ch.after) { planMatchesDisk = false; detail += `${ch.path} differs; ` }
    }
    s.check(`3-dryrun/${c.name}`, "every 'after' the dry run reported IS the byte content on disk", planMatchesDisk && (dry.json?.changes?.length ?? 0) > 0, detail || `changes=${dry.json?.changes?.length}`)
    s.check(`3-dryrun/${c.name}`, "the real run reported validated:true", real.json?.validated === true, real.error.slice(0, 200))
  }

  // ══ SWEEP 4 · THE OVERWRITE GUARD ══════════════════════════════════════
  // (a) a replacement removing >= half the lines and >= 5 lines is REFUSED
  {
    await resetAndIndex()
    const before = treeHashes()
    const res = await edit({ mode: "write", filePath: "src/big.ts", content: "export const only = 1\n", format: false })
    const after = treeHashes()
    const d = diff(before, after)
    s.check("4-guard/threshold-fires", "the truncating write is REFUSED", !res.ok, res.error.slice(0, 300))
    s.check("4-guard/threshold-fires", "the refusal names the guard and BOTH line counts", /line/i.test(res.error) && /\d/.test(res.error), res.error.slice(0, 400))
    s.check("4-guard/threshold-fires", "the refusal NAMES the overwrite option", res.error.includes("overwrite"), res.error.slice(0, 400))
    // Both ways forward, each on the option it actually belongs to: `overwrite:
    // true` (replace anyway) for the threshold refusal, and create-only for the
    // `overwrite: false` refusal. Asserting both in ONE message would demand a
    // sentence the tool never promised.
    s.check("4-guard/threshold-fires", "the threshold refusal names `overwrite: true` as the way forward", /overwrite:\s*true/.test(res.error), res.error.slice(0, 500))
    s.check("4-guard/threshold-fires", "the threshold refusal names a non-destructive alternative", /update\/insert/i.test(res.error), res.error.slice(0, 500))
    s.check("4-guard/threshold-fires", "the file was NOT touched", readFileSync(BIG, "utf8") === BIG_ORIG, readFileSync(BIG, "utf8").slice(0, 120))
    s.check("4-guard/threshold-fires", "ZERO BYTES CHANGED", d.added.length + d.removed.length + d.changed.length === 0, JSON.stringify(d))
  }
  // (b) overwrite:true permits exactly that replacement
  {
    await resetAndIndex()
    const res = await edit({ mode: "write", filePath: "src/big.ts", content: "export const only = 1\n", format: false, overwrite: true })
    s.check("4-guard/overwrite-true", "overwrite:true permits the replacement", res.ok, res.error.slice(0, 300))
    s.check("4-guard/overwrite-true", "the file really holds the new bytes", readFileSync(BIG, "utf8") === "export const only = 1\n", JSON.stringify(readFileSync(BIG, "utf8")))
  }
  // (c) overwrite:false is create-only
  {
    await resetAndIndex()
    const before = treeHashes()
    const res = await edit({ mode: "write", filePath: "src/big.ts", content: BIG_ORIG, format: false, overwrite: false })
    const d = diff(before, treeHashes())
    s.check("4-guard/create-only", "overwrite:false refuses an existing file", !res.ok, res.error.slice(0, 300))
    s.check("4-guard/create-only", "the create-only refusal names the file and `overwrite: true`", /already exists/.test(res.error) && /overwrite:\s*true/.test(res.error), res.error.slice(0, 400))
    s.check("4-guard/create-only", "the file is untouched", readFileSync(BIG, "utf8") === BIG_ORIG, readFileSync(BIG, "utf8").slice(0, 120))
    s.check("4-guard/create-only", "ZERO BYTES CHANGED", d.added.length + d.removed.length + d.changed.length === 0, JSON.stringify(d))
  }
  // (d) THE FALSE-POSITIVE HALF: a legitimate SMALL edit must NOT be blocked.
  // A guard that refuses everything is as broken as one that refuses nothing, and
  // this is the assertion the guard's own threshold exists to satisfy.
  {
    await resetAndIndex()
    const res = await edit({ mode: "write", filePath: "src/big.ts", content: BIG_ORIG.replace("line01 = 1", "line01 = 101"), format: false })
    s.check("4-guard/small-edit-passes", "a one-line change to a 12-line file is ALLOWED", res.ok, res.error.slice(0, 400))
    s.check("4-guard/small-edit-passes", "and it landed", readFileSync(BIG, "utf8").includes("line01 = 101"), readFileSync(BIG, "utf8").slice(0, 80))
  }
  // (e) a REPLACEMENT that keeps more than half is allowed without overwrite
  {
    await resetAndIndex()
    const content = BIG_ORIG.split("\n").map((l, i) => (i === 0 ? "export const line01 = 1001" : l)).join("\n")
    const res = await edit({ mode: "write", filePath: "src/big.ts", content, format: false })
    s.check("4-guard/majority-kept-passes", "a 11-of-12-line replacement is ALLOWED without overwrite", res.ok, res.error.slice(0, 300))
  }
  // (f) a NEW file is never guarded (nothing to protect)
  {
    await resetAndIndex()
    const res = await edit({ mode: "write", filePath: "src/brand-new.ts", content: "export const fresh = 1\n", format: false })
    s.check("4-guard/new-file", "creating a NEW file is allowed", res.ok, res.error.slice(0, 300))
    s.check("4-guard/new-file", "and the file exists on disk", existsSync(path.join(FX, "src/brand-new.ts")), "")
  }

  // ══ SWEEP 5 · BATCH ATOMICITY ══════════════════════════════════════════
  // (a) a valid batch lands EVERY entry
  {
    await resetAndIndex()
    const res = await edit({
      mode: "batch",
      format: false,
      edits: [
        { mode: "update", symbolName: "one", newContent: "export function one(x: number): number {\n  return 71\n}" },
        { mode: "update", symbolName: "two", newContent: "export function two(x: number): number {\n  return 72\n}" },
      ],
    })
    s.check("5-batch/valid", "the valid batch succeeds", res.ok, res.error.slice(0, 300))
    s.check("5-batch/valid", "both entries landed on disk", readFileSync(A, "utf8").includes("return 71") && readFileSync(B, "utf8").includes("return 72"), `${readFileSync(A, "utf8").slice(0, 60)} | ${readFileSync(B, "utf8").slice(0, 60)}`)
    s.check("5-batch/valid", "envelope committed 2 / restored 0", res.json?.envelope?.committed === 2 && res.json?.envelope?.restored === 0, JSON.stringify(res.json?.envelope))
  }
  // (b) PLAN-stage invalid entry -> the FIRST entry's write must not appear
  {
    await resetAndIndex()
    const before = treeHashes()
    const res = await edit({
      mode: "batch",
      format: false,
      edits: [
        { mode: "update", symbolName: "one", newContent: "export function one(x: number): number {\n  return 81\n}" },
        { mode: "update", symbolName: "doesNotExist", newContent: "export function doesNotExist() {}" },
      ],
    })
    const d = diff(before, treeHashes())
    s.check("5-batch/plan-stage-invalid", "refused", !res.ok, res.error.slice(0, 300))
    s.check("5-batch/plan-stage-invalid", "the refusal names ENTRY 1", /batch entry 1/.test(res.error), res.error.slice(0, 300))
    s.check("5-batch/plan-stage-invalid", "the FIRST entry did not land", !readFileSync(A, "utf8").includes("return 81"), readFileSync(A, "utf8").slice(0, 120))
    s.check("5-batch/plan-stage-invalid", "ZERO BYTES CHANGED", d.added.length + d.removed.length + d.changed.length === 0, JSON.stringify(d))
    s.check("5-batch/plan-stage-invalid", "refusedBeforeWriting is declared", res.json?.refusedBeforeWriting === true, JSON.stringify(res.json?.refusedBeforeWriting))
  }
  // (c) a batch that re-targets ONE file twice is refused by entry index
  {
    await resetAndIndex()
    const before = treeHashes()
    const res = await edit({
      mode: "batch",
      format: false,
      edits: [
        { mode: "update", symbolName: "one", newContent: "export function one(x: number): number {\n  return 91\n}" },
        { mode: "update", symbolName: "caller", filePath: "src/a.ts", newContent: "export function caller(x: number): number {\n  return 92\n}" },
      ],
    })
    const d = diff(before, treeHashes())
    s.check("5-batch/duplicate-target", "refused", !res.ok, res.error.slice(0, 300))
    s.check("5-batch/duplicate-target", "the refusal says both entries resolve to one file", /both resolve|discard|one entry/i.test(res.error), res.error.slice(0, 400))
    s.check("5-batch/duplicate-target", "ZERO BYTES CHANGED", d.added.length + d.removed.length + d.changed.length === 0, JSON.stringify(d))
  }
  // (d) `files` fan-out: every listed file receives the entry, and a repeated path is refused
  {
    await resetAndIndex()
    const res = await edit({
      mode: "batch",
      format: false,
      files: ["src/a.ts", "src/b.ts"],
      edits: [{ mode: "insert", targetSymbolName: "shared", position: "inside-top", newContent: "  const fanned = 1" }],
    })
    s.check("5-batch/files-fanout", "the fan-out batch succeeds", res.ok, res.error.slice(0, 400))
    s.check("5-batch/files-fanout", "BOTH files received the entry", readFileSync(A, "utf8").includes("fanned") && readFileSync(B, "utf8").includes("fanned"), `${readFileSync(A, "utf8").includes("fanned")} ${readFileSync(B, "utf8").includes("fanned")}`)
    await resetAndIndex()
    const before = treeHashes()
    const dup = await edit({ mode: "batch", format: false, files: ["src/a.ts", "src/a.ts"], edits: [{ mode: "update", symbolName: "one", newContent: "x" }] })
    const d = diff(before, treeHashes())
    s.check("5-batch/files-fanout", "a repeated path in `files` is REFUSED", !dup.ok && /repeats/i.test(dup.error), dup.error.slice(0, 300))
    s.check("5-batch/files-fanout", "and nothing was written", d.added.length + d.removed.length + d.changed.length === 0, JSON.stringify(d))
  }

  process.exit(s.verdict())
})()
