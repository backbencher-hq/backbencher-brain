const { ASTEngine } = await import("../src/ast/engine.ts")
const fs = await import("node:fs"), path = await import("node:path"), cp = await import("node:child_process")
const CORPUS = "<corpus-root>/bb_tests/repositories"
const CPP_EXTS = ["cpp","cc","cxx","c++","hpp","hxx","hh","h","ipp","inl","cu"]
const files: string[] = []
for (const repo of fs.readdirSync(CORPUS).sort()) {
  const rd = path.join(CORPUS, repo)
  if (!fs.statSync(rd, { throwIfNoEntry: false })?.isDirectory()) continue
  let out = ""
  try { out = cp.execFileSync("git", ["-C", rd, "ls-files"], { encoding: "utf8", maxBuffer: 1<<28 }) } catch { continue }
  for (const rel of out.split("\n")) {
    if (!rel) continue
    const ext = rel.includes(".") ? rel.slice(rel.lastIndexOf(".")+1).toLowerCase() : ""
    if (!CPP_EXTS.includes(ext)) continue
    const abs = path.join(rd, rel)
    if (!fs.statSync(abs, { throwIfNoEntry: false })?.isFile()) continue
    files.push(abs)
  }
}
console.log(`cpp declared population (git-tracked, on disk, 11 exts): ${files.length}`)
const byExt: Record<string, number> = {}
for (const f of files) { const e = f.slice(f.lastIndexOf(".")+1).toLowerCase(); byExt[e] = (byExt[e]??0)+1 }
console.log("by extension:", JSON.stringify(byExt))
const hCount = byExt["h"] ?? 0
console.log(`.h share of population: ${(100*hCount/files.length).toFixed(1)}%  (${hCount} files)`)

// THE REAL QUESTION: of the .h files, how many does PRODUCTION parseFile hand to the CPP analyzer?
const hFiles = files.filter(f => f.toLowerCase().endsWith(".h"))
const stride = Math.max(1, Math.floor(hFiles.length / 600))
const sample = hFiles.filter((_, i) => i % stride === 0).slice(0, 600)
const kinds: Record<string, number> = {}
for (const f of sample) {
  let c = ""; try { c = fs.readFileSync(f, "utf8") } catch { continue }
  const l = (ASTEngine as any).detectLanguage(f, c) ?? "none"
  kinds[l] = (kinds[l] ?? 0) + 1
}
console.log(`\n.h files sampled: ${sample.length} of ${hFiles.length} (stride ${stride})`)
console.log("routed by production detectLanguage(file, CONTENT):")
for (const [k,v] of Object.entries(kinds).sort((a,b)=>b[1]-a[1])) {
  const share = 100*v/sample.length
  const extrap = Math.round(hCount * v / sample.length)
  console.log(`  ${k.padEnd(12)} ${String(v).padStart(4)}  ${share.toFixed(1).padStart(5)}%   ~${extrap} of the population's .h files`)
}
