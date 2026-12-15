// ERLANG P1-a: CLASSIFY the `remote-call-module-qualified` GAP class.
//
// The census files 7601 GAP rows under one cause. This script asks the only question that decides
// whether that cause is an ANALYZER DEFECT, a RESOLVER GAP, or a CORRECT non-bind:
//
//   For every GAP row whose target spells `m:f/arity`, resolve `m` against the CORPUS ITSELF
//   (`-module(m)` in a .erl file) and `f/arity` against that module's `-export([...])` (or
//   `-compile(export_all)`), and against its function clauses.
//
//   (a) RESOLVER  — `m` and `m:f/arity` BOTH exist in the corpus (exported). The analyzer's
//                   spelling is provably right; only a cross-file namespace binder could have
//                   bound it, and none exists. The defect is on the resolver side.
//   (b) ANALYZER  — `m` exists in the corpus but the emitted `m:f/arity` names NO declaration in
//                   `m` at any arity. The analyzer published a spelling the corpus refutes.
//   (c) CORRECT   — `m` is not a corpus module (stdlib / BIF / dependency outside the population),
//                   OR the module exists but genuinely does not export `f/arity`. Nothing
//                   bindable; the row is mis-bucketed into a defect class but the row is honest.
//
// Usage: npx tsx validation/second-lanes/erlang/p2-remote-call-classify.ts <brain.db> <corpus-dir> [--json]
import Database from "better-sqlite3"
import * as fs from "node:fs"
import * as path from "node:path"
import { gapSql } from "../../../src/ast/binding-policy-taxonomy"

const dbPath = process.argv[2]
const corpus = process.argv[3]
const asJson = process.argv.includes("--json")
if (!dbPath || !corpus) {
  console.error("usage: p2-remote-call-classify.ts <brain.db> <corpus-dir> [--json]")
  process.exit(3)
}
if (!fs.existsSync(dbPath)) {
  console.error(`REFUSED (exit 2): store missing: ${dbPath}`)
  process.exit(2)
}

// ── corpus scan: module name -> { file, exports:Set<"f/arity">, declared:Set, exportAll, sites }
type Mod = { file: string; exports: Set<string>; declared: Set<string>; exportAll: boolean }
const mods = new Map<string, Mod>()

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === ".git") continue
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (e.name.endsWith(".erl")) out.push(p)
  }
  return out
}

/** Count top-level comma-separated arity specs in an attribute body. */
function aritiesOf(body: string): number[] {
  const out: number[] = []
  let depth = 0
  let cur = ""
  for (const ch of body) {
    if (ch === "(" || ch === "[" || ch === "{") depth++
    else if (ch === ")" || ch === "]" || ch === "}") depth--
    if (ch === "," && depth === 0) {
      out.push(cur)
      cur = ""
      continue
    }
    cur += ch
  }
  out.push(cur)
  return out
    .map((s) => s.trim())
    .filter(Boolean)
    .map((spec) => {
      const m = /^([a-zA-Z0-9_@]+)\s*\)?\s*\/\s*(\d+)$/.exec(spec.replace(/\s+/g, "").replace(/^\[/, "").replace(/\]$/, ""))
      return m ? Number(m[2]) : NaN
    })
    .filter((n) => !Number.isNaN(n))
}

/** Exported specs are `name/arity`; keep the NAME too, because the row's name must match. */
function exportSpecs(body: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ""
  for (const ch of body) {
    if (ch === "(" || ch === "[" || ch === "{") depth++
    else if (ch === ")" || ch === "]" || ch === "}") depth--
    if (ch === "," && depth === 0) {
      out.push(cur)
      cur = ""
      continue
    }
    cur += ch
  }
  out.push(cur)
  const specs: string[] = []
  for (const raw of out) {
    const s = raw.replace(/[\s[\]]/g, "")
    const m = /^([a-zA-Z0-9_@]+)\/(\d+)$/.exec(s)
    if (m) specs.push(`${m[1]}/${m[2]}`)
  }
  return specs
}

/** Function declarations: a clause head at column 0, `name(Args) ->` / `name(Args) when ...`. */
function declsOf(src: string): string[] {
  const out: string[] = []
  const lines = src.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const L = lines[i]!
    if (/^[a-z][a-zA-Z0-9_@]*\s*\(/.test(L) && !/^\s*-/.test(L)) {
      const name = /^([a-z][a-zA-Z0-9_@]*)/.exec(L)![1]!
      // arity = top-level comma count of the argument list, over the whole head (may span lines)
      let head = L
      for (let j = i + 1; j < Math.min(i + 6, lines.length) && !/\)\s*(->|when\b)/.test(head); j++) head += " " + lines[j]!
      const open = head.indexOf("(")
      const close = /\)\s*(->|when\b)/.exec(head)
      if (open < 0 || !close) continue
      const args = head.slice(open + 1, close.index)
      const arity = args.trim() === "" ? 0 : topLevelCount(args)
      out.push(`${name}/${arity}`)
    }
  }
  return out
}
function topLevelCount(s: string): number {
  let depth = 0
  let n = 1
  let prevSignificant = false
  for (const ch of s) {
    if (ch === "(" || ch === "[" || ch === "{" || ch === "<<") depth++
    else if (ch === ")" || ch === "]" || ch === "}" || ch === ">") depth--
    if (ch === "," && depth === 0) n++
    if (!/\s/.test(ch)) prevSignificant = true
  }
  return prevSignificant ? n : 0
}

