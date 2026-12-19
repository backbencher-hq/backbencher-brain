import Database from "better-sqlite3"
import fs from "node:fs"
import { execFileSync } from "node:child_process"

const dbPath = process.argv[2]!
const stage = process.argv[3] ?? ".tmp-julia-stage"
const UP = process.argv[4] ?? "<corpus-root>/bb_tests/repositories/julia"
const db = new Database(dbPath, { readonly: true })

function isId(c: string | undefined): boolean {
  return !!c && ((c >= "A" && c <= "Z") || (c >= "a" && c <= "z") || (c >= "0" && c <= "9") || c === "_" || c === "!")
}
function hasIdent(txt: string, leaf: string): number {
  let x = 0
  while (true) {
    const at = txt.indexOf(leaf, x)
    if (at < 0) return -1
    const b = at > 0 ? txt[at - 1] : " "
    const a = at + leaf.length < txt.length ? txt[at + leaf.length] : " "
    if (!isId(b) && !isId(a)) return at
    x = at + leaf.length
  }
}
const skipWs = (s: string, k: number): number => { while (k < s.length && (s[k] === " " || s[k] === "\t")) k++; return k }

const GAPS = "json_extract(r.metadata,'$.bindingPolicy') IS NULL AND json_extract(r.metadata,'$.isExternalTarget') IS NULL AND json_extract(r.metadata,'$.externalReason') IS NULL"
const MARK = ":rel:file:"
function pathFromId(id: string): string | null {
  const at = id.indexOf(MARK); if (at < 0) return null
  const rest = id.slice(at + MARK.length); const c = rest.indexOf(":")
  return c > 0 ? rest.slice(0, c) : null
}
const langPaths = new Set((db.prepare("SELECT relative_path p FROM brain_file WHERE language='julia'").all() as any[]).map((r) => String(r.p)))
const symRaw = db.prepare(`SELECT r.id, r.relationship_type kind, r.target_external tgt, r.metadata md, r.line_number ln, f.relative_path p, s.name sn, s.line_start ls, s.line_end le
  FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id JOIN brain_file f ON f.id=s.file_id
  WHERE f.language='julia' AND r.target_symbol_id IS NULL AND ${GAPS}`).all() as any[]
const fileRaw = (db.prepare(`SELECT r.id, r.relationship_type kind, r.target_external tgt, r.metadata md, r.line_number ln
  FROM brain_relationship r WHERE r.source_symbol_id IS NULL AND r.target_symbol_id IS NULL AND ${GAPS}`).all() as any[])
  .filter((r) => { const p = pathFromId(r.id); return p != null && langPaths.has(p) })
  .map((r) => ({ ...r, p: pathFromId(r.id), sn: null, ls: null, le: null }))
type Row = { id: string; pop: string; kind: string; tgt: string; leaf: string; p: string; ln: number; sn: string | null; md: any }
const mdOf = (raw: any) => { try { return typeof raw === "string" ? JSON.parse(raw) : (raw ?? {}) } catch { return {} } }
function isUnexplained(md: any, kind: string): boolean {
  if (md?.localBinding === true || md?.localBinding === 1) return false
  if (md?.isForeignCall === true || md?.ffi === 1 || typeof md?.foreignSymbol === "string") return false
  if (md?.isMacroCall === true) return false
  if (md?.isWhereBound === true) return false
  if (md?.isFieldRead === true || md?.isOperatorMember === true) return false
  if (md?.isExternal === true) return false
  if (md?.isJuliaInclude === true || typeof md?.partPath === "string") return false
  if (md?.isImport === true || md?.importForm !== undefined) return false
  if (kind === "contains" || kind === "extends" || kind === "part_of") return false
  return true
}
const rows: Row[] = []
for (const r of [...symRaw, ...fileRaw]) {
  const md = mdOf(r.md)
  if (!isUnexplained(md, String(r.kind))) continue
  const tgt = String(r.tgt ?? "")
  const leaf = tgt.includes(".") ? tgt.slice(tgt.lastIndexOf(".") + 1) : tgt
  rows.push({ id: String(r.id), pop: r.sn ? "sym" : "file", kind: String(r.kind), tgt, leaf, p: String(r.p), ln: r.ln != null ? Number(r.ln) : Number(r.ls ?? 0), sn: r.sn, md })
}
console.log("unexplained rows", rows.length)

