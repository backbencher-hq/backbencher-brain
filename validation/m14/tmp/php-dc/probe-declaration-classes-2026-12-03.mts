/**
 * THE DECLARATION'S CLASSES — a partition of the FULL 81,613 residual (both columns), each class
 * carrying the discriminating FACT a ruling can be refuted on.
 *
 * THE DEFECT THIS INSTRUMENT EXISTS TO PRICE. `php-cause-census.ts` splits the residual by the
 * TARGET'S SHAPE and, for bare names, by the REPO SPREAD of the reporting targets. It never asks
 * whether the reporting PROJECT DECLARES the name — so its `bareNameExternalEvidence` (29,227 over
 * 48,378) and `bareNameSingleRepo` (13,958) both call their rows "declared nowhere" while 23,188 of
 * the unresolved rows ARE declared in the project that reports them. Those rows are not the external
 * boundary; they are rows where production WITHDREW a binding the name model would have made (the
 * owner channel's `declined`) or where the name model's own count is >1 and no channel settled it.
 *
 *   declaredNowhere  the project declares the name ZERO times — the external boundary
 *   declaredWithdrawn the project DECLARES the name (once, or more with the own file's copy present),
 *                    so the row cannot be external; production holds NULL because a channel withdrew
 *                    it. THIS IS A GAP IN PRODUCTION'S REACH, counted as one, and it is the class
 *                    the lane's five committed rulings never named.
 *
 * USAGE  BB_CORPUS_ROOT=… npx tsx … <gate-dump.txt> [--json=<out>]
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

const declCount = new Map<string, Map<string, number>>()
const declFiles = new Map<string, Map<string, Set<string>>>()
for (const { repo, files } of repos) {
  const d = new Map<string, number>(); const df = new Map<string, Set<string>>()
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
  declCount.set(repo, d); declFiles.set(repo, df)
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
const dotted = (t: string) => t.includes(".") && !PATHISH(t)
const qualified = (t: string) => t.includes("\\") && !PATHISH(t)

// repo spread PER (label,target) over the residual, so "from >= 2 repos" is a measured fact
const reposByTarget = new Map<string, Set<string>>()
for (const r of rows) { if (!RESID.has(r.outcome) || !r.target) continue; const k = `${r.label}\u0000${r.target}`; const s = reposByTarget.get(k) ?? new Set(); s.add(r.repo); reposByTarget.set(k, s) }

/** THE CLASSES. Each is a (shape, declared?, spread) tuple, so the partition is by FACT not by list. */
type ClassName =
  | "partOfPathNotClaimable"
  | "qualifiedNameDeclaredNowhere"
  | "bareNameDeclaredNowhereMultiRepo"
  | "bareNameDeclaredNowhereSingleRepo"
  | "memberTargetDeclaredNowhere"
  | "declaredButWithdrawnMultiRepo"
  | "declaredButWithdrawnSingleRepo"
  | "ambiguousBareName"
  | "ambiguousQualifiedName"
  | "ambiguousMemberTarget"
function classOf(r: Row): ClassName | null {
  const d = declCount.get(r.repo)?.get(r.target) ?? 0
  const spread = reposByTarget.get(`${r.label}\u0000${r.target}`)?.size ?? 0
  if (r.label === "part_of") return "partOfPathNotClaimable"
  if (PATHISH(r.target)) return null
  if (r.outcome === "unresolved") {
    if (qualified(r.target)) return d === 0 ? "qualifiedNameDeclaredNowhere" : "declaredButWithdrawnSingleRepo"
    if (dotted(r.target)) return d === 0 ? "memberTargetDeclaredNowhere" : "declaredButWithdrawnSingleRepo"
    if (d === 0) return spread >= 2 ? "bareNameDeclaredNowhereMultiRepo" : "bareNameDeclaredNowhereSingleRepo"
    return spread >= 2 ? "declaredButWithdrawnMultiRepo" : "declaredButWithdrawnSingleRepo"
  }
  if (qualified(r.target)) return "ambiguousQualifiedName"
  if (dotted(r.target)) return "ambiguousMemberTarget"
  return "ambiguousBareName"
}

/** THE FACT EACH CLASS RESTS ON — recomputed, so a ruling's premise is refutable row by row. */
function factOf(c: ClassName, r: Row): { ok: boolean; why: string } {
  const d = declCount.get(r.repo)?.get(r.target) ?? 0
  const own = (declFiles.get(r.repo)?.get(r.target) ?? new Set<string>()).has(r.src)
  const spread = reposByTarget.get(`${r.label}\u0000${r.target}`)?.size ?? 0
  switch (c) {
    case "partOfPathNotClaimable": return r.claimKind === "-" ? { ok: true, why: `no claim` } : { ok: false, why: `claimKind "${r.claimKind}"` }
    case "qualifiedNameDeclaredNowhere": return d === 0 ? { ok: true, why: `0 declarations of the FQN` } : { ok: false, why: `decls ${d}` }
    case "bareNameDeclaredNowhereMultiRepo": return d === 0 && spread >= 2 ? { ok: true, why: `0 declarations · ${spread} repos` } : { ok: false, why: `decls ${d} · repos ${spread}` }
    case "bareNameDeclaredNowhereSingleRepo": return d === 0 && spread === 1 ? { ok: true, why: `0 declarations · 1 repo` } : { ok: false, why: `decls ${d} · repos ${spread}` }
    case "memberTargetDeclaredNowhere": return d === 0 ? { ok: true, why: `0 declarations of the dotted spelling` } : { ok: false, why: `decls ${d}` }
    case "declaredButWithdrawnMultiRepo":
    case "declaredButWithdrawnSingleRepo":
      return d > 0 ? { ok: true, why: `decls ${d}${own ? " (own file holds a copy)" : ""} — the project declares it, so the row is NOT external` } : { ok: false, why: `decls 0 — a declared-nowhere row cannot be in the withdrawn class` }
    case "ambiguousBareName": return d > 1 ? { ok: true, why: `${d} declarations` } : { ok: false, why: `decls ${d}` }
    case "ambiguousQualifiedName": return d > 1 ? { ok: true, why: `${d} declarations of the FQN` } : { ok: false, why: `decls ${d}` }
    case "ambiguousMemberTarget": return d > 1 ? { ok: true, why: `${d} declarations of the dotted spelling` } : { ok: false, why: `decls ${d}` }
  }
}

