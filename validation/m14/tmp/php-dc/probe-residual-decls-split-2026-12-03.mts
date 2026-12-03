/**
 * THE RESIDUAL, SPLIT BY WHETHER THE TARGET IS DECLARED IN ITS OWN PROJECT — the fact that decides
 * whether a ruling may say "declared nowhere".
 *
 * WHY THIS EXISTS. My first class verifier asserted `decls === 0` for every bare-name residual row
 * and reported 23,188 REFUTED. It was not the rows that were wrong, it was the FACT: `_initDetab` is
 * declared once in FSharp.Formatting, and the gate still leaves the row unresolved because
 * `$this->_initDetab()` carries an owner and production's owner channel WITHDRAWS the name binding
 * and then DECLINES it (the analyzer published the method as a file-scope function, so
 * `<owner>._initDetab` is not a member declaration). A ruling that said "declared nowhere" about
 * that row would be FALSE — it is declared, and the binding was withdrawn by a rule.
 *
 *   decls 0  the name is declared NOWHERE in the reporting project — the external boundary
 *   decls 1  declared exactly once: the name model WOULD have resolved it, so the row is unresolved
 *            only because a channel withdrew it (the withdrawn-binding class)
 *   decls >1 more than one declaration: ambiguous by the name model itself
 *
 * USAGE  BB_CORPUS_ROOT=… npx tsx … <gate-dump.txt> [--json <out>]
 */
import { execFileSync } from "node:child_process"
import { readFileSync, readdirSync, statSync, realpathSync, writeFileSync } from "node:fs"
import * as path from "node:path"
const ROOT = path.resolve(new URL("../../../../", import.meta.url).pathname)
const CR = process.env.BB_CORPUS_ROOT ?? "<corpus-root>/bb_tests/repositories"
const SIZE_CAP = 1024 * 1024
const argv = process.argv.slice(2)
const FROM = argv.find((a) => !a.startsWith("--"))
const JSON_OUT = (() => { const h = argv.find((a) => a.startsWith("--json=")); return h ? h.slice(7) : "" })()
if (!FROM) { console.error("usage: … <gate-dump.txt> [--json=<out>]"); process.exit(2) }
const text = readFileSync(path.resolve(ROOT, FROM), "utf8")
if (/DUMP TRUNCATED/.test(text)) { console.error("REFUSED — truncated dump"); process.exit(3) }
const { parseFile } = await import(path.join(ROOT, "src/ast/pool-worker.ts"))

const repos: { repo: string; files: string[] }[] = []
for (const name of readdirSync(CR).sort()) {
  const dir = path.join(CR, name)
  try { if (!statSync(dir).isDirectory()) continue } catch { continue }
  try { execFileSync("git", ["-C", dir, "rev-parse", "--git-dir"], { stdio: "ignore" }) } catch { continue }
  let tracked: string[]
  try { tracked = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }).split("\0").filter(Boolean) } catch { continue }
  const files: string[] = []
  for (const rel of tracked) {
    const low = rel.toLowerCase()
    if (!low.endsWith(".php") && !low.endsWith(".phpt")) continue
    const abs = path.join(dir, rel)
    try { if (statSync(abs).size > SIZE_CAP) continue } catch { continue }
    files.push(abs)
  }
  files.sort()
  if (files.length > 0) repos.push({ repo: dir, files })
}
const repoOf = (f: string) => { for (const { repo } of repos) if (f === repo || f.startsWith(repo + path.sep)) return repo; return "?" }

/** THE GATE'S KEY SPACE: `name` always, plus `qualifiedName` as an ALIAS of the SAME declaration. */
const declCount = new Map<string, Map<string, number>>()
const declaredFiles = new Map<string, Map<string, Set<string>>>()
for (const { repo, files } of repos) {
  const d = new Map<string, number>()
  const df = new Map<string, Set<string>>()
  const seen = new Set<string>()
  for (const abs of files) {
    let rp = abs; try { rp = realpathSync(abs) } catch { /* keep */ }
    if (seen.has(rp)) continue; seen.add(rp)
    let res: any; try { res = await parseFile(abs, repo, { projectRoot: repo } as any) } catch { continue }
    for (const s of res.symbols ?? []) {
      const n = String(s?.name ?? ""); if (!n.length) continue
      const q = String((s as any)?.qualifiedName ?? (s as any)?.metadata?.fqn ?? "")
      const gq = q && q !== n ? q : ""
      for (const k of gq ? [n, gq] : [n]) {
        d.set(k, (d.get(k) ?? 0) + 1)
        let fs = df.get(k); if (!fs) df.set(k, (fs = new Set())); fs.add(abs)
      }
    }
  }
  declCount.set(repo, d); declaredFiles.set(repo, df)
}