// ── store symbol counts and file error ranges
const symCount = new Map<string, number>()
for (const r of db.prepare("SELECT name, count(*) c FROM brain_symbol GROUP BY name").all() as any[]) symCount.set(String(r.name), Number(r.c))
const store0 = (n: string) => (symCount.get(n) ?? 0) === 0
const errRanges = new Map<string, [number, number][]>()
const fileSymbols = new Map<string, number>()
for (const r of db.prepare("SELECT relative_path p, has_syntax_errors h, error_report e, (SELECT count(*) FROM brain_symbol s WHERE s.file_id=brain_file.id) c FROM brain_file WHERE language='julia'").all() as any[]) {
  let rs: [number, number][] = []
  if (r.h) { try { for (const x of JSON.parse(r.e ?? "[]")) rs.push([Number(x.range.startLine), Number(x.range.endLine)]) } catch {} }
  errRanges.set(String(r.p), rs); fileSymbols.set(String(r.p), Number(r.c))
}

// ── corpus
const allFiles: string[] = []
;(function walk(d: string, rel: string) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = d + "/" + e.name; const rr = rel ? rel + "/" + e.name : e.name
    if (e.isDirectory()) { if (e.name !== ".git") walk(p, rr) }
    else allFiles.push(rr)
  }
})(stage, "")
const linesOf = new Map<string, string[]>()
for (const f of allFiles) { try { linesOf.set(f, fs.readFileSync(stage + "/" + f, "utf8").split("\n")) } catch {} }
const lineAt = (f: string, ln: number) => (linesOf.get(f) ?? [])[ln - 1] ?? ""

// ── packages
const present = new Set<string>(["Base", "Core", "Main", "Test", "Random", "Dates", "Printf", "REPL", "Markdown", "Sockets", "InteractiveUtils", "Pkg", "TOML", "UUIDs", "Unicode", "Mmap", "Serialization", "SharedArrays", "LibGit2", "FileWatching", "Future", "Profile", "Artifacts", "Base64", "CRC32c", "Logging", "DelimitedFiles", "Downloads", "Distributed", "LinearAlgebra", "Statistics", "SparseArrays", "SuiteSparse", "SHA", "StyledStrings", "NetworkOptions", "Tar", "LazyArtifacts", "ArgTools", "LibCURL", "JuliaSyntaxHighlighting", "Compiler", "JuliaSyntax", "JuliaLowering", "JSON", "Parser", "LLVM"])
for (const e of fs.readdirSync(stage, { withFileTypes: true })) if (e.isDirectory()) present.add(e.name.replace(/\.jl$/, ""))
for (const e of fs.readdirSync(stage + "/julia/stdlib", { withFileTypes: true })) if (e.isDirectory()) present.add(e.name)
for (const f of allFiles) {
  if (!f.endsWith("Project.toml")) continue
  for (const l of (linesOf.get(f) ?? [])) {
    const s = l.trim()
    if (s.startsWith("name") && s.includes("=")) { const q = s.indexOf('"'); const q2 = s.indexOf('"', q + 1); if (q >= 0 && q2 > q) present.add(s.slice(q + 1, q2)) }
  }
}
const absentStdlibs = ["LinearAlgebra", "Statistics", "SparseArrays", "Distributed", "Downloads", "StyledStrings", "ArgTools", "DelimitedFiles", "LazyArtifacts", "NetworkOptions", "SHA", "SuiteSparse", "Tar", "LibCURL", "JuliaSyntaxHighlighting"].filter((n) => !present.has(n))
type Proj = { deps: Set<string>; extras: Set<string>; weakdeps: Set<string> }
function parseProj(p: string): Proj {
  const o: Proj = { deps: new Set(), extras: new Set(), weakdeps: new Set() }
  let sec = ""
  for (const l of linesOf.get(p) ?? []) {
    const s = l.trim(); if (!s || s.startsWith("#")) continue
    if (s.startsWith("[") && s.endsWith("]")) { sec = s.slice(1, -1).trim().toLowerCase(); continue }
    if (s.includes("=") && (sec === "deps" || sec === "extras" || sec === "weakdeps")) {
      const k = s.split("=")[0]!.trim()
      if (k && ((k[0]! >= "A" && k[0]! <= "Z") || (k[0]! >= "a" && k[0]! <= "z"))) (o as any)[sec].add(k)
    }
  }
  return o
}
const projCache = new Map<string, Proj>()
function propOf(f: string): { pf: string; p: Proj } | null {
  let d = f.split("/").slice(0, -1).join("/")
  while (true) {
    const pf = d ? d + "/Project.toml" : "Project.toml"
    if (linesOf.has(pf)) { if (!projCache.has(pf)) projCache.set(pf, parseProj(pf)); return { pf, p: projCache.get(pf)! } }
    if (!d) return null
    d = d.split("/").slice(0, -1).join("/")
  }
}
function explicitImport(f: string, pkg: string, leaf: string): { line: number; text: string } | null {
  const ls = linesOf.get(f) ?? []
  for (let i = 0; i < ls.length; i++) {
    const l = ls[i]!
    if ((l[0] === " " || l[0] === "\t") && !l.trimStart().startsWith("using ") && !l.trimStart().startsWith("import ")) continue
    for (const kw of ["using ", "import "]) {
      let j = 0
      while ((j = l.indexOf(kw, j)) >= 0) {
        let k = skipWs(l, j + kw.length)
        if (!l.startsWith(pkg, k) || isId(l[k + pkg.length])) { j += kw.length; continue }
        let e = skipWs(l, k + pkg.length)
        if (l[e] === ":") {
          let txt = l.slice(e + 1); let row = i
          while (txt.trimEnd().endsWith(",") && row + 1 < ls.length) { row++; txt += " " + ls[row] }
          if (hasIdent(txt, leaf) >= 0) return { line: i + 1, text: l.trim().slice(0, 180) }
        }
        j += kw.length
      }
    }
  }
  return null
}

