// validation/second-lanes/objective-c/header-shortfall-probe.ts — the `#import`-on-the-C-grammar
// shortfall, re-measured through the PRODUCTION entry (`ASTEngine.parseFile`), and the question of
// whose lane the fix belongs to.
//
// The recorded claim (docs/analyzers/objective-c.md, "KNOWN LIMITATION"): a `.h` with no
// `@interface`/`@protocol`/`@implementation` and no C++ marker routes to the `c` grammar, where
// `#include` emits and `#import` does not. This probe answers three things and none of them from
// source reading alone:
//
//   1. THE MATRIX. One file per directive form through the same entry point, so "it is the
//      directive, not the file" is a controlled measurement rather than an inference.
//   2. THE SHORTFALL. Every `c`-routed corpus header with a directive, declared sites against
//      emitted rows.
//   3. THE OWNERSHIP. The same bytes forced through the objective-c grammar, to show the analyzer
//      CAN publish these edges — which is what makes this a routing/lane question, not an
//      analyzer defect.
//
// Usage: npx tsx validation/second-lanes/objective-c/header-shortfall-probe.ts <corpusRoot> [...]
import { readFileSync } from "node:fs"
import * as path from "node:path"
import { fileURLToPath } from "node:url"
import { execSync } from "node:child_process"
import { Parser, Language } from "web-tree-sitter"
import { ASTEngine } from "../../../src/ast/engine"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(HERE, "../../..")
const FIXTURES = path.join(HERE, "fixtures")

async function matrix() {
  console.log("## 1. directive matrix through ASTEngine.parseFile (fixtures, c grammar by content)")
  for (const f of ["inc_angle_quote.h", "imp_angle_quote.h", "imp_angle_only.h", "imp_quote_only.h"]) {
    const abs = path.join(FIXTURES, f)
    const p = await ASTEngine.parseFile(abs, readFileSync(abs, "utf8"))
    const t: Record<string, number> = {}
    for (const r of (p.relationships ?? []) as Array<{ type?: string }>) t[String(r.type)] = (t[String(r.type)] ?? 0) + 1
    console.log(`  ${f.padEnd(22)} lang=${String(p.language).padEnd(12)} imports[]=${(p.imports ?? []).length} rels=${JSON.stringify(t)}`)
  }
}

async function treeShape() {
  console.log("\n## 2. why: the C grammar does not model `#import` as an include")
  await Parser.init()
  const lang = await Language.load(path.join(REPO_ROOT, "wasm/tree-sitter-c.wasm"))
  const parser = new Parser().setLanguage(lang)
  for (const f of ["inc_angle_quote.h", "imp_angle_only.h"]) {
    const abs = path.join(FIXTURES, f)
    const tree = parser.parse(readFileSync(abs, "utf8"))
    const kids: string[] = []
    for (let i = 0; i < tree.rootNode.namedChildCount; i++) {
      const c = tree.rootNode.namedChild(i)
      if (!c) continue
      const sub: string[] = []
      for (let j = 0; j < c.namedChildCount; j++) { const g = c.namedChild(j); if (g) sub.push(g.type) }
      kids.push(`${c.type}(${sub.join(",")})`)
    }
    console.log(`  ${f.padEnd(22)} ${kids.join(" ")}`)
  }
}

async function shortfall(roots: string[]) {
  console.log(`\n## 3. c-routed shortfall over ${roots.length} corpora`)
  let lostFiles = 0, lost = 0, otherEmitted = 0, declared = 0
  const perType: Record<string, number> = {}
  for (const root of roots) {
    for (const rel of execSync(`git -C ${JSON.stringify(root)} ls-files '*.h'`, { encoding: "utf8" }).split("\n").filter(Boolean)) {
      const abs = path.join(root, rel)
      let c: string
      try { c = readFileSync(abs, "utf8") } catch { continue }
      const d = (c.match(/^[ \t]*#[ \t]*(?:import|include)\b/gm) ?? []).length
      if (d === 0) continue
      const p = await ASTEngine.parseFile(abs, c)
      if (p.language !== "c") continue
      declared += d
      let emitted = 0
      for (const r of (p.relationships ?? []) as Array<{ type?: string }>) {
        const t = String(r.type)
        perType[t] = (perType[t] ?? 0) + 1
        if (t === "imports") emitted++
      }
      if (emitted === 0) { lostFiles++; lost += d }
      else otherEmitted += emitted
    }
  }
  console.log(`  declared import/include sites ${declared} · files emitting ZERO include-family edge ${lostFiles} · sites lost ${lost}`)
  console.log(`  relationships the c path still emits from these files: ${JSON.stringify(perType)}`)
}

async function ownership() {
  console.log("\n## 4. ownership: the same bytes forced through the objective-c grammar")
  for (const f of ["AFNetworking/AFNetworking.h", "UIKit+AFNetworking/UIKit+AFNetworking.h"]) {
    const abs = path.join("<corpus-root>/bb_tests/repositories/afnetworking", f)
    let content: string
    try { content = readFileSync(abs, "utf8") } catch { console.log(`  (absent) ${f}`); continue }
    const p = await ASTEngine.parseFile(abs.replace(/\.h$/, ".m"), content)
    const t: Record<string, number> = {}
    for (const r of (p.relationships ?? []) as Array<{ type?: string }>) t[String(r.type)] = (t[String(r.type)] ?? 0) + 1
    console.log(`  ${f.split("/").pop()!.padEnd(26)} forced lang=${p.language} imports[]=${(p.imports ?? []).length} rels=${JSON.stringify(t)}`)
  }
}

await matrix()
await treeShape()
await shortfall(process.argv.slice(2))
await ownership()
