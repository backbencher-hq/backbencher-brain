// THE CONFIRMATION TEST THE LEAD SPECIFIED: for each dotted root the residual names, does ANY project
// file declare a package under that root? A root the corpus DOES declare is project code the claim must
// never swallow; a root it does NOT declare is the namespace class a citation can reach.
import { execSync } from "node:child_process"
import { readFileSync } from "node:fs"
const CORPUS = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const REPOS = ["grails-core", "geb", "graphql-java"]
const dump = process.argv[2]

const pkgRoots = new Set<string>()
let files = 0
for (const r of REPOS) {
  const list = execSync(`git -C ${JSON.stringify(`${CORPUS}/${r}`)} ls-files '*.groovy' '*.gradle' '*.gvy'`, { encoding: "utf8", maxBuffer: 1 << 28 }).split("\n").filter(Boolean)
  for (const rel of list) {
    let src = ""
    try { src = readFileSync(`${CORPUS}/${r}/${rel}`, "utf8") } catch { continue }
    files++
    const m = /^\s*package\s+([A-Za-z_][A-Za-z0-9_.]*)/m.exec(src)
    if (m) { const segs = m[1].split("."); pkgRoots.add(segs[0]); if (segs.length > 1) pkgRoots.add(segs.slice(0, 2).join(".")) }
  }
}
// ALSO: a root declared as a package is not enough — check the 1-segment and 2-segment prefixes.
console.log(`files scanned: ${files}   distinct declared package roots (1 & 2 segments): ${pkgRoots.size}`)

// Now classify the dump's dotted references.
const rows = readFileSync(dump, "utf8").split("\n").filter((L) => L.startsWith("DUMP\t")).map((L) => L.split("\t"))
const dotted = rows.filter((p) => (p[1] === "references" || p[1] === "calls") && /[.:]/.test(p[3] ?? "") && !String(p[3]).startsWith("("))
const byRoot = new Map<string, { declared: number; undeclared: number }>()
for (const p of dotted) {
  const segs = String(p[3]).replace(/\(.*$/, "").split(/[.:]/).filter(Boolean)
  if (segs.length < 2) continue
  const r1 = segs[0], r2 = segs.slice(0, 2).join(".")
  const isDeclared = pkgRoots.has(r1) || pkgRoots.has(r2)
  const e = byRoot.get(r1) ?? { declared: 0, undeclared: 0 }
  if (isDeclared) e.declared++; else e.undeclared++
  byRoot.set(r1, e)
}
console.log(`\nDOTTED residual rows tested: ${dotted.length}`)
console.log(`${"root".padEnd(20)} ${"declared".padStart(9)} ${"NOTdeclared".padStart(12)}  verdict`)
let totDec = 0, totUnd = 0
for (const [rt, e] of [...byRoot.entries()].sort((a, b) => (b[1].declared + b[1].undeclared) - (a[1].declared + a[1].undeclared))) {
  totDec += e.declared; totUnd += e.undeclared
  const verdict = e.declared === 0 ? "CLAIMABLE" : e.undeclared === 0 ? "PROJECT CODE — never claim" : "MIXED — claim only the undeclared"
  console.log(`${rt.padEnd(20)} ${String(e.declared).padStart(9)} ${String(e.undeclared).padStart(12)}  ${verdict}`)
}
console.log(`\nTOTAL  declared-by-corpus: ${totDec}   NOT-declared: ${totUnd}`)
