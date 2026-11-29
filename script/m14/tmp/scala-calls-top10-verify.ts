/**
 * THE TOP-TEN VERIFICATION for scala `calls` — kotlin's most valuable step, and the reason the
 * aggregate is never the finding.
 *
 * Kotlin's `assertEquals`/`selectAll` LOOKED like generic name collisions until it checked and found
 * they are Exposed's own test helpers and query DSL — so the ambiguity was the DOMAIN SHAPE (a fluent
 * DSL where every call is an extension on a common receiver), not a name-collision artefact.
 *
 * This does the same for scala's top ten: for each, it prints every DECLARATION of the name (file,
 * line, owner, kind) so a reader can see whether the rivals are (a) the project's own API surface
 * repeated across the class hierarchy, (b) unrelated same-spelling names, or (c) something else.
 */
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join, resolve } from "node:path"

const ROOT = resolve(import.meta.dirname ?? ".", "../../..")
const REPO = "/home/ishaq2321/bb_tests/repositories/cats-effect"
const { ASTEngine } = await import(resolve(ROOT, "src/ast/engine"))
const { RealScalaAnalyzer } = await import(resolve(ROOT, "src/ast/real-scala-analyzer"))

const TARGETS = process.argv.slice(2).length ? process.argv.slice(2)
  : ["flatMap", "map", "pure", "sleep", "exclude", "assert", "assertEquals", "checkAll", "f", "raiseError"]

function walk(d: string, out: string[] = []): string[] {
  let entries: string[]
  try { entries = readdirSync(d) } catch { return out }
  entries.sort()
  for (const e of entries) {
    if (e === ".git" || e === "target" || e === "node_modules") continue
    const p = join(d, e)
    let st
    try { st = statSync(p) } catch { continue }
    if (st.isDirectory()) walk(p, out)
    else if (/\.(scala|sc|sbt)$/.test(e) && st.size <= 1048576) out.push(p)
  }
  return out
}

type Decl = { kind: string; owner: string; file: string; line: number }
const decls = new Map<string, Decl[]>()
const files = walk(REPO)
for (const f of files) {
  const rel = f.slice(REPO.length + 1)
  let content: string
  try { content = readFileSync(f, "utf8") } catch { continue }
  try {
    const { tree } = await ASTEngine.parseTree(f, content)
    const a: any = new RealScalaAnalyzer()
    for (const s of a.analyze(tree.rootNode, content, f).symbols ?? []) {
      const n = String(s?.name ?? "")
      if (!n || !TARGETS.includes(n)) continue
      let arr = decls.get(n)
      if (!arr) decls.set(n, (arr = []))
      arr.push({ kind: String(s.kind), owner: String(s.ownerName ?? ""), file: rel, line: Number(s.range?.startLine ?? 0) })
    }
  } catch { continue }
}

for (const t of TARGETS) {
  const ds = decls.get(t) ?? []
  const owners = [...new Set(ds.map((d) => d.owner).filter(Boolean))]
  const kinds = [...new Set(ds.map((d) => d.kind))]
  const byTop = [...new Set(ds.map((d) => d.file.split("/")[0]))]
  console.log(`\n### ${t} — ${ds.length} declarations, ${owners.length} owners, kinds [${kinds.join(",")}], top dirs [${byTop.slice(0, 6).join(",")}]`)
  for (const d of ds.slice(0, 8)) console.log(`    ${d.kind.padEnd(9)} ${d.owner.padEnd(24)} ${d.file}:${d.line}`)
  if (ds.length > 8) console.log(`    … ${ds.length - 8} more`)
  if (owners.length > 0) console.log(`    OWNERS: ${owners.slice(0, 12).join(", ")}${owners.length > 12 ? ` … (+${owners.length - 12})` : ""}`)
}
