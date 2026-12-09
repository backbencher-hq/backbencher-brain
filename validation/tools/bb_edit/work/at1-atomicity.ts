// AT-1 — batch atomicity: the decisive safety test for a write tool.
//
// Claim under test: "batch applies several edits ... as ONE atomic call: every
// entry is planned before anything is written (so a refusal anywhere writes
// nothing), the bytes of EVERY target are re-checked together immediately before
// the first write". A batch that half-applies corrupts a repository, so this is
// the first property the lane proves.
//
// Four independent arms, each with its own failure stage:
//   A. PLAN-stage refusal  (entry 1 names an unknown symbol)      -> nothing written
//   B. PLAN-stage refusal  (entry 1 carries a disallowed option)  -> nothing written
//   C. COMMIT-stage failure (entry 1's new content does not parse) -> first entry
//      WAS written, so the rollback must restore it BYTE-IDENTICALLY
//   D. control: the same batch, valid, all entries land
//
// Every arm hashes the whole fixture tree before and after, so "nothing written"
// is a claim about bytes on disk, not about the answer's prose.
import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { FX, Probe, diffHashes, edit, indexFixture, isRefused, refusalText, treeHashes } from "./probe"

const FIX = "atomic"
const root = path.join(FX, FIX)
const one = path.join(root, "src/one.ts")
const two = path.join(root, "src/two.ts")

const ONE_V1 = "export function one(x: number): number {\n  return x + 1\n}\n"
const TWO_V1 = "export function two(x: number): number {\n  return x + 2\n}\n"

function reset(): void {
  writeFileSync(one, ONE_V1)
  writeFileSync(two, TWO_V1)
}

const p = new Probe("AT-1 batch atomicity")

const idx = indexFixture(FIX)
p.check("fixture indexed", idx.ok, idx.ok ? "" : idx.out.slice(-400))

// ── A · PLAN-stage refusal: unknown symbol in the SECOND entry ─────────────
reset()
{
  const before = treeHashes(FIX)
  const a = edit(FIX, {
    mode: "batch",
    format: false,
    edits: [
      { mode: "update", symbolName: "one", newContent: "export function one(x: number): number {\n  return x + 100\n}" },
      { mode: "update", symbolName: "doesNotExist", newContent: "export function doesNotExist() {}" },
    ],
  })
  const after = treeHashes(FIX)
  const d = diffHashes(before, after)
  p.check("A: plan-stage refusal is an error", isRefused(a), refusalText(a))
  p.check("A: refusal names the offending ENTRY index", /batch entry 1/.test(refusalText(a)), refusalText(a))
  p.check("A: refusal says nothing was written", a.json?.refusedBeforeWriting === true, JSON.stringify(a.json?.refusedBeforeWriting))
  p.check("A: NO FILE CHANGED on disk", d.added.length + d.removed.length + d.changed.length === 0, JSON.stringify(d))
  p.check("A: envelope declares zero committed", a.json?.envelope?.committed === 0, JSON.stringify(a.json?.envelope))
}

// ── B · PLAN-stage refusal: a disallowed option inside the second entry ────
reset()
{
  const before = treeHashes(FIX)
  const a = edit(FIX, {
    mode: "batch",
    format: false,
    edits: [
      { mode: "update", symbolName: "one", newContent: "export function one(x: number): number {\n  return x + 200\n}" },
      // `newName` is not an option `update` accepts; the boundary table must
      // refuse it INSIDE an entry, naming the entry index.
      { mode: "update", symbolName: "two", newContent: "export function two() {}", newName: "renamed" },
    ],
  })
  const after = treeHashes(FIX)
  const d = diffHashes(before, after)
  p.check("B: bad per-entry option is refused", isRefused(a), refusalText(a))
  p.check("B: refusal names the ENTRY index", /batch entry 1/.test(refusalText(a)), refusalText(a))
  p.check("B: refusal names the option and the mode that accepts it", /newName/.test(refusalText(a)) && /refactor/.test(refusalText(a)), refusalText(a))
  p.check("B: NO FILE CHANGED on disk", d.added.length + d.removed.length + d.changed.length === 0, JSON.stringify(d))
}

// ── C · COMMIT-stage failure: the first entry writes, then must roll back ──
reset()
{
  const before = treeHashes(FIX)
  const a = edit(FIX, {
    mode: "batch",
    format: false,
    edits: [
      { mode: "update", symbolName: "one", newContent: "export function one(x: number): number {\n  return x + 55555\n}" },
      { mode: "update", symbolName: "two", newContent: "export function two(x: number): number {\n  return x + (((\n}" },
    ],
  })
  const after = treeHashes(FIX)
  const d = diffHashes(before, after)
  p.check("C: commit-stage failure is an error", isRefused(a), refusalText(a))
  p.check("C: failure is a VALIDATION failure", /validation failed/.test(refusalText(a)), refusalText(a))
  p.check("C: it really did commit first (not a plan refusal)", (a.json?.envelope?.committed ?? 0) > 0, JSON.stringify(a.json?.envelope))
  p.check("C: every committed file is restored", a.json?.envelope?.committed === a.json?.envelope?.restored, JSON.stringify(a.json?.envelope))
  p.check("C: envelope.failed is empty", (a.json?.envelope?.failed ?? []).length === 0, JSON.stringify(a.json?.envelope?.failed))
  p.check("C: tree is BYTE-IDENTICAL after rollback", d.added.length + d.removed.length + d.changed.length === 0, JSON.stringify(d))
  p.check("C: rolledBack is true", a.json?.rolledBack === true)
  // The critical half: prove the FIRST entry's bytes are the ORIGINAL bytes, not
  // merely "some bytes". A restore that wrote the wrong content would still be a
  // changed-hash, but a restore that happened to be equal is what we assert.
  p.eq("C: one.ts content is the exact pre-edit original", readFileSync(one, "utf8"), ONE_V1)
  p.eq("C: two.ts content is the exact pre-edit original", readFileSync(two, "utf8"), TWO_V1)
}

// ── D · control: the same batch, valid, lands every entry ─────────────────
reset()
{
  const a = edit(FIX, {
    mode: "batch",
    format: false,
    edits: [
      { mode: "update", symbolName: "one", newContent: "export function one(x: number): number {\n  return x + 1000000\n}" },
      { mode: "update", symbolName: "two", newContent: "export function two(x: number): number {\n  return x\n}" },
    ],
  })
  p.check("D: valid batch succeeds", a.json?.ok !== false, JSON.stringify(a.json?.error))
  p.check("D: both entries committed", a.json?.envelope?.committed === 2, JSON.stringify(a.json?.envelope))
  p.check("D: nothing restored", a.json?.envelope?.restored === 0, JSON.stringify(a.json?.envelope))
  p.check("D: one.ts changed on disk", readFileSync(one, "utf8").includes("1000000"), readFileSync(one, "utf8"))
  p.check("D: two.ts changed on disk", readFileSync(two, "utf8").includes("return x\n"), readFileSync(two, "utf8"))
  p.check("D: answer reports validated", a.json?.validated === true)
  p.check("D: answer reports reindexed", a.json?.reindexed === true)
}

// leave the fixture in its committed-from state for the next probe
reset()
const idx2 = indexFixture(FIX)
p.check("fixture left cleanly indexed", idx2.ok)

process.exit(p.verdict())
