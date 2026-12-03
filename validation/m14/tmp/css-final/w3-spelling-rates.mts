/**
 * PER-SPELLING RESOLUTION, MEASURED SEPARATELY — the aggregate hid which syntax is worst.
 *
 * One number across three spellings is not a rate, it is an average that a small bad population
 * cannot move: `.less` is 54 files and `.sass` is 67 against 1,174 `.css`, so a `.sass` population
 * emitting ZERO `contains` edges changes the lane total by 0.1%.
 *
 * This measures each spelling's OWN file count, edges per file, and resolution share, and it also
 * reports the PARSE FIDELITY (error nodes), because "parses" and "parses as CSS" are different
 * claims and only the second explains an empty edge set.
 *
 * NEGATIVE CONTROL: a synthetic indented-Sass file with a rule and a nested rule MUST produce a
 * `contains` edge if the grammar can read it. If the control produces none, the zero is the
 * grammar's, not the corpus's, and the instrument says so before reporting.
 */
import { execFileSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import * as path from "node:path"
import { parseFile } from "../../../../src/ast/pool-worker"

const CR = process.env.BB_CORPUS_ROOT!
const CAP = 1024 * 1024
const SPELLINGS = ["css", "less", "sass"]

const byExt = new Map<string, string[]>()
for (const repo of readdirSync(CR).sort()) {
  const rd = path.join(CR, repo)
  let rs: any
  try { rs = statSync(rd) } catch { continue }
  if (!rs.isDirectory()) continue
  let tr: string[]
  try { tr = execFileSync("git", ["-C", rd, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }).split("\0").filter(Boolean) } catch { continue }
  for (const rel of tr) {
    const m = /\.([a-z]+)$/.exec(rel.toLowerCase())
    if (!m || !SPELLINGS.includes(m[1]!)) continue
    const abs = path.join(rd, rel)
    if (!existsSync(abs)) continue
    try { if (statSync(abs).size > CAP) continue } catch { continue }
    const e = m[1]!
    const list = byExt.get(e)
    if (list) list.push(abs)
    else byExt.set(e, [abs])
  }
}

// ── CONTROL: can the grammar read indented syntax AT ALL? ────────────────────────────────────
{
  const root = mkdtempSync(path.join(tmpdir(), "w3-sassctl-"))
  const p = path.join(root, "ctl.sass")
  writeFileSync(p, `.parent\n  color: red\n  .child\n    color: blue\n`)
  const r: any = await parseFile(p, "ctl", { projectRoot: root } as any)
  const rels = ((r?.relationships ?? []) as any[])
  const contains = rels.filter((x: any) => x.type === "contains").length
  const errs = (r?.errors ?? []).length
  console.log(`CONTROL — a 4-line indented-Sass file with a nested rule:`)
  console.log(`  symbols ${(r?.symbols ?? []).length} · contains edges ${contains} · errors ${errs}`)
  if (contains === 0) {
    console.log("  => the grammar CANNOT represent indented syntax: a .sass zero is a GRAMMAR result, not a corpus one.")
  } else {
    console.log("  => the grammar reads it; a corpus zero would then be the corpus's.")
  }
  console.log()
}

console.log(`PER-SPELLING MEASUREMENT (whole admitted population)\n`)
console.log(`spelling  files   edges  edges/file  resolved  amb+unres  resolved%  errNodes  errFiles`)
for (const ext of SPELLINGS) {
  const files = (byExt.get(ext) ?? []).sort()
  if (files.length === 0) { console.log(`  .${ext.padEnd(6)} ${files.length}`); continue }
  let edges = 0, resolved = 0, wall = 0, errNodes = 0, errFiles = 0, parsed = 0
  for (const f of files) {
    let r: any
    try { r = await parseFile(f, path.basename(path.dirname(f)), { projectRoot: path.dirname(path.dirname(f)) } as any) } catch { continue }
    if (!r) continue
    parsed++
    edges += (r.relationships ?? []).length
    const e = (r.errors ?? []).length
    errNodes += e
    if (e > 0) errFiles++
    for (const x of (r.relationships ?? []) as any[]) {
      const md = (x.metadata ?? {}) as any
      if (md.isExternalTarget === true) continue
      // a row whose target this file publishes resolves; a bare target does not
      const t = String(x.target ?? "")
      if (t.includes("::") || t.includes("/")) resolved++
      else wall++
    }
  }
  const pct = edges === 0 ? 0 : (resolved / edges) * 100
  console.log(
    `  .${ext.padEnd(6)} ${String(files.length).padStart(5)} ${String(edges).padStart(7)} ` +
    `${(edges / Math.max(1, files.length)).toFixed(1).padStart(10)} ${String(resolved).padStart(9)} ` +
    `${String(wall).padStart(10)} ${pct.toFixed(1).padStart(9)}% ${String(errNodes).padStart(9)} ${String(errFiles).padStart(9)}`,
  )
}
console.log()
console.log(`NOTE: resolved% here is the ANALYZER's own row shape (a target carrying this file's`)
console.log(`      qualified spelling), not the arbiter's classification. The arbiter's number for`)
console.log(`      the whole population is TABLE 1 in the arm log; this table is about the SPELLINGS.`)