// ── macro generators: derive (name -> {file,line,rule}) by scanning corpus constructs
type Gen = { name: string; file: string; line: number; rule: string }
const gens: Gen[] = []
function loopNames(file: string, line1: number): string[] {
  const out: string[] = []
  const seg = line1.trim()
  let x = 0
  while (true) { const c = seg.indexOf(":", x); if (c < 0) break; let k = c + 6; if (!seg.startsWith(":", c)) break; k = c + 1; while (k < seg.length && isId(seg[k])) k++; const nm = seg.slice(c + 1, k); if (nm) out.push(nm); x = k }
  return out
}
for (const f of allFiles) {
  const ls = linesOf.get(f); if (!ls) continue
  for (let i = 0; i < ls.length; i++) {
    const l = ls[i]!
    // @enum(...) single line
    let at = l.indexOf("@enum(")
    if (at >= 0) {
      const a = l.indexOf("(", at); const b = l.indexOf(")", a)
      if (b > a) { for (const tok of l.slice(a + 1, b).split(",")) { const nm = tok.trim(); if (nm && isId(nm[0])) gens.push({ name: nm, file: f, line: i + 1, rule: "@enum" }) } }
      continue
    }
    // @irrational name at line start
    at = l.indexOf("@irrational ")
    if (at >= 0) { const t = l.slice(at + 12).trim(); let k = 0; while (k < t.length && isId(t[k])) k++; if (k) gens.push({ name: t.slice(0, k), file: f, line: i + 1, rule: "@irrational" }); continue }
    // const A, B = 1, 2, 3
    if (l.startsWith("const ") && l.includes("=") && l.indexOf(",") > 0 && l.indexOf(",") < l.indexOf("=")) {
      const seg = l.slice(6, l.indexOf("="))
      for (const tok of seg.split(",")) { const nm = tok.trim(); if (nm && isId(nm[0])) gens.push({ name: nm, file: f, line: i + 1, rule: "const tuple" }) }
    }
    // for ... in (...): collect :name literals on the line + continuations until closing ))
    at = l.indexOf("for ")
    if (at >= 0) {
      let txt = l; let row = i
      while (!txt.includes(") in ") && !txt.includes("in ((") && row + 1 < ls.length && row < i + 8) { row++; txt += " " + ls[row] }
      const inAt = txt.indexOf(" in ")
      if (inAt > at) {
        const head = txt.slice(at + 4, inAt)
        const seg = txt.slice(inAt + 4)
        // only treat as generator if later lines contain @eval, or it's the Dates query const? use @eval presence within 20 lines after
        let evalNear = false
        for (let q = i; q < Math.min(ls.length, row + 22); q++) if (ls[q]!.includes("@eval")) { evalNear = true; break }
        if (evalNear) {
          // names: :Name literals in tuple + head loop variable names
          let x = 0
          while (true) { const c = seg.indexOf(":", x); if (c < 0) break; if (seg[c + 1] === ":") { x = c + 2; continue } let k = c + 1; if (!isId(seg[k])) { x = c + 1; continue } while (k < seg.length && isId(seg[k])) k++; const nm = seg.slice(c + 1, k); if (nm) gens.push({ name: nm, file: f, line: i + 1, rule: "for-loop :literal + @eval" }); x = k }
          // loop vars in head
          for (const hv of head.replace(/[()]/g, " ").split(",")) { const nm = hv.trim(); if (nm && isId(nm[0])) { // only if used as $var with string var? skip: not generated names
          } }
        }
      }
    }
  }
}
const genMap = new Map<string, Gen[]>()
for (const g of gens) { const a = genMap.get(g.name) ?? []; if (!a.some((z) => z.file === g.file && z.line === g.line)) a.push(g); genMap.set(g.name, a) }

