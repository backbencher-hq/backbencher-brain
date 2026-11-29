// THE CLAIMABLE SET FOR TYPE-POSITION KINDS: names in extends/implements/instantiates that are
// declared NOWHERE in the whole corpus. Those are provably not project code under any project scope,
// which is the ONLY class a citation may certify. Printed so the vocabulary is read, not assumed.
import { execSync } from "node:child_process"
import { readFileSync } from "node:fs"
const CORPUS = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const REPOS = ["grails-core", "geb", "graphql-java"]
const dump = process.argv[2]
const declared = new Set<string>()
for (const r of REPOS) {
  const list = execSync(`git -C ${JSON.stringify(`${CORPUS}/${r}`)} ls-files '*.groovy' '*.gradle' '*.gvy'`, { encoding: "utf8", maxBuffer: 1 << 28 }).split("\n").filter(Boolean)
  for (const rel of list) {
    let src = ""; try { src = readFileSync(`${CORPUS}/${r}/${rel}`, "utf8") } catch { continue }
    for (const m of src.matchAll(/(?:^|\n)\s*(?:(?:public|private|protected|static|final|abstract|synchronized|def|void|[A-Z][A-Za-z0-9_<>\[\].]*)\s+)+([a-zA-Z_][A-Za-z0-9_]*)\s*\(/g)) declared.add(m[1])
    for (const m of src.matchAll(/(?:^|\n)\s*(?:class|interface|trait|enum|record|@interface)\s+([A-Za-z_][A-Za-z0-9_]*)/g)) declared.add(m[1])
    for (const m of src.matchAll(/(?:^|\n)\s*(?:def|[A-Za-z][A-Za-z0-9_<>\[\].]*)\s+([a-zA-Z_][A-Za-z0-9_]*)\s*=/g)) declared.add(m[1])
  }
}
const rows = readFileSync(dump, "utf8").split("\n").filter((L) => L.startsWith("DUMP\t")).map((L) => L.split("\t")).filter((p) => p.length >= 6 && p[1] !== "BOUND")
const out: Record<string, Array<[string, number]>> = {}
for (const lab of ["extends", "implements", "instantiates"]) {
  const sub = rows.filter((p) => p[1] === lab && p[2] === "unresolved" && !/[.:]/.test(p[3]))
  const c = new Map<string, number>()
  for (const p of sub) if (!declared.has(p[3])) c.set(p[3], (c.get(p[3]) ?? 0) + 1)
  out[lab] = [...c.entries()].sort((a, b) => b[1] - a[1])
  console.log(`${lab}: ${sub.length} unresolved bare, ${out[lab].reduce((a, [, n]) => a + n, 0)} claimable over ${out[lab].length} distinct names`)
}
for (const [lab, list] of Object.entries(out)) {
  console.log(`\n${lab} claimable names (all ${list.length}):`)
  console.log("  " + list.map(([n, c]) => `${n}(${c})`).join(" "))
}