const RESID = new Set(["unresolved", "ambBoth", "ambDeclOnly"])
type Row = { label: string; outcome: string; target: string; src: string; line: string; claimKind: string; repo: string }
const rows: Row[] = []
for (const line of text.split("\n")) {
  if (!line.startsWith("DUMP\t")) continue
  const f = line.split("\t")
  if (f.length < 6 || f[1] === "BOUND") continue
  const src = f[4]!.replace(/:\d+$/, "")
  rows.push({ label: f[1]!, outcome: f[2]!, target: f[3]!, src, line: (f[4]!.match(/:(\d+)$/) ?? [])[1] ?? "-", claimKind: f[5] ?? "-", repo: repoOf(src) })
}
const PATHISH = (t: string) => t.startsWith("__DIR__") || t.startsWith("__FILE__") || t.startsWith("FILE_PREFIX") || t.includes("/") || /^[a-z][a-z0-9+.-]*:\/\//i.test(t)
const shapeOf = (label: string, t: string) => label === "part_of" ? "partOfPath" : PATHISH(t) ? "pathShaped" : t.includes("\\") ? "qualifiedName" : t.includes(".") ? "memberTarget" : "bareName"

const tally = new Map<string, number>()
const samples = new Map<string, string[]>()
let residual = 0, unclassed = 0
const declaredButWithdrawn: string[] = []
for (const r of rows) {
  if (!RESID.has(r.outcome)) continue
  residual++
  const shape = shapeOf(r.label, r.target)
  if (shape === "pathShaped" || shape === "partOfPath") { unclassed++; continue }
  const d = declCount.get(r.repo)?.get(r.target) ?? 0
  const own = (declaredFiles.get(r.repo)?.get(r.target) ?? new Set<string>()).has(r.src)
  const k = `${shape}|${r.outcome === "unresolved" ? "unres" : "amb"}|decls${d === 0 ? "0" : d === 1 ? "1" : "2+"}${own ? "|ownFile" : ""}`
  tally.set(k, (tally.get(k) ?? 0) + 1)
  if (d > 0 && r.outcome === "unresolved" && declaredButWithdrawn.length < 10)
    declaredButWithdrawn.push(`${r.label} ${path.basename(r.repo)} ${r.src.split("/").slice(-2).join("/")}:${r.line} -> ${r.target} :: decls ${d}${own ? " (own file)" : " (other file)"}`)
}
const sum = [...tally.values()].reduce((a, b) => a + b, 0)
console.log(`PHP RESIDUAL — DECLARED vs NOT, per shape and column — ${FROM}`)
console.log(`residual ${residual.toLocaleString()} · classified ${sum.toLocaleString()} · pathShaped/partOf excluded from this split ${unclassed.toLocaleString()}`)
console.log(`control: ${sum + unclassed === residual ? "EXACT — the split covers every residual row" : `*** REFUSED — ${sum + unclassed} != ${residual} ***`}`)
console.log("")
for (const [k, v] of [...tally].sort((a, b) => b[1] - a[1])) console.log(`  ${k.padEnd(40)} ${String(v).padStart(7)}`)
console.log(`\nDECLARED-BUT-UNRESOLVED (the name model would have resolved; a channel withdrew it):`)
for (const s of declaredButWithdrawn) console.log(`  ${s}`)
if (JSON_OUT) writeFileSync(path.resolve(ROOT, JSON_OUT), JSON.stringify({ language: "php", from: FROM, residual, classified: sum, unclassed, tally: Object.fromEntries(tally), samples: declaredButWithdrawn, generated: new Date().toISOString() }, null, 2) + "\n")
if (sum + unclassed !== residual) process.exit(3)
