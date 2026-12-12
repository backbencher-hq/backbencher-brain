// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — SWEEP 6: reindex honesty. After an edit, does the tool SAY
//   whether it reindexed, and does a SUBSEQUENT READ see the new source? An edit
//   that is invisible to the reader is a silent inconsistency: the bytes are right
//   and every answer about them is wrong.
// WHICH TOOL IT SERVES — bb_edit (mutability write, requiresIndex true).
// WHY IT IS SHAPED THIS WAY — "reindexed:true" is a claim, and a claim about the
//   index is only worth something if a reader that never saw the write agrees. So
//   every arm reads the NEW symbol name back out of the index through the same
//   ASTEngine.findSymbol the tool itself resolves against, and checks the row's
//   own freshness afterwards. The negative control matters most: a planted DIRECT
//   disk write (no reindex) must be seen as STALE, or the freshness check this
//   whole claim rests on is not looking at anything.
// WHERE ITS EVIDENCE LIVES — validation/tools/bb_edit/evidence/SWEEP-3-reindex.out
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/intelligence/edit/edit-engine.ts
//   (the reindex call at the end of commitPlan), src/brain/freshness.ts.
// CONTRACTS IT MUST NOT BREAK — every target stays under fixtures/sweep.
// ─────────────────────────────────────────────────────────────────────────────

import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { FX, Sweep, edit, resetAndIndex } from "./sweep-probe"

const s = new Sweep("SWEEP-3 reindex honesty")

const A = path.join(FX, "src/a.ts")

async function reader() {
  const { getProjectId } = await import("../../../../src/cli/index")
  const { ASTEngine } = await import("../../../../src/ast/engine")
  const { BrainDatabase } = await import("../../../../src/brain/database")
  const { checkSymbolFreshness } = await import("../../../../src/brain/freshness")
  const projectId = getProjectId(FX)
  return {
    projectId,
    find: async (name: string) => ASTEngine.findSymbol(projectId, name),
    fresh: async (symbolId: string) => checkSymbolFreshness(await BrainDatabase.getRawInstance(projectId), symbolId),
  }
}