// ── declaration index
function declOf(line: string): { name: string; form: string } | null {
  const raw = line.trim(); if (!raw || raw.startsWith("#")) return null
  if (raw.startsWith("julia>") || raw.startsWith("```")) return null
  let s = raw
  while (s.startsWith("@")) { let k = 1; while (k < s.length && isId(s[k])) k++; s = s.slice(k).trim() }
  for (const kw of ["function ", "macro ", "struct ", "mutable struct ", "abstract type ", "primitive type ", "module ", "baremodule "]) {
    if (s.startsWith(kw)) { let k = skipWs(s, kw.length); let st = k; while (k < s.length && isId(s[k])) k++; const nm = s.slice(st, k); if (nm && !nm.startsWith("(")) return { name: nm, form: kw.trim() } }
  }
  if (s.startsWith("const ")) { let k = skipWs(s, 6); let st = k; while (k < s.length && isId(s[k])) k++; const nm = s.slice(st, k); if (nm) return { name: nm, form: "const" } }
  // short form name(args) = or name = ...
  let k = 0; let st = 0; while (k < raw.length && (raw[k] === " " || raw[k] === "\t")) k++; st = k; while (k < raw.length && isId(raw[k])) k++
  const nm = raw.slice(st, k)
  if (!nm) return null
  if (raw[k] === "(") {
    let depth = 0; let eq = -1
    for (let j = k; j < raw.length; j++) { const c = raw[j]!; if (c === "(") depth++; else if (c === ")") depth--; else if (depth === 0 && c === "=" && raw[j + 1] !== "=" && raw[j - 1] !== "=" && raw[j - 1] !== "!" && raw[j - 1] !== "<" && raw[j - 1] !== ">") { eq = j; break } }
    if (eq > 0) return { name: nm, form: "short" }
  } else if (raw[k] === " " || raw[k] === "\t") {
    let e = skipWs(raw, k)
    if (raw[e] === "=" && raw[e + 1] !== "=") return { name: nm, form: "assign" }
  }
  return null
}
const declIndex = new Map<string, { file: string; line: number; form: string }[]>()
for (const f of allFiles) {
  if (!f.endsWith(".jl")) continue
  const ls = linesOf.get(f) ?? []
  for (let i = 0; i < ls.length; i++) { const d = declOf(ls[i]!); if (d) { const a = declIndex.get(d.name) ?? []; a.push({ file: f, line: i + 1, form: d.form }); declIndex.set(d.name, a) } }
}

