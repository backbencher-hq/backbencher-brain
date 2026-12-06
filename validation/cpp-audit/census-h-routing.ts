const { ASTEngine } = await import("../src/ast/engine.ts")
const fs = await import("node:fs"), path = await import("node:path")
const CORPUS = "<corpus-root>/bb_tests/repositories"
const out: string[] = []
for (const repo of fs.readdirSync(CORPUS).sort()) {
  const rd = path.join(CORPUS, repo)
  if (!fs.statSync(rd, { throwIfNoEntry: false })?.isDirectory()) continue
  const walk = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true }) as any[]) {
    if (e.isDirectory()) { if (e.name !== ".git" && e.name !== "node_modules") walk(path.join(d, e.name)) }
    else if (e.isFile() && e.name.endsWith(".h")) out.push(path.join(d, e.name)) } }
  walk(rd)
}
const stride = Math.max(1, Math.floor(out.length / 400))
const sample = out.filter((_, i) => i % stride === 0).slice(0, 400)
const tally: Record<string, number> = {}
for (const f of sample) {
  let c = ""; try { c = fs.readFileSync(f, "utf8") } catch { continue }
  const lang = (ASTEngine as any).detectLanguage(f, c) ?? "none"
  tally[lang] = (tally[lang] ?? 0) + 1
}
console.log(`.h files on disk: ${out.length}   sampled: ${sample.length} (stride ${stride})`)
console.log("routed by production detectLanguage(file, CONTENT):")
for (const [k, v] of Object.entries(tally).sort((a,b)=>b[1]-a[1])) console.log(`  ${k.padEnd(10)} ${String(v).padStart(5)}  ${(100*v/sample.length).toFixed(1)}%`)