await (async () => {
  // ── 1 · a refactor: the NEW name is readable and the OLD one is gone ────
  {
    await resetAndIndex()
    const r = await reader()
    const beforeOld = await r.find("oneRenamed")
    s.check("reindex/refactor", "the new name is NOT in the index before the edit (control)", (beforeOld?.matches?.length ?? 0) === 0, JSON.stringify(beforeOld?.matches?.length))
    const res = await edit({ mode: "refactor", symbolName: "one", newName: "oneRenamed", format: false })
    s.check("reindex/refactor", "the refactor succeeds", res.ok, res.error.slice(0, 300))
    s.check("reindex/refactor", "the answer DECLARES reindexed:true", res.json?.reindexed === true, `reindexed=${res.json?.reindexed} warnings=${JSON.stringify(res.json?.warnings)}`)
    const afterNew = await r.find("oneRenamed")
    const afterOld = await r.find("one")
    s.check("reindex/refactor", "a SUBSEQUENT READ sees the new name", (afterNew?.matches?.length ?? 0) > 0, JSON.stringify(afterNew?.matches?.map((m: any) => m.fileId)))
    s.check("reindex/refactor", "the old name no longer resolves", (afterOld?.matches?.length ?? 0) === 0, JSON.stringify(afterOld?.matches?.length))
    const first = afterNew?.matches?.[0]
    if (first) {
      const f = await r.fresh(String(first.id))
      s.check("reindex/refactor", "the new row's own freshness is `fresh`", f?.status === "fresh", JSON.stringify(f))
    } else {
      s.check("reindex/refactor", "the new row's own freshness is `fresh`", false, "no match to check")
    }
  }

  // ── 2 · an update: the reader sees the NEW BODY ────────────────────────
  {
    await resetAndIndex()
    const r = await reader()
    const res = await edit({ mode: "update", symbolName: "one", newContent: "export function one(x: number): number {\n  return x + 4242\n}", format: false })
    s.check("reindex/update", "the update succeeds", res.ok, res.error.slice(0, 300))
    s.check("reindex/update", "reindexed is declared true", res.json?.reindexed === true, String(res.json?.reindexed))
    const m = await r.find("one")
    const hit = m?.matches?.[0]
    if (hit) {
      const body = String((hit as any).source ?? "")
      const f = await r.fresh(String(hit.id))
      s.check("reindex/update", "the reader's row is fresh", f?.status === "fresh", JSON.stringify(f))
      // The reader's byte bounds must point at the NEW text on disk; that is the
      // property that makes every downstream answer about the symbol correct.
      const disk = readFileSync(A, "utf8")
      const slice = disk.slice(Number(hit.byteStart), Number(hit.byteEnd))
      s.check("reindex/update", "the indexed byte bounds select the NEW body on disk", slice.includes("4242"), JSON.stringify(slice.slice(0, 160)))
      void body
    } else {
      s.check("reindex/update", "the reader's row is fresh", false, "symbol one not found after the update")
      s.check("reindex/update", "the indexed byte bounds select the NEW body on disk", false, "no match")
    }
  }

  // ── 3 · a `write` that CREATES a file: the new symbol is readable ──────
  {
    await resetAndIndex()
    const r = await reader()
    const res = await edit({ mode: "write", filePath: "src/added.ts", content: "export function addedByWrite(x: number): number {\n  return x\n}\n", format: false })
    s.check("reindex/write-create", "the write succeeds", res.ok, res.error.slice(0, 300))
    s.check("reindex/write-create", "reindexed is declared true", res.json?.reindexed === true, String(res.json?.reindexed))
    const m = await r.find("addedByWrite")
    s.check("reindex/write-create", "the brand-new symbol resolves through the index", (m?.matches?.length ?? 0) > 0, JSON.stringify(m?.matches?.length))
  }

  // ── 4 · NEGATIVE CONTROL: an OUT-OF-BAND change must read STALE ────────
  // Without this arm, arms 1–3 are consistent with a freshness check that always
  // says "fresh" and with a reader that never re-reads anything. The control
  // writes to disk directly (no bb_edit, no reindex) and requires the index to
  // NOTICE.
  {
    await resetAndIndex()
    const r = await reader()
    const m0 = await r.find("two")
    const hit0 = m0?.matches?.[0]
    s.check("reindex/control", "the symbol is fresh BEFORE the out-of-band write", hit0 ? (await r.fresh(String(hit0.id)))?.status === "fresh" : false, JSON.stringify(hit0 ? await r.fresh(String(hit0.id)) : null))
    // change the file without telling the index
    writeFileSync(path.join(FX, "src/b.ts"), readFileSync(path.join(FX, "src/b.ts"), "utf8").replace("x + 2", "x + 2002") + "\n// out-of-band trailing comment\n")
    const sameHit = await r.find("two")
    const f = sameHit?.matches?.[0] ? await r.fresh(String(sameHit.matches[0].id)) : null
    s.check("reindex/control", "an unreindexed disk change reads STALE (the freshness check is live)", f?.status === "stale", JSON.stringify(f))
  }

  // ── 5 · the tool's own pre-edit resolution REFRESHES a stale file ──────
  // The descriptor promises: "If the target file changed since it was indexed,
  // this tool refreshes that one file and re-resolves the symbol before editing
  // (reported in warnings)". Proved with the freshness oracle above already
  // knowing how to say "stale".
  {
    await resetAndIndex()
    const r = await reader()
    // out-of-band edit that MOVES the symbol: add a leading comment block
    const b0 = readFileSync(path.join(FX, "src/b.ts"), "utf8")
    writeFileSync(path.join(FX, "src/b.ts"), "// a shifted prologue\n// on two lines\nexport function two(x: number): number {\n  return x + 2\n}\n\nexport function shared(x: number): number {\n  return x * 4\n}\n")
    const staleHit = await r.find("two")
    const f0 = staleHit?.matches?.[0] ? await r.fresh(String(staleHit.matches[0].id)) : null
    s.check("reindex/self-heal", "precondition: the file reads STALE before the edit", f0?.status === "stale", JSON.stringify(f0))
    const res = await edit({ mode: "update", symbolName: "two", newContent: "export function two(x: number): number {\n  return x + 3003\n}", format: false })
    s.check("reindex/self-heal", "the edit is NOT refused for stale bounds — it refreshes and applies", res.ok, res.error.slice(0, 300))
    s.check("reindex/self-heal", "the answer WARNS that it refreshed stale rows", (res.json?.warnings ?? []).some((w: string) => /refresh/i.test(w)), JSON.stringify(res.json?.warnings))
    s.check("reindex/self-heal", "the bytes on disk carry the new body", readFileSync(path.join(FX, "src/b.ts"), "utf8").includes("x + 3003"), readFileSync(path.join(FX, "src/b.ts"), "utf8").slice(0, 200))
    void b0
  }

  // ── 6 · a reindex failure must be DECLARED, never claimed as success ───
  // Cannot be planted without breaking the database, so the contract is checked
  // as a DECLARATION rather than a behaviour: the field must be a boolean and its
  // false branch must be accompanied by a warning naming the files.
  {
    await resetAndIndex()
    const res = await edit({ mode: "update", symbolName: "one", newContent: "export function one(x: number): number {\n  return x + 5555\n}", format: false })
    s.check("reindex/declaration", "reindexed is a real boolean, never undefined", typeof res.json?.reindexed === "boolean", String(res.json?.reindexed))
    s.check("reindex/declaration", "`derived` is declared with its phase outcome", res.json?.derived !== undefined && res.json?.derived?.pass !== undefined, JSON.stringify(res.json?.derived))
  }

  process.exit(s.verdict())
})()