// ── where-bound: leaf bound in a `where { ... }` clause that applies to the row's line
function stripComment(l: string): string { // remove # comments not inside string (rough)
  let q = ""; let out = ""
  for (let i = 0; i < l.length; i++) { const c = l[i]!; if (q) { out += c; if (c === q && l[i - 1] !== "\\") q = ""; continue } if (c === '"' || c === "'") { q = c; out += c; continue } if (c === "#") break; out += c }
  return out
}
function whereBinds(f: string, ln: number, leaf: string): { line: number; text: string } | null {
  const ls = linesOf.get(f); if (!ls) return null
  const lineNo = ln
  // find the statement's `where` within enclosing function signature lines (look back up to 40 lines for `where`)
  let joined = ""
  for (let i = Math.max(0, lineNo - 40); i <= Math.min(ls.length - 1, lineNo + 10); i++) {
    const s = stripComment(ls[i]!)
    if (i >= lineNo - 1 && i <= lineNo + 10) joined += " " + s
    if (i < lineNo - 1 && s.includes("function ")) { joined = s + joined }
    if (i > lineNo && (s === "end" || s.trim() === "end")) break
  }
  const wi = joined.indexOf("where")
  if (wi < 0) return null
  const seg = joined.slice(wi)
  const x = hasIdent(seg, leaf); if (x < 0) return null
  let b = ""; for (let j = Math.max(0, x - 2); j < x; j++) b += seg[j]
  const after = seg.slice(x + leaf.length)
  if ((b.includes("{") || b.includes(",") || b.includes(";")) && (after.startsWith("<") || after.startsWith(">") || after.startsWith("}") || after.startsWith(",") || after.startsWith(" ") || after.startsWith(";") || after === "")) return { line: lineNo, text: joined.trim().slice(0, 200) }
  return null
}

// ── classify
const counts: Record<string, number> = {}
const samples: Record<string, string[]> = {}
const assigned: { row: Row; cause: string; evidence: any }[] = []
const byId = new Map<string, { cause: string; evidence: any }>()
function add(r: Row, cause: string, evidence: any) {
  if (byId.has(r.id)) return
  byId.set(r.id, { cause, evidence })
  assigned.push({ row: r, cause, evidence })
  counts[cause] = (counts[cause] ?? 0) + 1
  const s = samples[cause] ?? (samples[cause] = [])
  if (s.length < 6) s.push(`${r.p}:${r.ln} ${r.kind} ${r.tgt}`)
}

