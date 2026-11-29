/**
 * B1 — THE RESIDUAL, DECODED INTO NAMED CLASSES.
 *
 * WHY THIS FILE EXISTS. The incoming gate says how MANY edges are ambiguous/unresolved; it does
 * not say WHAT they are. A quantity is not an explanation, and a lane cannot price a fix against
 * a number with no composition. This probe consumes the gate's OWN `--dump` (row-level output,
 * one line per non-resolved edge) and partitions it into named classes, each with a count and a
 * statement of WHO COULD CLOSE IT.
 *
 * THE PARTITION IS ASSERTED, NOT ASSUMED. Every dumped row lands in exactly one class and the
 * class counts must sum to the dump's row count; a mismatch prints MISMATCH and exits 1. That is
 * what keeps this from being a story about the gate rather than a reading of it.
 *
 * THE KEY SPACE IS BUILT FOR THE REPOS THE DUMP NAMES, not for the corpus: the point is to ask
 * "does THIS edge's project declare its target", which is a per-project question and needs only
 * that project's files.
 *
 * Usage:
 *   npx tsx validation/m14/fixtures/bash/probe-bash-residue-classes.mts <dump-file>
 */
import { execFileSync } from "node:child_process"
import { readdirSync, readFileSync, statSync } from "node:fs"
import * as path from "node:path"

const ROOT = path.resolve(import.meta.dirname, "..", "..", "..", "..")
const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const DUMP = process.argv[2]
if (!DUMP) {
  console.error("usage: probe-bash-residue-classes.mts <dump-file>")
  process.exit(2)
}

type Row = { label: string; outcome: string; tgt: string; file: string; claim: string; spec: string; bind: string; reason: string }
const rows: Row[] = []
for (const l of readFileSync(DUMP, "utf8").split("\n")) {
  if (!l.startsWith("DUMP\t")) continue
  const c = l.split("\t")
  if (c[1] === "BOUND") continue
  rows.push({ label: c[1], outcome: c[2], tgt: c[3] ?? "", file: c[4] ?? "", claim: c[5] ?? "-", spec: c[6] ?? "-", bind: c[7] ?? "-", reason: c[8] ?? "-" })
}

/** `srcFile:line` -> the file with the `:line` suffix removed. A path may itself contain `:`, so the
 *  LINE is the last segment. The path may be ABSOLUTE (the gate prints the path it parsed) or already
 *  repo-relative, so it is normalised against the corpus root in ONE place rather than at each use. */
const fileOf = (f: string): string => {
  const i = f.lastIndexOf(":")
  const bare = i > 0 && /^\d+$/.test(f.slice(i + 1)) ? f.slice(0, i) : f
  const abs = path.resolve(bare)
  const rel = path.relative(path.resolve(CR), abs)
  return rel.startsWith("..") ? bare : rel.split(path.sep).join("/")
}
const reposNeeded = new Set<string>()
for (const r of rows) reposNeeded.add(fileOf(r.file).split("/")[0])

const { parseFile } = await import(`${ROOT}/src/ast/pool-worker.ts`)
const declCount = new Map<string, Map<string, number>>()
const fileNames = new Map<string, Set<string>>()
for (const repo of [...reposNeeded].sort()) {
  const dir = path.join(CR, repo)
  const m = new Map<string, number>()
  declCount.set(repo, m)
  let tracked: string[] = []
  try {
    execFileSync("git", ["-C", dir, "rev-parse", "--git-dir"], { stdio: "ignore" })
    tracked = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }).split("\0").filter(Boolean)
  } catch {
    continue
  }
  for (const rel of tracked) {
    if (!/\.(sh|bash|zsh)$/i.test(rel)) continue
    const abs = path.join(dir, rel)
    try { if (statSync(abs).size > 1048576) continue } catch { continue }
    let r: any
    try { r = await parseFile(abs, repo, { projectRoot: repo } as any) } catch { continue }
    const names = new Set<string>()
    for (const s of r?.symbols ?? []) {
      const n = String(s?.name ?? "")
      if (!n) continue
      m.set(n, (m.get(n) ?? 0) + 1)
      names.add(n)
      // THE ALIAS IS THE SAME DECLARATION — the gate indexes `qualifiedName` beside every
      // symbol for exactly this reason (`incoming-gate.ts` "endpoint keys indexed:
      // name + N qualifiedName alias(es)"), and a probe that skips it reports a class
      // ("script-basename-not-a-symbol") that the gate can actually resolve. Counted on the
      // same key with a SECOND spelling, so the declaration count stays honest.
      const q = String((s as any)?.qualifiedName ?? "")
      if (q.length > 0 && q !== n) {
        m.set(q, (m.get(q) ?? 0) + 1)
        names.add(q)
      }
    }
    fileNames.set(`${repo}/${rel}`, names)
  }
}

const isPath = (t: string): boolean => t.includes("/") || t.includes("\\")
const isDynamic = (t: string): boolean => t.includes("$") || /[\s{}`<>"']/.test(t)
const isNamespaced = (t: string): boolean => t.includes(":")
const hasDot = (t: string): boolean => t.includes(".")

const classes = new Map<string, number>()
const add = (k: string): void => { classes.set(k, (classes.get(k) ?? 0) + 1) }

for (const r of rows) {
  const rel = fileOf(r.file)
  const repo = rel.split("/")[0]
  const tgt = r.tgt
  const p = r.label
  const m = declCount.get(repo)
  const own = fileNames.get(rel)
  if (isDynamic(tgt) && !isPath(tgt)) { add(`${p}|computed-or-non-name`); continue }
  if (isPath(tgt)) {
    if (tgt.includes("$")) { add(`${p}|path-variable-rooted`); continue }
    if (tgt.startsWith("/")) { add(`${p}|path-absolute`); continue }
    add(`${p}|path-relative`); continue
  }
  if (isNamespaced(tgt)) { add(`${p}|namespaced-bash-function`); continue }
  const inProject = m?.get(tgt) ?? 0
  const inOwn = own?.has(tgt) ?? false
  if (inOwn && inProject > 1) { add(`${p}|same-file-declared-also-collides`); continue }
  if (inOwn) { add(`${p}|same-file-declared`); continue }
  if (inProject === 1) { add(`${p}|declared-elsewhere-unique`); continue }
  if (inProject > 1) { add(`${p}|declared-elsewhere-collides`); continue }
  if (hasDot(tgt)) { add(`${p}|script-basename-not-a-symbol`); continue }
  add(`${p}|bare-identifier-nowhere-in-project`)
}

const total = rows.length
let sum = 0
for (const v of classes.values()) sum += v
console.log(`population: key space over ${reposNeeded.size} repo(s) named by the dump (admitted .sh/.bash/.zsh, 1 MiB cap)`)
console.log(`dump rows: ${total}   partition sum: ${sum}   ${sum === total ? "EXACT" : "MISMATCH"}`)
console.log("")
console.log(`${"count".padStart(7)}  class`)
for (const [k, v] of [...classes.entries()].sort((a, b) => b[1] - a[1])) console.log(`${String(v).padStart(7)}  ${k}`)
if (sum !== total) process.exit(1)
