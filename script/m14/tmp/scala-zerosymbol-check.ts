/** Which files parse cleanly and publish ZERO symbols? A silent-success shape worth naming. */
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join, resolve } from "node:path"
const ROOT = resolve(import.meta.dirname ?? ".", "../../..")
const REPO = process.argv[2] ?? "/home/ishaq2321/bb_tests/repositories/cats-effect"
const { ASTEngine } = await import(resolve(ROOT, "src/ast/engine"))
function walk(d: string, out: string[] = []): string[] {
  let e: string[]; try { e = readdirSync(d) } catch { return out }
  e.sort()
  for (const x of e) {
    if (x === ".git" || x === "target") continue
    const p = join(d, x); let st; try { st = statSync(p) } catch { continue }
    if (st.isDirectory()) walk(p, out); else if (/\.(scala|sc|sbt)$/.test(x)) out.push(p)
  }
  return out
}
for (const f of walk(REPO)) {
  const content = readFileSync(f, "utf8")
  if (statSync(f).size > 1048576) continue
  const p = await ASTEngine.parseFile(f, content)
  if ((p?.symbols?.length ?? 0) === 0 && (p?.errors?.length ?? 0) === 0) {
    const rel = f.slice(REPO.length + 1)
    console.log(`  ${rel}  (${content.split("\n").length} lines, ${content.length}B)`)
    console.log(`      first: ${JSON.stringify(content.split("\n").slice(0, 2).join(" | ").slice(0, 120))}`)
  }
}
