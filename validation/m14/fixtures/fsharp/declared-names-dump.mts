// THE DECLARATION INDEX — every name the corpus publishes, by walking it with the SAME analyzer.
//
// What this is for: the residual's largest class is bare targets (`List`, `printfn`, `Some`) that a
// per-file pass cannot place. To say whether such a name is a real dependency the project carries
// or a platform surface, the question has to be asked against everything the corpus declares. This
// builds that set.
//
// IT IS A FLOOR, NOT A COMPLETE INVENTORY. The analyzer publishes a SUBSET of what F# declares (a
// member of a type it did not enter, a `let` in a module it skipped), so a name absent from this
// index is not proof that the corpus does not declare it — it is proof that THIS LANE'S OWN
// ANALYZER does not publish it, which is the honest scope and is stated in the consumer.
import { execFileSync } from "node:child_process"
import { readFileSync, statSync, writeFileSync } from "node:fs"
import * as path from "node:path"

// `import.meta.dir` IS UNDEFINED UNDER TSX (it is a Bun field). Deriving from `import.meta.url`
// works in both runtimes, which matters because this file runs under tsx here and the m14 census
// instruments run under Bun elsewhere — the same trap the completion gate hit at line 61.
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../../..")
const OUT = process.argv[2] ?? path.join(ROOT, "validation/m14/measurements/fsharp-declared-names.json")
const CR = process.env.BB_CORPUS_ROOT ?? "<corpus-root>/bb_tests/repositories"
const EXTS = [".fs", ".fsi", ".fsx"]
const CAP = 1024 * 1024

const { getParser } = await import(`${ROOT}/src/ast/engine.ts`)
const { RealFsharpAnalyzer } = await import(`${ROOT}/src/ast/real-fsharp-analyzer.ts`)
const parser = await getParser("fsharp")
const analyzer: any = new RealFsharpAnalyzer()

const files: string[] = []
for (const name of execFileSync("ls", [CR], { encoding: "utf8" }).split("\n").filter(Boolean).sort()) {
  const dir = path.join(CR, name)
  try { if (!statSync(dir).isDirectory()) continue } catch { continue }
  try { execFileSync("git", ["-C", dir, "rev-parse", "--git-dir"], { stdio: "ignore" }) } catch { continue }
  let tracked: string[] = []
  try {
    tracked = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }).split("\0").filter(Boolean)
  } catch { continue }
  for (const rel of tracked) {
    if (!EXTS.some((e) => rel.toLowerCase().endsWith(e))) continue
    const abs = path.join(dir, rel)
    try { if (statSync(abs).size > CAP) continue } catch { continue }
    files.push(abs)
  }
}
files.sort()

const names = new Set<string>()
let parsed = 0, failed = 0
for (const abs of files) {
  let src: string
  try { src = readFileSync(abs, "utf8") } catch { failed++; continue }
  let tree: any
  try { tree = parser.parse(src) } catch { failed++; continue }
  parsed++
  let syms: any[] = []
  try { syms = (await analyzer.analyze(tree.rootNode, src, abs, {}))?.symbols ?? [] } catch { /* skip */ }
  for (const s of syms) {
    if (s?.name) names.add(String(s.name))
    if (s?.qualifiedName) {
      const q = String(s.qualifiedName)
      names.add(q)
      const leaf = q.split(".").pop()
      if (leaf) names.add(leaf)
    }
  }
  tree.delete?.()
}
writeFileSync(OUT, JSON.stringify({
  instrument: "validation/m14/fixtures/fsharp/declared-names-dump.mts",
  population: { corpusRoot: CR, files: files.length, parsed, failed },
  note: "A FLOOR: the names THIS analyzer publishes, not every name F# declares. A name absent here is not proof the corpus lacks it.",
  count: names.size,
  names: [...names].sort(),
}, null, 0))
console.log(`declared names: ${names.size.toLocaleString()} from ${parsed.toLocaleString()} files (${failed} failed) -> ${OUT}`)