const byClass = new Map<ClassName, { rows: number; targets: Set<string>; repos: Set<string>; byOutcome: Map<string, number>; misses: string[]; verified: number; refuted: number; samples: string[] }>()
let residual = 0, unclassed = 0
for (const r of rows) {
  if (!RESID.has(r.outcome)) continue
  residual++
  const c = classOf(r)
  if (c === null) { unclassed++; continue }
  const b = byClass.get(c) ?? { rows: 0, targets: new Set(), repos: new Set(), byOutcome: new Map(), misses: [], verified: 0, refuted: 0, samples: [] }
  byClass.set(c, b)
  b.rows++; b.targets.add(r.target); b.repos.add(r.repo); b.byOutcome.set(r.outcome, (b.byOutcome.get(r.outcome) ?? 0) + 1)
  const v = factOf(c, r)
  if (v.ok) b.verified++
  else { b.refuted++; if (b.misses.length < 6) b.misses.push(`${r.label} ${path.basename(r.repo)} ${r.src.split("/").slice(-2).join("/")}:${r.line} -> ${r.target.slice(0, 90)} :: ${v.why}`) }
  if (b.samples.length < 4) b.samples.push(`${r.label} ${path.basename(r.repo)} ${r.src.split("/").slice(-2).join("/")}:${r.line} -> ${r.target.slice(0, 90)} :: ${v.why}`)
}
const sum = [...byClass.values()].reduce((a, b) => a + b.rows, 0)
const refuted = [...byClass.values()].reduce((a, b) => a + b.refuted, 0)
const failures: string[] = []
if (sum + unclassed !== residual) failures.push(`the classes sum to ${sum + unclassed} but the residual is ${residual}`)
if (refuted > 0) failures.push(`${refuted} row(s) do NOT carry their class's discriminating fact — the partition is by LIST, not by FACT`)
console.log(`PHP DECLARATION CLASSES — ${FROM}`)
console.log(`residual ${residual.toLocaleString()} · classes ${byClass.size} · sum ${sum.toLocaleString()} · path-shaped unclassed ${unclassed} · refuted ${refuted}`)
console.log(`control: ${failures.length === 0 ? "EXACT — every residual row carries its class's fact" : "*** REFUSED ***"}`)
for (const f of failures) console.error(`  · ${f}`)
console.log("")
console.log(`${"class".padEnd(38)} ${"rows".padStart(7)} ${"targets".padStart(8)} ${"repos".padStart(6)}  outcomes`)
const declaredNowhere = ["bareNameDeclaredNowhereMultiRepo", "bareNameDeclaredNowhereSingleRepo", "qualifiedNameDeclaredNowhere", "memberTargetDeclaredNowhere", "qualifiedNameDeclaredNowhere"] as ClassName[]
let dn = 0, dw = 0, amb = 0, po = 0
for (const [c, b] of [...byClass].sort((a, b) => b[1].rows - a[1].rows)) {
  console.log(`${c.padEnd(38)} ${String(b.rows).padStart(7)} ${String(b.targets.size).padStart(8)} ${String(b.repos.size).padStart(6)}  ${JSON.stringify(Object.fromEntries(b.byOutcome))}`)
}
for (const [c, b] of byClass) {
  if (declaredNowhere.includes(c)) dn += b.rows
  else if (c.startsWith("declaredButWithdrawn")) dw += b.rows
  else if (c.startsWith("ambiguous")) amb += b.rows
  else po += b.rows
}
console.log("")
console.log(`GROUP TOTALS: declaredNowhere ${dn} · declaredButWithdrawn ${dw} · ambiguous ${amb} · partOfPath ${po} · sum ${dn + dw + amb + po}`)
console.log(`  RESIDUAL ${residual} = unresolved ${dn + dw + po} + ambiguous ${amb}  (the gate's 51,120 + 30,493)`)
console.log("")
console.log("SAMPLES PER CLASS:")
for (const [c, b] of [...byClass].sort((a, b) => b[1].rows - a[1].rows)) { console.log(`  [${c}]`); for (const s of b.samples) console.log(`    ${s}`) }
for (const [c, b] of byClass) if (b.misses.length > 0) { console.log(`  MISSES ${c}:`); for (const m of b.misses) console.log(`    ${m}`) }
if (JSON_OUT) writeFileSync(path.resolve(ROOT, JSON_OUT), JSON.stringify({
  language: "php", from: FROM, generated: new Date().toISOString(),
  residual, unclassed, refuted, control: failures.length === 0 ? "exact" : "REFUSED",
  groups: { declaredNowhere: dn, declaredButWithdrawn: dw, ambiguous: amb, partOfPath: po },
  classes: Object.fromEntries([...byClass].map(([c, b]) => [c, { rows: b.rows, targets: b.targets.size, repos: b.repos.size, byOutcome: Object.fromEntries(b.byOutcome), verified: b.verified, refuted: b.refuted, samples: b.samples, misses: b.misses }])),
}, null, 2) + "\n")
if (failures.length > 0) process.exit(3)
