// THE DISCRIMINATOR FOR THE BARE RESIDUAL: is the target declared ANYWHERE in the corpus?
//
//   DECLARED-SOMEWHERE  a real declaration exists, just not one the project-scoped name model can
//                       bind (inherited method, different owner, cross-file) → an ANALYZER/index
//                       problem, NOT an external-libraries problem. A claim here would HIDE a row
//                       that could be resolved.
//   ABSENT-EVERYWHERE  no file declares it → the framework/builtin class a citation CAN reach.
//
// This is the same method that decided the `decorates` vocabulary, applied to the bare blocks.
import { execSync } from "node:child_process"
import { readFileSync } from "node:fs"
const CORPUS = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const REPOS = ["grails-core", "geb", "graphql-java"]
const dump = process.argv[2]

const declared = new Set<string>()
let files = 0
for (const r of REPOS) {
  const list = execSync(`git -C ${JSON.stringify(`${CORPUS}/${r}`)} ls-files '*.groovy' '*.gradle' '*.gvy'`, { encoding: "utf8", maxBuffer: 1 << 28 }).split("\n").filter(Boolean)
  for (const rel of list) {
    let src = ""
    try { src = readFileSync(`${CORPUS}/${r}/${rel}`, "utf8") } catch { continue }
    files++
    // Method/field/class names this file declares, by the declarations the language actually writes.
    for (const m of src.matchAll(/(?:^|\n)\s*(?:(?:public|private|protected|static|final|abstract|synchronized|def|void|[A-Z][A-Za-z0-9_<>\[\].]*)\s+)+([a-zA-Z_][A-Za-z0-9_]*)\s*\(/g)) declared.add(m[1])
    for (const m of src.matchAll(/(?:^|\n)\s*(?:class|interface|trait|enum|record)\s+([A-Za-z_][A-Za-z0-9_]*)/g)) declared.add(m[1])
    for (const m of src.matchAll(/(?:^|\n)\s*(?:def|[A-Za-z][A-Za-z0-9_<>\[\].]*)\s+([a-zA-Z_][A-Za-z0-9_]*)\s*=/g)) declared.add(m[1])
  }
}
console.log(`corpus scanned: ${files} files · ${declared.size} distinct declared names`)

const rows = readFileSync(dump, "utf8").split("\n").filter((L) => L.startsWith("DUMP\t")).map((L) => L.split("\t")).filter((p) => p.length >= 6 && p[1] !== "BOUND")
for (const lab of ["calls", "uses", "instantiates", "extends", "implements"]) {
  const sub = rows.filter((p) => p[1] === lab && p[2] === "unresolved" && !/[.:]/.test(p[3]))
  if (sub.length === 0) continue
  let d = 0, a = 0
  const absentNames = new Map<string, number>()
  for (const p of sub) {
    if (declared.has(p[3])) d++
    else { a++; absentNames.set(p[3], (absentNames.get(p[3]) ?? 0) + 1) }
  }
  console.log(`\n${lab} — ${sub.length} unresolved BARE rows`)
  console.log(`  DECLARED-SOMEWHERE in corpus : ${d} (${(d / sub.length * 100).toFixed(1)}%)  ← a claim here would HIDE resolvable rows`)
  console.log(`  ABSENT-EVERYWHERE            : ${a} (${(a / sub.length * 100).toFixed(1)}%)  ← the claimable class`)
  const und = [...absentNames.entries()].sort((x, y) => y[1] - x[1])
  console.log(`  distinct absent names: ${und.length}; top 15: ${und.slice(0, 15).map(([n, c]) => `${n}(${c})`).join(" ")}`)
}
