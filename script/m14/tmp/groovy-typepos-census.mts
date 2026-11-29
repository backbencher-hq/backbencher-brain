// CENSUS for instantiates / extends / implements / uses — the classes with no table yet.
// Same rule as every other census this round: count how many targets the corpus DECLARES FIRST.
import { execSync } from "node:child_process"
import { readFileSync } from "node:fs"
const CORPUS = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const dump = process.argv[2]
const declared = new Set<string>()
let files = 0
for (const r of ["grails-core", "geb", "graphql-java"]) {
  const list = execSync(`git -C ${JSON.stringify(`${CORPUS}/${r}`)} ls-files '*.groovy' '*.gradle' '*.gvy'`, { encoding: "utf8", maxBuffer: 1 << 28 }).split("\n").filter(Boolean)
  for (const rel of list) {
    let src = ""; try { src = readFileSync(`${CORPUS}/${r}/${rel}`, "utf8") } catch { continue }
    files++
    for (const d of src.matchAll(/(?:^|\n)\s*(?:class|interface|trait|enum|record|@interface)\s+([A-Za-z_][A-Za-z0-9_]*)/g)) declared.add(d[1])
  }
}
const rows = readFileSync(dump, "utf8").split("\n").filter((L) => L.startsWith("DUMP\t")).map((L) => L.split("\t")).filter((p) => p.length >= 6 && p[1] !== "BOUND")
console.log(`corpus: ${files} files · ${declared.size} class-like declarations\n`)
console.log(`${"label".padEnd(13)} ${"unres".padStart(6)} ${"DECLARED".padStart(9)} ${"absent".padStart(7)} ${"dotted".padStart(7)}  top absent targets`)
for (const lab of ["instantiates", "extends", "implements", "uses"]) {
  const un = rows.filter((p) => p[1] === lab && p[2] === "unresolved")
  if (!un.length) continue
  let dec = 0, abs = 0, dot = 0
  const absentNames = new Map<string, number>()
  for (const p of un) {
    const t = p[3]
    if (/[.:]/.test(t)) { dot++; continue }
    if (declared.has(t)) dec++
    else { abs++; absentNames.set(t, (absentNames.get(t) ?? 0) + 1) }
  }
  const top = [...absentNames.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([n, c]) => `${n}(${c})`).join(" ")
  console.log(`${lab.padEnd(13)} ${String(un.length).padStart(6)} ${String(dec).padStart(9)} ${String(abs).padStart(7)} ${String(dot).padStart(7)}  ${top}`)
}
