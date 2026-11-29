/**
 * SCALA CLASS C — the two follow-up questions, answered from the SAME dump (no arm).
 *
 * Q1. Are the `companion-plus-derived` families really ONE identity in ONE file? If `Resource`
 *     publishes interface+module+constant+type, is the `type` a real alias of that family or a
 *     separate declaration that a narrowing rule would silently prefer?
 *
 * Q2 (the Lead's item 2). For the bare platform names — Unit, Int, Long, Throwable, Boolean,
 *     String — how many of the non-resolved rows name something the project declares NOWHERE?
 *     That number is what decides whether a strict-absent claim would be safe, and the Lead's
 *     framing is right: groovy's decorates list was safe because it was emitted strict-absent.
 *
 * Q3 (the Lead's item 3). What IS a literal `*` target, and where does it come from?
 */
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join, resolve } from "node:path"

const ROOT = resolve(import.meta.dirname ?? ".", "../../..")
const DUMP = resolve(ROOT, "validation/m14/measurements/scala-refs-classC-cats-effect-2026-11-29.txt")
const REPO = "/home/ishaq2321/bb_tests/repositories/cats-effect"
const { ASTEngine } = await import(resolve(ROOT, "src/ast/engine"))
const { RealScalaAnalyzer } = await import(resolve(ROOT, "src/ast/real-scala-analyzer"))

type Decl = { kind: string; file: string; line: number }
const byName = new Map<string, Decl[]>()

function walk(dir: string, out: string[] = []): string[] {
  let entries: string[]
  try { entries = readdirSync(dir) } catch { return out }
  entries.sort()
  for (const e of entries) {
    if (e === ".git" || e === "node_modules" || e === "target") continue
    const p = join(dir, e)
    let st
    try { st = statSync(p) } catch { continue }
    if (st.isDirectory()) walk(p, out)
    else if (/\.(scala|sc|sbt)$/.test(e) && st.size <= 1048576) out.push(p)
  }
  return out
}

for (const f of walk(REPO)) {
  const rel = f.slice(REPO.length + 1)
  let content: string
  try { content = readFileSync(f, "utf8") } catch { continue }
  try {
    const { tree } = await ASTEngine.parseTree(f, content)
    const a: any = new RealScalaAnalyzer()
    for (const s of a.analyze(tree.rootNode, content, f).symbols ?? []) {
      if (s?.ownerName) continue
      const n = String(s.name)
      let arr = byName.get(n)
      if (!arr) byName.set(n, (arr = []))
      arr.push({ kind: String(s.kind), file: rel, line: Number(s.range?.startLine ?? 0) })
    }
  } catch { /* unparseable file contributes nothing, and says so below */ }
}

// ── Q1: the derived families, with their files ────────────────────────────────────────────────
console.log("Q1 — COMPANION-PLUS-DERIVED families: is it ONE identity in ONE file?")
const DERIVED = ["Resource", "Async", "Sync", "Outcome", "MonadCancel", "Ref", "GenConcurrent",
  "GenTemporal", "Deferred", "GenSpawn", "Concurrent", "ParallelF"]
for (const t of DERIVED) {
  const ds = byName.get(t) ?? []
  const files = new Set(ds.map((d) => d.file))
  console.log(`  ${t.padEnd(14)} decls=${ds.length} distinctFiles=${files.size}  ${[...files].join(" , ")}`)
  for (const d of ds) console.log(`      ${d.kind.padEnd(9)} ${d.file}:${d.line}`)
}

// ── Q2: bare platform names — declared nowhere in the project? ────────────────────────────────
const PLATFORM_BARE = ["Unit", "Int", "Long", "Throwable", "Boolean", "String", "Double", "Float",
  "Byte", "Short", "Char", "Any", "Nothing", "Null", "AnyRef", "AnyVal"]
const counts = new Map<string, number>()
for (const line of readFileSync(DUMP, "utf8").split("\n")) {
  if (!line.startsWith("DUMP\t")) continue
  const p = line.split("\t")
  if (p[1] !== "references" || p[2] === "resolved") continue
  const t = p[3] ?? ""
  if (!PLATFORM_BARE.includes(t)) continue
  counts.set(t, (counts.get(t) ?? 0) + 1)
}
console.log("\nQ2 — BARE PLATFORM NAMES in the non-resolved set: declared in the project?")
let total = 0, absent = 0
for (const [n, c] of [...counts.entries()].sort((a, b) => b[1] - a[1])) {
  const ds = byName.get(n) ?? []
  total += c
  if (ds.length === 0) absent += c
  console.log(`  ${n.padEnd(12)} rows=${String(c).padStart(4)}  projectDecls=${ds.length}` +
    (ds.length ? `  ${ds.map((d) => `${d.file}:${d.line}`).slice(0, 2).join(" , ")}` : ""))
}
console.log(`  ⇒ TOTAL ${total} rows; DECLARED NOWHERE in the project: ${absent}`)

// ── Q3: what is `*`? ─────────────────────────────────────────────────────────────────────────
console.log("\nQ3 — the literal `*` target")
const star: Array<{ out: string; file: string }> = []
for (const line of readFileSync(DUMP, "utf8").split("\n")) {
  if (!line.startsWith("DUMP\t")) continue
  const p = line.split("\t")
  if (p[3] !== "*") continue
  star.push({ out: p[2] ?? "", file: (p[4] ?? "").split(":").slice(0, -1).join(":") })
}
console.log(`  rows=${star.length}  projectDecls(*)=${(byName.get("*") ?? []).length}`)
const byFile = new Map<string, number>()
for (const s of star) byFile.set(s.file, (byFile.get(s.file) ?? 0) + 1)
for (const [f, c] of [...byFile.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6)) {
  const rel = f.replace(REPO + "/", "")
  console.log(`  ${String(c).padStart(3)}  ${rel}`)
  try {
    const content = readFileSync(join(REPO, rel), "utf8")
    const lines = content.split("\n")
    // find the lines that contain a bare `*` in a type/import position
    for (let i = 0; i < lines.length && i < 400; i++) {
      if (/\*\s*$/m.test(lines[i] ?? "") && /(import|,|\{|:=)/.test(lines[i] ?? "")) {
        console.log(`       :${i + 1}  ${(lines[i] ?? "").trim().slice(0, 110)}`)
      }
    }
  } catch { /* ignore */ }
}
