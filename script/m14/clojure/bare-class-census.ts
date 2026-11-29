// CLOJURE LANE — the bare capitalised TARGETS the corpus writes, with the file's own imports
// beside each. The evidence for the class-identity rule (CLJ-D70): a bare class name is (a) imported
// by the file, (b) a java.lang class, or (c) a name this file declares. Read-only.
import { readFileSync, statSync, existsSync } from "node:fs"
import { execSync } from "node:child_process"
import * as path from "node:path"
import { getParser } from "../../../src/ast/engine"
import { RealClojureAnalyzer } from "../../../src/ast/real-clojure-analyzer"

const CORPUS = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const REPOS = (process.env.BB_REPOS ?? "clj-kondo,clojure").split(",")
const EXTS = [".clj", ".cljc", ".cljs"]

function files(repo: string): string[] {
  const dir = path.join(CORPUS, repo)
  if (!existsSync(dir)) return []
  return execSync(`git -C ${JSON.stringify(dir)} ls-files`, { encoding: "utf8", maxBuffer: 1 << 28 })
    .split("\n").filter((f) => f && EXTS.some((e) => f.endsWith(e))).map((f) => path.join(dir, f))
}

const parser = await getParser("clojure" as any)
const a = new RealClojureAnalyzer()
const bare = new Map<string, number>()
const imported = new Map<string, number>()
const notImportedNotDeclared = new Map<string, number>()
for (const repo of REPOS) {
  for (const f of files(repo)) {
    try { if (statSync(f).size > 1024 * 1024) continue } catch { continue }
    const content = readFileSync(f, "utf8")
    const tree = parser.parse(content)
    if (!tree) continue
    const importNames = new Set<string>()
    const stack: any[] = [tree.rootNode]
    while (stack.length) {
      const n = stack.pop()!
      if (n.type === "list_lit") {
        const h = n.namedChild(0)
        const hn = h?.type === "kwd_lit" ? (h.text ?? "") : (h?.childForFieldName?.("name")?.text ?? h?.text ?? "")
        if (hn === ":import" || hn === "import") {
          for (let i = 1; i < n.namedChildCount; i++) {
            const spec = n.namedChild(i)
            if (!spec) continue
            if (spec.type === "sym_lit") { const t = spec.text.split(".").pop(); if (t) importNames.add(t) }
            if (spec.type === "vec_lit" || spec.type === "list_lit") for (let k = 1; k < spec.namedChildCount; k++) { const c = spec.namedChild(k); if (c?.type === "sym_lit") importNames.add(c.text) }
          }
        }
      }
      for (let i = 0; i < n.namedChildCount; i++) stack.push(n.namedChild(i))
    }
    for (const n of importNames) imported.set(n, (imported.get(n) ?? 0) + 1)
    const r: any = a.analyze(tree.rootNode as any, content, f)
    const declared = new Set(r.symbols.filter((s: any) => s.kind === "class" || s.kind === "interface").map((s: any) => String(s.name)))
    for (const e of r.relationships) {
      const t = String(e.target ?? "")
      if (!/^[A-Z][A-Za-z0-9_$]*$/.test(t)) continue
      if (e.type !== "instantiates" && e.type !== "implements" && e.type !== "extends" && e.type !== "uses") continue
      bare.set(t, (bare.get(t) ?? 0) + 1)
      if (!importNames.has(t) && !declared.has(t)) notImportedNotDeclared.set(t, (notImportedNotDeclared.get(t) ?? 0) + 1)
    }
    tree.delete?.()
  }
}
console.log(`distinct bare class targets: ${bare.size}, rows: ${[...bare.values()].reduce((x, y) => x + y, 0)}`)
console.log("\nNEITHER imported by its file NOR declared in it (the java.lang / external class set):")
for (const [n, c] of [...notImportedNotDeclared].sort((x, y) => y[1] - x[1]).slice(0, 60)) console.log(`${String(c).padStart(5)} ${n}`)