const files = walk(corpus)
for (const f of files) {
  const src = fs.readFileSync(f, "utf8")
  const modM = /^\s*-module\s*\(\s*([a-zA-Z0-9_@']+)/m.exec(src)
  if (!modM) continue
  const name = modM[1]!.replace(/'/g, "")
  const m: Mod = { file: path.relative(corpus, f), exports: new Set(), declared: new Set(), exportAll: false }
  const exporter = /-export\s*\(\s*\[([\s\S]*?)\]\s*\)/g
  let em: RegExpExecArray | null
  while ((em = exporter.exec(src))) for (const s of exportSpecs(em[1]!)) m.exports.add(s)
  if (/-compile\s*\(\s*export_all/.test(src)) m.exportAll = true
  for (const d of declsOf(src)) m.declared.add(d)
  // `-export_type` etc. are not functions; exports/declared above carry `name/arity` only.
  void aritiesOf
  mods.set(name, m)
}

// ── store side ────────────────────────────────────────────────────────────────
const db = new Database(dbPath, { readonly: true })
const GAPS = gapSql("json_extract(r.metadata, '$.bindingPolicy')", "r.metadata")
const rows = db
  .prepare(
    `SELECT r.id, r.target_external tgt, r.line_number line,
            (SELECT f.relative_path FROM brain_file f
              WHERE f.id = (SELECT s.file_id FROM brain_symbol s WHERE s.id = r.source_symbol_id)) srcfile
       FROM brain_relationship r
      WHERE r.target_symbol_id IS NULL
        AND r.relationship_type = 'calls'
        AND json_extract(r.metadata, '$.context') = 'remote function call'
        AND ${GAPS}`,
  )
  .all() as { id: string; tgt: string; line: number; srcfile: string | null }[]

type Verdict = "a-resolver" | "b-analyzer" | "c-correct-module-absent" | "c-correct-not-exported" | "c-correct-undeclared"
const counts = new Map<Verdict, number>()
const examples = new Map<Verdict, { tgt: string; src: string; line: number; why: string }[]>()

for (const r of rows) {
  const m = /^([a-zA-Z0-9_@:']+):([a-zA-Z0-9_@']+)\/(\d+)$/.exec(r.tgt ?? "")
  if (!m) {
    counts.set("c-correct-undeclared", (counts.get("c-correct-undeclared") ?? 0) + 1)
    continue
  }
  const [, modName, fnName, arityS] = m as unknown as [string, string, string, string]
  const spec = `${fnName}/${arityS}`
  const mod = mods.get(modName)
  let v: Verdict
  let why: string
  if (!mod) {
    v = "c-correct-module-absent"
    why = `no -module(${modName}) in corpus (stdlib/BIF/dependency)`
  } else if (mod.exports.has(spec) || mod.exportAll) {
    v = "a-resolver"
    why = `${mod.file} exports ${spec}`
  } else if (mod.declared.has(spec)) {
    v = "a-resolver"
    why = `${mod.file} declares ${spec} (local self-call; not in -export)`
  } else if ([...mod.declared].some((d) => d.startsWith(`${fnName}/`))) {
    v = "c-correct-not-exported"
    why = `${mod.file} declares ${fnName} at other arity(ies) ${[...mod.declared].filter((d) => d.startsWith(`${fnName}/`)).join(",")} — ${spec} names nothing`
  } else {
    v = "b-analyzer"
    why = `${mod.file} (module ${modName}) declares NO ${fnName} at any arity`
  }
  counts.set(v, (counts.get(v) ?? 0) + 1)
  const arr = examples.get(v) ?? []
  if (arr.length < 5) arr.push({ tgt: r.tgt, src: r.srcfile ?? "(file-level)", line: r.line, why })
  examples.set(v, arr)
}

const total = rows.length
const out = {
  corpusModules: mods.size,
  corpusFiles: files.length,
  total,
  buckets: Object.fromEntries([...counts.entries()].sort((a, b) => b[1] - a[1])),
  examples: Object.fromEntries(examples),
}
if (asJson) {
  console.log(JSON.stringify(out, null, 2))
} else {
  console.log(`== erlang remote-call-module-qualified GAP classification`)
  console.log(`  corpus: ${files.length} .erl files, ${mods.size} -module declarations`)
  console.log(`  rows:   ${total}`)
  for (const [k, v] of [...counts.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${k.padEnd(28)} ${String(v).padStart(6)}  ${((v / total) * 100).toFixed(1)}%`)
    for (const e of examples.get(k) ?? []) console.log(`      ${e.tgt}  ${e.src}:${e.line}  — ${e.why}`)
  }
  const sum = [...counts.values()].reduce((a, b) => a + b, 0)
  console.log(`  sum ${sum} of ${total} -> ${sum === total ? "CLOSES" : "DOES NOT CLOSE"}`)
  process.exitCode = sum === total ? 0 : 1
}
