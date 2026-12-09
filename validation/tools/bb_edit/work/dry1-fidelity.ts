// DRY-1 — dry-run fidelity.
//
// Claim under test (descriptor + docs): `dryRun` "previews the planned changes
// without writing any file", and the preview is the PLAN a real run would execute.
// A dry run that disagrees with the real run is worse than no dry run: it is a
// safety check that lies in the safe-looking direction.
//
// The property, stated so it can fail: for the SAME request, the dry answer's
// per-file `before`/`after` must equal, byte for byte, what a real run then
// reports as `before`/`after` and what actually lands on disk. And the dry run
// itself must leave the tree untouched.
//
// Run across every mode that plans a file, plus a batch, plus the two refusal
// shapes (a refusal must be identical dry and real — a dry run that refuses what a
// real run accepts, or vice versa, is the same lie).
import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { FX, Probe, diffHashes, edit, indexFixture, isRefused, refusalText, treeHashes } from "./probe"

const FIX = "dry"
const root = path.join(FX, FIX)
const p = new Probe("DRY-1 dry-run fidelity")

const FILES: Record<string, string> = {
  "package.json": '{ "name": "edit-fx-dry", "version": "0.0.1", "private": true }\n',
  "src/main.ts": [
    "export function greet(name: string): string {",
    '  return "hi " + name',
    "}",
    "",
    "export function other(): number {",
    "  return 1",
    "}",
    "",
  ].join("\n"),
  "src/consumer.ts": 'import { greet } from "./main"\n\nexport const shouted = greet("x")\n',
}

function reset(): void {
  for (const [rel, content] of Object.entries(FILES)) writeFileSync(path.join(root, rel), content)
}

reset()
p.check("fixture indexed", indexFixture(FIX).ok)

type Case = { name: string; args: Record<string, unknown> }
const CASES: Case[] = [
  {
    name: "update",
    args: { mode: "update", symbolName: "greet", newContent: "export function greet(name: string): string {\n  return `hi ${name}`\n}" },
  },
  {
    name: "insert",
    args: { mode: "insert", targetSymbolName: "other", position: "before", newContent: "export const marker = true\n" },
  },
  {
    name: "delete",
    args: { mode: "delete", symbolName: "other" },
  },
  {
    name: "refactor",
    args: { mode: "refactor", symbolName: "greet", newName: "salute" },
  },
  {
    name: "write",
    args: { mode: "write", filePath: "src/fresh.ts", content: "export const fresh = 1\n" },
  },
  {
    name: "batch",
    args: {
      mode: "batch",
      edits: [
        { mode: "update", symbolName: "other", newContent: "export function other(): number {\n  return 2\n}" },
        { mode: "write", filePath: "src/extra.ts", content: "export const extra = 3\n" },
      ],
    },
  },
]

for (const c of CASES) {
  reset()
  indexFixture(FIX)
  const beforeTree = treeHashes(FIX)

  // ── dry pass ────────────────────────────────────────────────────────────
  const dry = edit(FIX, { ...c.args, dryRun: true, format: false })
  const afterDry = treeHashes(FIX)
  const dDry = diffHashes(beforeTree, afterDry)
  p.check(`${c.name}: dry run answers`, dry.json !== null, dry.stderr.slice(-300))
  p.check(`${c.name}: dry run WROTE NOTHING (whole-tree hash)`, dDry.added.length + dDry.removed.length + dDry.changed.length === 0, JSON.stringify(dDry))
  p.check(`${c.name}: dry answer says dryRun`, dry.json?.dryRun === true, JSON.stringify(dry.json?.dryRun))
  p.check(`${c.name}: dry answer says committed 0 / restored 0`, dry.json?.envelope?.committed === 0 && dry.json?.envelope?.restored === 0, JSON.stringify(dry.json?.envelope))
  p.check(`${c.name}: dry answer does NOT claim validated/reindexed work it skipped`, dry.json?.validated !== true && dry.json?.reindexed !== true, JSON.stringify({ v: dry.json?.validated, r: dry.json?.reindexed }))
  p.check(`${c.name}: every planned entry is planned:true committed:false`, (dry.json?.envelope?.entries ?? []).every((e: any) => e.planned === true && e.committed === false), JSON.stringify(dry.json?.envelope?.entries))

  const planned = (dry.json?.changes ?? []).map((ch: any) => ({ path: path.relative(root, ch.path), before: ch.before, after: ch.after }))

  // ── real pass ───────────────────────────────────────────────────────────
  const real = edit(FIX, { ...c.args, dryRun: false, format: false })
  p.check(`${c.name}: real run answers`, real.json !== null, real.stderr.slice(-300))
  const realChanges = (real.json?.changes ?? []).map((ch: any) => ({ path: path.relative(root, ch.path), before: ch.before, after: ch.after }))

  // ── THE PROPERTY: the dry plan IS the real plan ─────────────────────────
  p.eq(`${c.name}: dry plan equals real plan (path+before+after, byte for byte)`, planned, realChanges)

  // and the real `after` is what is actually on disk
  if (!isRefused(real)) {
    for (const ch of realChanges) {
      const onDisk = readFileSync(path.join(root, ch.path), "utf8")
      p.check(`${c.name}: the reported 'after' for ${ch.path} IS the bytes on disk`, onDisk === ch.after, `disk ${onDisk.length}B vs reported ${ch.after.length}B`)
    }
  }

  // ── the refusal shapes must agree dry and real ─────────────────────────
  const dryRefused = isRefused(dry)
  const realRefused = isRefused(real)
  p.check(`${c.name}: a refusal is the SAME dry and real`, dryRefused === realRefused, `dry=${dryRefused} real=${realRefused}`)
  if (dryRefused && realRefused) {
    p.check(`${c.name}: the refusal text is the same dry and real`, refusalText(dry).replace(/dryRun[^ ]*/g, "") === refusalText(real).replace(/dryRun[^ ]*/g, ""), `${refusalText(dry).slice(0, 120)} | ${refusalText(real).slice(0, 120)}`)
  }
}

// ── a refusal must be identical dry and real too ──────────────────────────
for (const bad of [
  { name: "unknown symbol", args: { mode: "update", symbolName: "nope", newContent: "x" } },
  { name: "ambiguous rename to same name", args: { mode: "refactor", symbolName: "greet", newName: "greet" } },
]) {
  reset()
  indexFixture(FIX)
  const before = treeHashes(FIX)
  const dry = edit(FIX, { ...bad.args, dryRun: true, format: false })
  const real = edit(FIX, { ...bad.args, dryRun: false, format: false })
  const after = treeHashes(FIX)
  const d = diffHashes(before, after)
  p.check(`refusal(${bad.name}): refused dry`, isRefused(dry), refusalText(dry).slice(0, 200))
  p.check(`refusal(${bad.name}): refused real`, isRefused(real), refusalText(real).slice(0, 200))
  p.check(`refusal(${bad.name}): same refusal text`, refusalText(dry) === refusalText(real), `${refusalText(dry).slice(0, 100)} | ${refusalText(real).slice(0, 100)}`)
  p.check(`refusal(${bad.name}): nothing written`, d.added.length + d.removed.length + d.changed.length === 0, JSON.stringify(d))
}

reset()
indexFixture(FIX)
process.exit(p.verdict())
