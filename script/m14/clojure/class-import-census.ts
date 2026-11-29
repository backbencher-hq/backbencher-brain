/**
 * class-import-census — the population and the destination of "name the CLASS a libspec imports".
 *
 * THE QUESTION THIS ANSWERS, AND WHY IT IS A CENSUS RATHER THAN AN EMISSION.
 *
 * `(:import (java.util Date))` and `(:import [java.io File])` name ONE class each. The analyzer
 * records the class in its per-file table (`classAliases`, CLJ-D70) so a later `Date.` ctor, `File`
 * heritage or `Date/now` static resolves to `java.util.Date` — but no RELATIONSHIP names the class:
 * `imports` / `references` name the PACKAGE (`java.util`), which is what the source's package
 * argument literally is.
 *
 * Naming the class would be the cross-language handoff (a Java/Kotlin/Scala declaration of
 * `java.util.Date` is a symbol another lane publishes), so the question is not "can it be written"
 * but "does it resolve". This instrument measures that over the whole admitted population:
 *
 *   · every class a libspec imports, with its class identity (`pkg.Cls`),
 *   · whether the ROOT is in the analyzer's closed language list (those rows carry the
 *     `languageNamespace` claim and cost the gate nothing),
 *   · whether some file of the SAME project declares `pkg.Cls` (the cross-language case — an edge
 *     that would resolve today),
 *   · and therefore how many rows an emission would add to `unresolved`.
 *
 * It reads the analyzer's own `imports` output, so the census cannot drift from the emission it
 * prices. Run: `BB_CORPUS_ROOT=… bun run script/m14/clojure/class-import-census.ts`
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { createHash } from "node:crypto"

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, "..", "..", "..")
const CORPUS_ROOT = process.env.BB_CORPUS_ROOT ?? join(ROOT, "bb_tests", "repositories")
const EXT = [".clj", ".cljc", ".cljs", ".edn"]
const SIZE_CAP = 1024 * 1024
const LANGUAGE_ROOTS = ["clojure", "cljs", "js", "goog", "java", "javax"]

import { getParser } from "../../../src/ast/engine"
import { RealClojureAnalyzer } from "../../../src/ast/real-clojure-analyzer"

const parser = await getParser("clojure" as any)

type Row = { file: string; rel: string; pkg: string; cls: string; root: string }
const rows: Row[] = []
const repoFiles: Record<string, string[]> = {}

const walk = (dir: string, out: string[]) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === ".git" || e.name === "node_modules") continue
    const p = join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (EXT.some((x) => e.name.toLowerCase().endsWith(x))) {
      try { if (statSync(p).size <= SIZE_CAP) out.push(p) } catch { /* unreadable */ }
    }
  }
}

const analyzer = new RealClojureAnalyzer()
for (const repo of readdirSync(CORPUS_ROOT).sort()) {
  const dir = join(CORPUS_ROOT, repo)
  let isDir = false
  try { isDir = statSync(dir).isDirectory() } catch { isDir = false }
  if (!isDir) continue
  const files: string[] = []
  walk(dir, files)
  if (files.length === 0) continue
  repoFiles[repo] = files
  for (const f of files) {
    let content = ""
    try { content = readFileSync(f, "utf8") } catch { continue }
    const tree = parser.parse(content)
    if (!tree) continue
    let res: any
    try { res = analyzer.analyze(tree.rootNode as any, content, f) } catch { tree.delete?.(); continue }
    tree.delete?.()
    for (const imp of res.imports ?? []) {
      const pkg = String(imp.module ?? "")
      if (!pkg || pkg.includes("/") || pkg.startsWith(".") || pkg.startsWith("@")) continue
      for (const item of imp.items ?? []) {
        const cls = String(item)
        if (!/^[A-Z]/.test(cls)) continue
        rows.push({ file: f, rel: relative(CORPUS_ROOT, f), pkg, cls, root: pkg.split(".")[0] ?? "" })
      }
    }
  }
}

