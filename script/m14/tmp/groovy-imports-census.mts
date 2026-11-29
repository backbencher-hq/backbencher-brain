// THE `imports` CAUSE TABLE — the second-largest block, never measured before this round.
//
// The gate's own dump, so the gate is the classifier and this only counts. The question the table has
// to answer is the one the campaign's rule demands: HOW MANY OF THESE TARGETS DOES THE CORPUS DECLARE?
// For dotted module paths a namespace claim may be the WRONG instrument, and that measurement is the
// deliverable — the same rule that refused a 1,903-row "win" on `calls`.
import { execSync } from "node:child_process"
import { readFileSync } from "node:fs"
const CORPUS = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const REPOS = ["grails-core", "geb", "graphql-java"]
const dump = process.argv[2]

// 1. Every package root the corpus declares, plus every class-like name it declares.
const pkgRoots = new Set<string>()
const declNames = new Set<string>()
let files = 0
for (const r of REPOS) {
  const list = execSync(`git -C ${JSON.stringify(`${CORPUS}/${r}`)} ls-files '*.groovy' '*.gradle' '*.gvy'`, { encoding: "utf8", maxBuffer: 1 << 28 }).split("\n").filter(Boolean)
  for (const rel of list) {
    let src = ""; try { src = readFileSync(`${CORPUS}/${r}/${rel}`, "utf8") } catch { continue }
    files++
    const m = /^\s*package\s+([A-Za-z_][A-Za-z0-9_.]*)/m.exec(src)
    if (m) { const s = m[1].split("."); pkgRoots.add(s[0]); if (s.length > 1) pkgRoots.add(s.slice(0, 2).join(".")); if (s.length > 2) pkgRoots.add(s.slice(0, 3).join(".")) }
    for (const d of src.matchAll(/(?:^|\n)\s*(?:class|interface|trait|enum|record|@interface)\s+([A-Za-z_][A-Za-z0-9_]*)/g)) declNames.add(d[1])
  }
}
console.log(`corpus scanned: ${files} files · ${pkgRoots.size} package-root prefixes · ${declNames.size} class-like names\n`)

// 2. Classify the unresolved `imports` rows.
const rows = readFileSync(dump, "utf8").split("\n").filter((L) => L.startsWith("DUMP\t")).map((L) => L.split("\t")).filter((p) => p.length >= 6 && p[1] !== "BOUND")
const un = rows.filter((p) => p[1] === "imports" && p[2] === "unresolved")
console.log(`unresolved imports rows: ${un.length}   distinct targets: ${new Set(un.map((p) => p[3])).size}\n`)

// A target's ROOT is its first segment; a STATIC MEMBER import's root is still the package.
const rootOf = (t: string) => t.split(".")[0]
const byRoot = new Map<string, { rows: number; declared: boolean }>()
let dotted = 0, noDot = 0, staticMemberShaped = 0
for (const p of un) {
  const t = p[3]
  if (!t.includes(".")) { noDot++; continue }
  dotted++
  const segs = t.split(".")
  // A STATIC MEMBER IMPORT ends in a lowerCamel/identifier that is NOT a path segment and whose
  // parent IS a class-like name in the corpus (Groovy writes `import static a.B.c` as a dotted path).
  const last = segs[segs.length - 1]
  if (/([a-z][A-Za-z0-9_]*)/.test(last) && declNames.has(segs[segs.length - 2] ?? "")) staticMemberShaped++
  const r1 = segs[0], r2 = segs.slice(0, 2).join("."), r3 = segs.slice(0, 3).join(".")
  const declared = pkgRoots.has(r1) || pkgRoots.has(r2) || pkgRoots.has(r3)
  const e = byRoot.get(r1) ?? { rows: 0, declared: false }
  e.rows++
  e.declared = e.declared || declared
  byRoot.set(r1, e)
}
console.log(`  dotted: ${dotted}   no-dot: ${noDot}   static-member-shaped (parent is a declared class): ${staticMemberShaped}\n`)
console.log(`${"root".padEnd(22)} ${"rows".padStart(6)}  corpus declares it?`)
let dec = 0, und = 0
for (const [r, e] of [...byRoot.entries()].sort((a, b) => b[1].rows - a[1].rows)) {
  console.log(`${r.padEnd(22)} ${String(e.rows).padStart(6)}  ${e.declared ? "YES — project code" : "NO  — external"}`)
  if (e.declared) dec += e.rows; else und += e.rows
}
console.log(`\nTOTAL dotted: corpus DECLARES ${dec}   does NOT declare ${und}`)
