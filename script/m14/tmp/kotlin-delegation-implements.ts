/** PER-SITE: does the DELEGATING CLASS get an implements/extends edge to the delegated type? */
import { parseFile } from "../../../src/ast/pool-worker"
import { getParser } from "../../../src/ast/engine"
import { execFileSync } from "node:child_process"
import { writeFileSync } from "node:fs"
import * as path from "node:path"
const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const repo = process.argv[2] ?? "Exposed"
const outPath = process.argv[3] ?? `validation/m14/measurements/kotlin-delegation-implements-${repo}-2026-11-29.json`
const dir = path.join(CR, repo)
async function main(): Promise<void> {
  const files = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 1 << 28 })
    .split("\0").filter((f) => f.endsWith(".kt") || f.endsWith(".kts"))
  const p: any = await getParser("kotlin")
  // 1. every `by` site: which class, which delegated type
  const sites: { file: string; cls: string; type: string; line: number }[] = []
  for (const f of files) {
    let src: string
    try { src = execFileSync("git", ["-C", dir, "show", `HEAD:${f}`], { encoding: "utf8", maxBuffer: 1 << 26 }) } catch { continue }
    let tree: any
    try { tree = p.parse(src) } catch { continue }
    if (!tree) continue
    const walk = (n: any, cls: string | null) => {
      let cur = cls
      if (n.type === "class_declaration" || n.type === "object_declaration") {
        const id = (() => { for (let i = 0; i < n.namedChildCount; i++) { const c = n.namedChild(i); if (c && c.type === "type_identifier") return String(c.text) } return null })()
        if (id) cur = id
      }
      if (n.type === "explicit_delegation" && cur) {
        for (let i = 0; i < n.namedChildCount; i++) {
          const c = n.namedChild(i)
          if (c && c.type === "user_type") sites.push({ file: f, cls: cur, type: String(c.text), line: n.startPosition.row + 1 })
        }
      }
      for (let i = 0; i < n.namedChildCount; i++) walk(n.namedChild(i), cur)
    }
    walk(tree.rootNode, null)
    tree.delete?.()
  }
  // 2. for each site's file, is there an implements/extends edge cls -> type?
  const byFile = new Map<string, { implements: Set<string>; extends: Set<string>; refs: Set<string> }>()
  for (const f of new Set(sites.map((s) => s.file))) {
    let r: any
    try { r = await (parseFile as any)(path.join(dir, f), dir) } catch { continue }
    if (!r || r.fallback) continue
    const e = { implements: new Set<string>(), extends: new Set<string>(), refs: new Set<string>() }
    for (const x of r.relationships ?? []) {
      const t = String(x.type ?? ""); const k = `${x.source}\u0000${x.target}`
      if (t === "implements") e.implements.add(k)
      else if (t === "extends") e.extends.add(k)
      else if (t === "references") e.refs.add(k)
    }
    byFile.set(f, e)
  }
  let withImplements = 0, withExtends = 0, withRefsOnly = 0, withNothing = 0
  const rows = sites.map((s) => {
    const e = byFile.get(s.file)
    const k = `${s.cls}\u0000${s.type}`
    const imp = e?.implements.has(k) ?? false
    const ext = e?.extends.has(k) ?? false
    const ref = e?.refs.has(k) ?? false
    if (imp) withImplements++
    else if (ext) withExtends++
    else if (ref) withRefsOnly++
    else withNothing++
    return { ...s, implements: imp, extends: ext, references: ref }
  })
  const out = {
    at: new Date().toISOString(), repo, files: files.length,
    delegationSites: sites.length,
    withImplements, withExtends, withReferencesOnly: withRefsOnly, withNothing,
    rows,
  }
  writeFileSync(outPath, JSON.stringify(out, null, 2))
  console.log(`delegation sites: ${sites.length}`)
  console.log(`  implements emitted: ${withImplements}   extends: ${withExtends}   references-ONLY: ${withRefsOnly}   nothing: ${withNothing}`)
  for (const r of rows) console.log(`  ${r.implements ? "IMPL" : r.extends ? "EXT " : r.references ? "REF " : "NONE"} ${r.cls} : ${r.type}  (${path.basename(r.file)}:${r.line})`)
}
main()