// the project key space: a class identity `pkg.Cls` is "declared" when some admitted file of the
// SAME repository publishes a symbol of that name (the cross-language case cannot occur in a
// clojure-only population, which is exactly what this counts).
const declared: Record<string, Set<string>> = {}
for (const [repo, files] of Object.entries(repoFiles)) {
  const set = new Set<string>()
  for (const f of files) {
    let content = ""
    try { content = readFileSync(f, "utf8") } catch { continue }
    const tree = parser.parse(content)
    if (!tree) continue
    try {
      const res: any = analyzer.analyze(tree.rootNode as any, content, f)
      for (const s of res.symbols ?? []) {
        if (typeof s.qualifiedName === "string" && s.qualifiedName) set.add(s.qualifiedName.replace(/\//g, "."))
        if (typeof s.name === "string" && s.name) set.add(s.name)
      }
    } catch { /* declared-nothing file */ }
    tree.delete?.()
  }
  declared[repo] = set
}

const by = (k: (r: Row) => string): Record<string, number> => {
  const m: Record<string, number> = {}
  for (const r of rows) m[k(r)] = (m[k(r)] ?? 0) + 1
  return Object.fromEntries(Object.entries(m).sort((a, b) => b[1] - a[1]))
}
const verdictOf = (r: Row) => {
  const id = `${r.pkg}.${r.cls}`
  const repo = r.rel.split("/")[0] ?? ""
  if (declared[repo]?.has(id)) return "declared-in-project (a CROSS-LANGUAGE edge today)"
  if (LANGUAGE_ROOTS.includes(r.root)) return "language-root (the languageNamespace claim reaches it — costs the gate nothing)"
  return "unreachable (added to unresolved)"
}

const free = rows.filter((r) => LANGUAGE_ROOTS.includes(r.root))
const cross = rows.filter((r) => !LANGUAGE_ROOTS.includes(r.root) && declared[r.rel.split("/")[0] ?? ""]?.has(`${r.pkg}.${r.cls}`))
const costly = rows.filter((r) => !LANGUAGE_ROOTS.includes(r.root) && !declared[r.rel.split("/")[0] ?? ""]?.has(`${r.pkg}.${r.cls}`))

const digest = createHash("sha256").update(readFileSync(join(ROOT, "src/ast/real-clojure-analyzer.ts"))).digest("hex")
const out = {
  generatedFrom: { analyzerSha256: digest, corpusRoot: CORPUS_ROOT, extensions: EXT, fileCap: SIZE_CAP },
  population: { files: Object.values(repoFiles).reduce((a, b) => a + b.length, 0), repos: Object.keys(repoFiles).length },
  classRows: rows.length,
  byRoot: by((r) => r.root),
  byVerdict: {
    "language-root": free.length,
    "declared-in-project": cross.length,
    "unreachable": costly.length,
  },
  distinctClasses: new Set(rows.map((r) => `${r.pkg}.${r.cls}`)).size,
  samples: {
    languageRoot: free.slice(0, 12).map((r) => `${r.rel} -> ${r.pkg}.${r.cls}`),
    declaredInProject: cross.slice(0, 12).map((r) => `${r.rel} -> ${r.pkg}.${r.cls}`),
    unreachable: costly.slice(0, 12).map((r) => `${r.rel} -> ${r.pkg}.${r.cls}`),
  },
  theQuestionAnswered: {
    rowsIfEmitted: rows.length,
    freeToTheGate: free.length,
    resolvingToday: cross.length,
    addedUnresolved: costly.length,
  },
}
const outPath = join(ROOT, "validation/m14/measurements/clojure-class-import-census.json")
writeFileSync(outPath, JSON.stringify(out, null, 2) + "\n")
console.log(`class-grain import rows: ${rows.length} (${out.distinctClasses} distinct classes) over ${out.population.files} files / ${out.population.repos} repos`)
console.log(`  language-root (claimed, free): ${free.length} · declared in project (a real cross-language edge): ${cross.length} · would be UNRESOLVED: ${costly.length}`)
console.log(`  by root: ${JSON.stringify(out.byRoot)}`)
console.log(`JSON: ${relative(ROOT, outPath)}`)
