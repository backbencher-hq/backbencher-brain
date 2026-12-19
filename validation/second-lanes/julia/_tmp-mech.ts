import Database from "better-sqlite3"
import fs from "node:fs"
const db = new Database(process.argv[2], {readonly:true})
const root = ".tmp-julia-stage"
const res = JSON.parse(fs.readFileSync("validation/second-lanes/julia/_tmp-residual.json","utf8")) as any[]
const linesOf = new Map<string,string[]>()
function lines(p: string) { let l = linesOf.get(p); if (!l) { try { l = fs.readFileSync(root+"/"+p,"utf8").split("\n") } catch { l = [] } linesOf.set(p,l) } return l! }
// parse error ranges per file
const errRanges = new Map<string, {s:number,e:number}[]>()
const files = new Set(res.map(r=>r.p))
for (const p of files) {
  const row = db.prepare("SELECT has_syntax_errors, error_report FROM brain_file WHERE relative_path=?").get(p) as any
  let rs: {s:number,e:number}[] = []
  if (row?.has_syntax_errors) { try { for (const e of JSON.parse(row.error_report ?? "[]")) rs.push({s:e.range.startLine,e:e.range.endLine}) } catch {} }
  errRanges.set(p, rs)
}
// qualified: target contains "."
let qual=0
const byKind: Record<string,number> = {}
for (const r of res) {
  const q = String(r.tgt).includes(".")
  byKind[r.kind+(q?"|qual":"|bare")] = (byKind[r.kind+(q?"|qual":"|bare")]||0)+1
  if (q) qual++
}
console.log("qualified residual:", qual, "by kind", byKind)
// parse-error range containing row line
let inErr=0, inErrByKind: Record<string,number> = {}
for (const r of res) {
  const ln = r.ln ?? r.ls
  if (!ln) continue
  if (!errRanges.get(r.p)?.some(e=>ln>=e.s && ln<=e.e)) continue
  inErr++; inErrByKind[r.kind] = (inErrByKind[r.kind]||0)+1
}
console.log("row line inside a parse-error range:", inErr, inErrByKind)
// on row line: target appears with backtick? / as `@target`? / as declaration?
function lineHasWord(line: string, w: string): boolean {
  let i = 0
  while (true) {
    const at = line.indexOf(w, i)
    if (at < 0) return false
    const b = at>0 ? line[at-1]! : " "
    const a = at+w.length < line.length ? line[at+w.length]! : " "
    const isId = (c:string) => (c>="A"&&c<="Z")||(c>="a"&&c<="z")||(c>="0"&&c<="9")||c==="_"||c==="!"
    if (!isId(b) && !isId(a)) return true
    i = at + w.length
  }
}
let rowLineMentions=0, rowLineAt=0
for (const r of res) {
  const ln = r.ln ?? r.ls
  if (!ln) continue
  const line = lines(r.p)[ln-1] ?? ""
  if (lineHasWord(line, r.leaf)) {
    rowLineMentions++
    const at = line.indexOf("@"+r.leaf)
    if (at >= 0) rowLineAt++
  }
}
console.log("row line mentions leaf:", rowLineMentions, "as @leaf:", rowLineAt)
// imports: find `using X: leaf` / `import X: leaf` lines in the file (any line), and same for leaf in a using list
function findImportOf(p: string, leaf: string): string | null {
  const ls = lines(p)
  for (let i=0;i<ls.length;i++) {
    const t = ls[i]!.trim()
    if (!t.startsWith("using ") && !t.startsWith("import ")) continue
    // collect the statement plus continuation lines ending with comma
    let stmt = t; let j=i
    while (stmt.trimEnd().endsWith(",") && j+1<ls.length) { j++; stmt += " " + ls[j]!.trim() }
    // split on commas, look at each item: trailing token after ":" or whole item
    const body = stmt.replace(/^(using|import)\s+/,"")
    for (const part of body.split(",")) {
      const item = part.trim()
      const colon = item.indexOf(":")
      const namePart = colon>0 ? item.slice(colon+1).trim() : item
      const toks = namePart.split(/[.\s]+/).filter(Boolean)
      if (toks.includes(leaf)) return `${p}:${i+1} ${stmt.trim().slice(0,120)}`
    }
  }
  return null
}
let imp=0, impSamples: string[] = []
const impByKind: Record<string,number> = {}
for (const r of res) {
  const hit = findImportOf(r.p, r.leaf)
  if (hit) { imp++; impByKind[r.kind]=(impByKind[r.kind]||0)+1; if (impSamples.length<15) impSamples.push(r.kind+" "+r.tgt+" -> "+hit) }
}
console.log("leaf explicitly imported in row file:", imp, impByKind)
for (const s of impSamples) console.log("  ",s)
// export in row file
function findExportOf(p: string, leaf: string): number | null {
  const ls = lines(p)
  let i = 0
  while (i < ls.length) {
    const t = ls[i]!.trim()
    if (t.startsWith("export ") || t === "export") {
      let stmt = t; let j = i
      while ((stmt.trimEnd().endsWith(",") || stmt.trim()==="export") && j+1<ls.length) { j++; stmt += " " + ls[j]!.trim() }
      const body = stmt.slice(6)
      for (const part of body.split(",")) {
        let it = part.trim().replace(/^#.*$/,"")
        if (it === leaf) return i+1
      }
    }
    i++
  }
  return null
}
let exp=0; const expByKind: Record<string,number>={}
for (const r of res) { if (findExportOf(r.p, r.leaf)) { exp++; expByKind[r.kind]=(expByKind[r.kind]||0)+1 } }
console.log("leaf exported in row file:", exp, expByKind)