// runtime vocab from upstream (extract here)
const show = (p: string) => execFileSync("git", ["-C", UP, "show", "HEAD:" + p], { encoding: "utf8", maxBuffer: 128 << 20 })
const rvocab = new Map<string, any>()
function addV(n: string, src: string, file: string, line: number, snippet: string, rule: string) { if (!n || rvocab.has(n)) return; rvocab.set(n, { name: n, source: src, file, line, snippet: snippet.trim().slice(0, 240), rule }) }
{
  const boot = show("base/boot.jl").split("\n")
  for (let i = 0; i < boot.length; i++) { const t = boot[i]!.trim(); if (!t.startsWith("#")) continue; let r = t; while (r.startsWith("#")) r = r.slice(1); r = r.trim(); for (const kw of ["mutable struct ", "abstract type ", "primitive type ", "struct ", "const "]) { if (r.startsWith(kw)) { const s = r.slice(kw.length).trim(); let k = 0; while (k < s.length && isId(s[k])) k++; const nm = s.slice(0, k); if (nm) { addV(nm, "boot.jl-commented", "base/boot.jl", i + 1, boot[i]!, "commented declaration"); break } } } }
  const bc = show("src/builtins.c").split("\n")
  for (let i = 0; i < bc.length; i++) { const t = bc[i]!.trim(); if (!t.startsWith("add_builtin(")) continue; const q1 = t.indexOf('"'); if (q1 < 0) continue; const q2 = t.indexOf('"', q1 + 1); if (q2 < 0) continue; addV(t.slice(q1 + 1, q2), "builtins.c:add_builtin", "src/builtins.c", i + 1, bc[i]!, "add_builtin registration") }
  const bp = show("src/builtin_proto.h").split("\n")
  for (let i = 0; i < bp.length; i++) { const t = bp[i]!.trim(); if (!t.startsWith("XX(")) continue; const q1 = t.indexOf('"'); if (q1 < 0) continue; const q2 = t.indexOf('"', q1 + 1); if (q2 < 0) continue; addV(t.slice(q1 + 1, q2), "builtin_proto.h:JL_BUILTIN_FUNCTIONS", "src/builtin_proto.h", i + 1, bp[i]!, "JL_BUILTIN_FUNCTIONS entry") }
  const it = show("src/intrinsics.h").split("\n")
  for (let i = 0; i < it.length; i++) { const t = it[i]!.trim(); for (const pre of ["ADD_I(", "ALIAS(", "ADD_HIDDEN("]) { if (t.startsWith(pre)) { const s = t.slice(pre.length); let k = 0; while (k < s.length && isId(s[k])) k++; const nm = s.slice(0, k); if (nm) addV(nm, "intrinsics.h:INTRINSICS", "src/intrinsics.h", i + 1, it[i]!, pre.slice(0, -1) + " intrinsic"); break } } }
  const jt = show("src/jltypes.c").split("\n")
  for (let i = 0; i < jt.length; i++) { const l = jt[i]!; let x = 0; while (true) { const at = l.indexOf('jl_symbol("', x); if (at < 0) break; const e = l.indexOf('"', at + 11); if (e < 0) break; const nm = l.slice(at + 11, e); if (nm) addV(nm, "jltypes.c:jl_symbol", "src/jltypes.c", i + 1, l, "jl_symbol registration"); x = e + 1 } }
}
// build-generated (upstream)
const buildNames = new Map<string, any>()
{
  const fh = show("src/file_constants.h").split("\n")
  for (let i = 0; i < fh.length; i++) { const l = fh[i]!; const at = l.indexOf("const JL_O_"); if (at < 0) continue; let k = at + 6; while (k < l.length && isId(l[k])) k++; const nm = l.slice(at + 6, k); if (nm) buildNames.set(nm, { kind: "file_constants", file: "src/file_constants.h", line: i + 1, snippet: l.trim().slice(0, 200), generator: "base/Makefile rule for file_constants.jl (CPP/perl over src/file_constants.h)" }) }
  const vg = show("base/version_git.sh").split("\n")
  const vgText = vg.join("\n")
  const fields = ["commit", "commit_short_raw", "branch", "build_number", "date_string", "tagged_commit", "fork_master_distance", "fork_master_timestamp", "build_system_commit", "build_system_commit_short", "build_system_commit_short_raw"]
  for (const nm of fields) {
    // find line containing the field declaration in generated struct template
    let found = -1
    for (let i = 0; i < vg.length; i++) { if (hasIdent(vg[i]!, nm) >= 0) { found = i + 1; break } }
    if (found > 0) buildNames.set(nm, { kind: "version_git_field", file: "base/version_git.sh", line: found, snippet: vg[found - 1]!.trim().slice(0, 200), generator: "base/version_git.sh writes base/version_git.jl (struct GitVersionInfo), included at base/Base.jl:20" })
  }
  // virtual properties via :property special-case in getproperty
  for (let i = 0; i < vg.length; i++) { const l = vg[i]!; if (l.includes("getproperty") && l.includes("GitVersionInfo")) { for (let j = i; j < Math.min(vg.length, i + 30); j++) { const s = vg[j]!; let x = 0; while (true) { const at = s.indexOf(":", x); if (at < 0) break; if (s[at + 1] === ":") { x = at + 2; continue } let k = at + 1; if (!isId(s[k])) { x = at + 1; continue } while (k < s.length && isId(s[k])) k++; const nm = s.slice(at + 1, k); if (nm && !nm.startsWith("commit_short_raw") && (nm === "commit_short" || nm.endsWith("_short"))) buildNames.set(nm, { kind: "version_git_property", file: "base/version_git.sh", line: j + 1, snippet: s.trim().slice(0, 200), generator: "base/version_git.sh getproperty(::GitVersionInfo, ::Symbol) special-case" }); x = k } } break } }
}

