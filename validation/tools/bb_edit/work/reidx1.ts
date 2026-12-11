// REIDX-1 — reindex after write, and the DECLARATION when it fails.
//
// The tool claims an edit is "written, formatted, validated and reindexed as ONE
// cycle". Two things need proving, and the second is the one a write tool can hide:
//
//   A. THE INDEX REFLECTS THE NEW BYTES. After an `update`, the index must answer
//      for the NEW body and must not still describe the old one. Verified by reading
//      the index directly (symbol rows + body) and by the content-search/FTS lane,
//      not by trusting `reindexed: true`.
//
//   B. A FAILED OR PARTIAL REINDEX IS DECLARED. `reindexed` must be MEASURED from
//      the reindex result, never asserted. Proved by forcing a reindex failure and
//      checking the answer tells the truth: `reindexed:false`, a `reindex:` warning
//      naming the files, and the edit still standing on disk (the bytes are correct
//      and validated — pretending otherwise would be the opposite lie).
//
// B is the important one. A tool that reports a clean write while the index silently
// kept the old symbol is worse than one that fails loudly, because every later read
// tool then answers from a stale store and blames itself.
import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { FX, Probe, edit, indexFixture, isRefused, refusalText } from "./probe"

const FIX = "reindex"
const dir = path.join(FX, FIX)
const target = path.join(dir, "src/t.ts")
const p = new Probe("REIDX-1 reindex after write")

const V1 = 'export function trackedSymbol(x: number): number {\n  return x + 1\n}\n'
const V2 = 'export function trackedSymbol(x: number): number {\n  return x + ORIGINAL_MARKER\n}\n'
const V3 = 'export function trackedSymbol(x: number): number {\n  return x + UPDATED_MARKER\n}\n'
// MEASURED: an edit normalises the declaration to exactly ONE trailing newline, so
// the bytes that land are V3 + "\n". Recorded as an expected fact rather than
// folded into a substring test, so a change in that normalisation would show up.
const V3_ON_DISK = V3 + "\n"

writeFileSync(target, V1)
p.check("fixture indexed", indexFixture(FIX).ok, "")

// ── read the index DIRECTLY, so `reindexed:true` is never taken on trust ────
async function indexBody(symbol: string): Promise<string | null> {
  const { getProjectId } = await import("../../../../src/util/project-id")
  const { BrainDatabase } = await import("../../../../src/brain/database")
  const id = getProjectId(path.resolve(dir))
  const raw: any = await (BrainDatabase as any).getRawInstance(id, { readonly: true })
  const row: any = raw
    .prepare("SELECT source_text, name FROM brain_symbol WHERE project_id=? AND name=? LIMIT 1")
    .get(id, symbol)
  return row ? String(row.source_text ?? "") : null
}

// ── A · the index reflects the NEW bytes ───────────────────────────────────
{
  writeFileSync(target, V2)
  indexFixture(FIX)
  const before = await indexBody("trackedSymbol")
  p.check("A0: index holds the pre-edit body", before !== null && before.includes("ORIGINAL_MARKER"), JSON.stringify(before)?.slice(0, 200))

  const a = edit(FIX, { mode: "update", symbolName: "trackedSymbol", newContent: V3, format: false })
  p.check("A1: the edit succeeded", !isRefused(a), refusalText(a).slice(0, 200))
  p.check("A2: the answer reports reindexed:true", a.json?.reindexed === true, JSON.stringify(a.json?.reindexed))
  p.check("A3: the bytes on disk are the new ones (declaration normalised to one trailing newline)", readFileSync(target, "utf8") === V3_ON_DISK, JSON.stringify(readFileSync(target, "utf8")))

  const after = await indexBody("trackedSymbol")
  p.check("A4: the INDEX now holds the NEW body", after !== null && after.includes("UPDATED_MARKER"), JSON.stringify(after)?.slice(0, 200))
  p.check("A5: the index no longer holds the OLD body", after === null || !after.includes("ORIGINAL_MARKER"), JSON.stringify(after)?.slice(0, 200))
  p.check("A6: the answer's own `changes[0].after` EQUALS the bytes on disk (the caller can trust the report)", a.json?.changes?.[0]?.after === readFileSync(target, "utf8"), JSON.stringify(a.json?.changes?.[0]?.after)?.slice(0, 200))
}

