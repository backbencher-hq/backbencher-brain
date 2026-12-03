// WHAT ARE THE BINDING-SPELLED ROWS? Re-emit them through the analyzer and account for the source
// half of `<source>\0<name>` — the half the gate never looks at.
import { execFileSync } from "node:child_process"
import { readFileSync, readdirSync, statSync, existsSync, writeFileSync } from "node:fs"
import * as path from "node:path"
import { getParser } from "../src/ast/engine"
import { RealJavaScriptAnalyzer } from "../src/ast/real-javascript-analyzer"
const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const CAP = Number(process.argv[2] ?? 400)
const EXTS = ["js","mjs","cjs","jsx"]
const repos = readdirSync(CR).filter(r=>{try{return statSync(path.join(CR,r)).isDirectory()}catch{return false}}).sort()
const flat: string[] = []
for (const r of repos) {
  let out=""; try { out = execFileSync("git",["-C",path.join(CR,r),"ls-files"],{encoding:"utf8",maxBuffer:256*1024*1024}) } catch { continue }
  for (const f of out.split("\n")) if (EXTS.includes(path.extname(f).slice(1))) flat.push(path.join(CR,r,f))
}
flat.sort()
const stride = Math.max(1, Math.floor(flat.length/CAP))
const sample = flat.filter((_,i)=>i%stride===0)
const parser = await getParser("javascript"); const a = new RealJavaScriptAnalyzer()
const byLabel: Record<string,number> = {}, byType: Record<string,number> = {}
const srcClass: Record<string,number> = {}
let bindRows = 0, byTargetSample: Record<string,number> = {}, total = 0
const examples: string[] = []
for (const abs of sample) {
  let src=""; try { src = readFileSync(abs,"utf8") } catch { continue }
  let res:any; try { res = a.analyze(parser.parse(src).rootNode, src, abs, undefined) } catch { continue }
  for (const r of (res.relationships ?? []) as any[]) {
    total++
    const t = String(r.target ?? "")
    const i = t.lastIndexOf("\u0000")
    if (i < 0) continue
    bindRows++
    byLabel[r.type] = (byLabel[r.type]??0)+1
    const source = t.slice(0, i), name = t.slice(i+1)
    // IS THE SOURCE A DECLARED CLASS IN THIS PROJECT? we cannot know cheaply here; classify the SHAPE
    // of the source half instead, which is what the spelling actually carries.
    const kind = source === "" ? "empty" : (/^[A-Za-z_$][\w$]*$/.test(source) ? "identifier" : "expression")
    srcClass[kind] = (srcClass[kind]??0)+1
    byTargetSample[name] = (byTargetSample[name]??0)+1
    if (examples.length < 15) examples.push(`${r.type}  ${JSON.stringify(t)}`)
  }
}
console.log(`files sampled=${sample.length}  all relationships=${total}  binding-spelled=${bindRows} (${(100*bindRows/total).toFixed(1)}%)`)
console.log("by label:", JSON.stringify(Object.fromEntries(Object.entries(byLabel).sort((a,b)=>b[1]-a[1]))))
console.log("source half shape:", JSON.stringify(srcClass))
console.log("examples:"); for (const e of examples) console.log("  "+e)