for (const r of rows) {
  // 0 excluded not applicable (all are unexplained by construction)
  // 1 runtime core
  if (rvocab.has(r.leaf)) { add(r, "julia-core-runtime-name", { leaf: r.leaf, source: rvocab.get(r.leaf) }); continue }
  // 2 build generated
  if (buildNames.has(r.leaf)) { add(r, "julia-build-generated-name", { leaf: r.leaf, evidence: buildNames.get(r.leaf) }); continue }
  // 3 macro generated
  if (store0(r.leaf) && genMap.has(r.leaf)) { add(r, "julia-macro-generated-name", { leaf: r.leaf, generators: genMap.get(r.leaf)!.slice(0, 4) }); continue }
  // 4 source declared not indexed: declaration line inside a syntax-error range, leaf store 0
  if (store0(r.leaf)) {
    const ds = declIndex.get(r.leaf) ?? []
    let hit: any = null
    for (const d of ds) { if (d.file !== r.p) continue; const rs = errRanges.get(d.file) ?? []; if (rs.some(([a, b]) => d.line >= a && d.line <= b)) { hit = d; break } }
    if (!hit) for (const d of ds) { const rs = errRanges.get(d.file) ?? []; if (rs.some(([a, b]) => d.line >= a && d.line <= b)) { hit = d; break } }
    if (hit) { add(r, "julia-source-declared-not-indexed", { leaf: r.leaf, decl: hit, storeSymbols: 0, errorRanges: errRanges.get(hit.file) ?? [] }); continue }
  }
  // 5 where-bound
  if (store0(r.leaf)) { const w = whereBinds(r.p, r.ln, r.leaf); if (w) { add(r, "julia-where-bound-name", { leaf: r.leaf, binding: w }); continue } }
  // 6 external package absent
  {
    const tgt = r.tgt
    let root: string | null = tgt.includes(".") ? tgt.split(".")[0]! : null
    if (root) {
      if (!present.has(root)) {
        const pj = propOf(r.p)
        const declared = !!pj && (pj.p.deps.has(root) || pj.p.extras.has(root) || pj.p.weakdeps.has(root))
        if (declared) { add(r, "julia-external-package-absent", { leaf: r.leaf, package: root, qualifier: root, declaredIn: pj!.pf, moduleAbsentFromCorpus: true }); continue }
      }
    } else {
      const pj = propOf(r.p)
      let found: any = null
      if (pj) {
        for (const sec of ["deps", "extras", "weakdeps"] as const) {
          for (const d of pj.p[sec]) {
            if (present.has(d)) continue
            const im = explicitImport(r.p, d, r.leaf)
            if (im) { found = { leaf: r.leaf, package: d, import: im, declaredIn: pj.pf, moduleAbsentFromCorpus: true }; break }
          }
          if (found) break
        }
      } else {
        for (const d of absentStdlibs) { const im = explicitImport(r.p, d, r.leaf); if (im) { found = { leaf: r.leaf, package: d, import: im, declaredIn: "stdlib/" + d + ".version (upstream 6391263)", moduleAbsentFromCorpus: true }; break } }
      }
      if (found) { add(r, "julia-external-package-absent", found); continue }
    }
  }
}
const unexplained = rows.filter((r) => !byId.has(r.id))
console.log("assigned", assigned.length, "unexplained", unexplained.length)
for (const [k, v] of Object.entries(counts).sort((a, b) => b[1] - a[1])) { console.log("==", k, v); for (const s of samples[k] ?? []) console.log("   ", s) }
const uc = new Map<string, number>()
for (const r of unexplained) uc.set(r.leaf, (uc.get(r.leaf) ?? 0) + 1)
console.log("UNEXPLAINED leaves", uc.size, "top:", [...uc].sort((a, b) => b[1] - a[1]).slice(0, 80).map(([k, v]) => k + ":" + v).join(" "))
fs.writeFileSync("validation/second-lanes/julia/_tmp-assign-proto.json", JSON.stringify({ counts, assigned: assigned.length, unexplained: unexplained.length, rows: assigned }, null, 1))