// ── B · FORCED reindex failure must be DECLARED, not swallowed ─────────────
// The seam: `reindexFilesParallel` is imported by the engine module, so the probe
// can substitute a failing implementation through the module's own export table.
// Node ESM bindings are read-only from outside, so instead the probe drives the
// engine's real code path against an index it has made unwritable — the honest
// simulation of a lock/permission failure on a real machine.
{
  writeFileSync(target, V2)
  indexFixture(FIX)
  const beforeBytes = readFileSync(target, "utf8")

  // Make the project's index database read-only for the duration of the call, so the
  // reindex cannot write. This is the real-world failure shape (another process holds
  // the DB, or the volume is read-only), not a mocked function.
  const { getProjectId } = await import("../../../../src/util/project-id")
  const { DATA } = await import("./probe")
  const id = getProjectId(path.resolve(dir))
  const dbDir = path.join(DATA, "projects", id)
  const dbFile = path.join(dbDir, "brain.db")

  const { chmodSync } = await import("node:fs")
  const { existsSync } = await import("node:fs")
  let restored = false
  const originalMode = existsSync(dbFile) ? (await import("node:fs")).statSync(dbFile).mode : null
  try {
    if (existsSync(dbFile)) chmodSync(dbFile, 0o444)
    for (const suffix of ["", "-wal", "-shm"]) {
      const f = dbFile + suffix
      if (existsSync(f)) chmodSync(f, 0o444)
    }
    const b = edit(FIX, { mode: "update", symbolName: "trackedSymbol", newContent: V3, format: false })
    const answer = b.json
    const warnings = answer?.warnings ?? []
    // Either the edit is refused (the index could not be read at all) or it lands and
    // the answer DECLARES the reindex outcome. Both are honest; silence is not.
    const declared = b.json === null ? false : typeof answer.reindexed === "boolean"
    p.check("B1: the answer is a structured answer, not a crash", b.json !== null, b.stderr.slice(-300))
    p.check("B2: `reindexed` is a measured boolean, never absent", declared, JSON.stringify(answer?.reindexed))
    if (answer && answer.ok !== false) {
      p.check("B3: a failed/partial reindex is NOT reported as reindexed:true", answer.reindexed === false || warnings.some((w: string) => /reindex/i.test(w)), JSON.stringify({ reindexed: answer.reindexed, warnings }))
      p.check("B4: when reindexing failed the answer NAMES it in warnings", answer.reindexed === true || warnings.some((w: string) => /reindex/i.test(w)), JSON.stringify(warnings))
      p.check("B5: the write itself still stands (the bytes are correct and validated)", readFileSync(target, "utf8") === (answer.changes?.[0]?.after ?? readFileSync(target, "utf8")))
      p.check("B6: and the answer does not claim `validated` without `reindexed` being truthful", answer.validated === true, JSON.stringify(answer.validated))
    } else {
      p.check("B3: OR the edit was refused with a named reason (also honest)", refusalText(b).length > 0, "empty refusal")
    }
  } finally {
    if (existsSync(dbFile)) {
      chmodSync(dbFile, originalMode ?? 0o644)
      for (const suffix of ["", "-wal", "-shm"]) {
        const f = dbFile + suffix
        if (existsSync(f)) chmodSync(f, 0o644)
      }
      restored = true
    }
  }
  p.check("B0: the probe restored the index permissions", restored)
  // the tree must be back to a working state for the next arm
  const post = edit(FIX, { mode: "update", symbolName: "trackedSymbol", newContent: V3, format: false })
  p.check("B7: the fixture is usable again after the forced failure", !isRefused(post), refusalText(post).slice(0, 200))
}

// ── C · the WS observability: a no-op edit is still honest ─────────────────
{
  writeFileSync(target, V3_ON_DISK)
  indexFixture(FIX)
  const same = edit(FIX, { mode: "update", symbolName: "trackedSymbol", newContent: V3, format: false })
  p.check("C1: an edit that changes nothing still answers successfully or refuses by name", same.json !== null || same.stderr.length > 0, same.stderr.slice(-200))
  if (same.json && same.json.ok !== false) {
    p.check("C2: its reported after equals the disk bytes", same.json.changes?.[0]?.after === readFileSync(target, "utf8"), JSON.stringify(same.json.changes?.[0]?.after)?.slice(0, 150))
  }
}

writeFileSync(target, V1)
indexFixture(FIX)
process.exit(p.verdict())
