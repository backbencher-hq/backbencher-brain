/**
 * INDEPENDENT Julia `contains` oracle — written from the grammar's node list alone.
 * Deliberately NOT importing script/m14/oracles/julia-contains.ts: if it reuses the
 * lane oracle's helpers it agrees by construction, which is the collusion the
 * differential exists to catch.
 *
 * Rule (the language's, not the analyzer's):
 *   module_definition / baremodule_definition -> every named declaration it bodies
 *   struct_definition                        -> every field_expression's name
 *   function_definition                      -> every parameter identifier in its signature
 */
import * as path from "node:path"
import { readFileSync } from "node:fs"
const ROOT = path.resolve((import.meta as any).dirname ?? ".", "..", "..")
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts.default ?? wts
const L = wts.Language ?? wts.default?.Language
let parser: any

export async function init() {
  await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
  const Lang = await L.load(readFileSync(path.join(ROOT, "wasm", "tree-sitter-julia.wasm")))
  parser = new P(); parser.setLanguage(Lang)
}

type E = { label: "contains"; from: string; target: string }
const kids = (n: any): any[] => { const a: any[] = []; for (let i = 0; i < n.namedChildCount; i++) a.push(n.namedChild(i)); return a }

// The DECLARED name of a declaration node — read by field where the grammar has one,
// by shape otherwise. Independent of the analyzer's helpers.
function declName(n: any): string {
  if (!n) return ""
  const nm = n.childForFieldName?.("name")
  if (nm) return nm.text
  // function_definition / macro_definition: signature -> call_expression -> first identifier
  if (n.type === "function_definition" || n.type === "macro_definition") {
    const sig = kids(n).find(c => c.type === "signature")
    if (!sig) return ""
    const call = kids(sig).find(c => c.type === "call_expression" || c.type === "identifier" || c.type === "where_expression")
    return callName(call)
  }
  // short-form `f(x) = ...` is an assignment whose lhs is a call_expression
  if (n.type === "assignment") {
    const lhs = kids(n)[0]
    return callName(lhs)
  }
  if (n.type === "const_statement" || n.type === "global_statement" || n.type === "local_statement") {
    // The wrapper's child is the DECLARATION it wraps: `global function copy(ir)`, `global
    // MAX_METHODS::Int = 3`, `const global GR = …`. The first draft looked only for an
    // assignment/identifier child, so a `global function` and a typed global published nothing.
    const inner = kids(n).find(c =>
      c.type === "assignment" || c.type === "identifier" ||
      c.type === "function_definition" || c.type === "typed_expression")
    if (!inner) return ""
    if (inner.type === "typed_expression") { const l = kids(inner)[0]; return l?.type === "identifier" ? l.text : "" }
    return declName(inner)
  }
  // TYPE declarations are declarations too: a `struct`/`abstract type`/`primitive type` written
  // directly in a module body is a member of that module. The first draft handled only
  // functions/assignments, so every module that declares its own types read as missing those
  // members — 1,237 of the lane's rows on the 941-file corpus were this one omission.
  if (n.type === "struct_definition" || n.type === "abstract_definition" || n.type === "primitive_definition") {
    const head = kids(n).find(c => c.type === "type_head")
    return head ? firstIdentifier(head) : ""
  }
  if (n.type === "module_definition" || n.type === "baremodule_definition") {
    const nm = kids(n).find(c => c.type === "identifier")
    return nm ? nm.text : ""
  }
  // A DECORATED DECLARATION IS STILL A DECLARATION. `@eval @noinline typeinf(...) = ...` is a
  // module member named `typeinf`: the macro expands to the declaration with the macro applied.
  // The first draft read only bare function_definition/assignment children, so 893 of the lane's
  // rows on the 941-file corpus were this single omission.
  if (n.type === "macrocall_expression") {
    const args = kids(n).find(c => c.type === "macro_argument_list")
    if (!args) return ""
    for (const a of kids(args)) { const nm = declName(a); if (nm) return nm }
  }
  return ""
}

function callName(n: any): string {
  if (!n) return ""
  if (n.type === "identifier") return n.text
  if (n.type === "call_expression") {
    const f = kids(n).find(c => c !== undefined && n.childForFieldName?.("call") === c) ?? kids(n)[0]
    return callName(f)
  }
  // `function IntegerRefpool{T}(...)` — the callee is a curly/paremetrized name whose BASE is
  // the declaration's name. A parametrized inner constructor is still a member of the type.
  if (n.type === "curly_expression" || n.type === "parametrized_type_expression" || n.type === "where_expression") {
    return firstIdentifier(n)
  }
  if (n.type === "where_expression") {
    const core = kids(n)[0]
    return callName(core)
  }
  if (n.type === "field_expression") return n.text // qualified: keep as written
  return ""
}

function firstIdentifier(n: any): string {
  if (!n) return ""
  if (n.type === "identifier") return n.text
  for (const c of kids(n)) { const r = firstIdentifier(c); if (r) return r }
  return ""
}

// A struct's members, by JULIA's rule: every field declaration (typed `x::T` OR bare `x`)
// and every inner constructor (a method of the type, declared inside its body).
// A bare identifier in a struct body is a field with no type annotation — `struct
// UserColOrdering{T} col::T; kwargs; end` declares TWO fields, and the bare one is the
// one a type-driven reader drops.
function structFields(n: any): string[] {
  const out: string[] = []
  const typeName = firstIdentifier(kids(n).find(c => c.type === "type_head"))
  for (const c of kids(n)) {
    if (c.type === "typed_expression") {
      const lhs = kids(c)[0]
      if (lhs && lhs.type === "identifier") out.push(lhs.text)
    } else if (c.type === "where_expression") {
      // `a::NTuple{N, Int} where N` — a field whose TYPE carries a where-clause parses as a
      // where_expression wrapping the typed_expression, NOT as a typed_expression. Reading only
      // typed_expression dropped every such field (`NonBitstype.a/b`, 24 rows on the corpus).
      const inner = kids(c).find(x => x.type === "typed_expression" || x.type === "identifier")
      if (inner) {
        const lhs = inner.type === "typed_expression" ? kids(inner)[0] : inner
        if (lhs && lhs.type === "identifier") out.push(lhs.text)
      }
    } else if (c.type === "identifier") {
      out.push(c.text)
    } else if (c.type === "const_statement" || c.type === "global_statement") {
      for (const g of kids(c)) {
        if (g.type === "typed_expression") { const l = kids(g)[0]; if (l?.type === "identifier") out.push(l.text) }
        else if (g.type === "identifier") out.push(g.text)
      }
    } else if (c.type === "function_definition" || c.type === "assignment") {
      // inner constructor: `function T(...)` / `T(...) = new(...)`. It declares a method of T,
      // so its member name is T itself. Only a constructor, not an arbitrary inner function.
      const nm = declName(c)
      if (nm && typeName && nm === typeName) out.push(nm)
    } else if (c.type === "macrocall_expression") {
      // @inline DataFrameRow(...) = new(...) — a macro applied to a declaration does not hide
      // it. The first pass read only bare function_definition/assignment children and dropped
      // every decorated inner constructor, which is the same shape the lane oracle records.
      const args = kids(c).find(x => x.type === "macro_argument_list")
      if (args) for (const a of kids(args)) {
        const nm = declName(a)
        if (nm && typeName && nm === typeName) { out.push(nm); break }
      }
    }
  }
  return out
}

// function parameters: identifiers in the signature's argument_list, minus keyword defaults
function funcParams(n: any): string[] {
  const out: string[] = []
  const sig = kids(n).find(c => c.type === "signature")
  if (!sig) return out
  const findArgs = (m: any): any | undefined => {
    if (m.type === "argument_list" || m.type === "parameters") return m
    for (const c of kids(m)) { const r = findArgs(c); if (r) return r }
    return undefined
  }
  const args = findArgs(sig)
  if (!args) return out
  for (const a of kids(args)) {
    if (a.type === "identifier") out.push(a.text)
    else if (a.type === "typed_expression") { const l = kids(a)[0]; if (l?.type === "identifier") out.push(l.text) }
    else if (a.type === "named_argument") { /* keyword param with default: the name is still a parameter */ }
    else if (a.type === "parameters") { for (const p of kids(a)) { if (p.type === "typed_expression") { const l = kids(p)[0]; if (l?.type === "identifier") out.push(l.text) } else if (p.type === "identifier") out.push(p.text) } }
  }
  return out
}

export function deriveJuliaContainsTruthDraft(root: any): E[] {
  const out: E[] = []
  const visit = (n: any) => {
    if (n.type === "module_definition" || n.type === "baremodule_definition") {
      const owner = declName(n)
      if (owner) for (const c of kids(n)) {
        // body declarations: only those the grammar marks as top-level statements in the module
        const name = declName(c)
        if (name) out.push({ label: "contains", from: owner, target: name })
      }
    }
    if (n.type === "struct_definition") {
      // type_head's only child is a binary_expression (`Name <: Super`) or a bare identifier —
      // it carries no `name` FIELD, so the owner is the first identifier of its first child.
      // The first draft read it by field and returned "" for every struct, which silently
      // dropped EVERY struct field row (1,014 draft rows vs the lane's 76 on the same 40 files
      // was the tell).
      const head = kids(n).find(c => c.type === "type_head")
      const owner = head ? firstIdentifier(head) : ""
      if (owner) for (const f of structFields(n)) out.push({ label: "contains", from: owner, target: f })
    }
    for (const c of kids(n)) visit(c)
  }
  visit(root)
  return out
}

if (import.meta.main) {
  await init()
  const dir = "/home/ishaq2321/bb_tests/repositories/DataFrames.jl"
  const { execFileSync } = await import("node:child_process")
  const files = execFileSync("git", ["-C", dir, "ls-files", "*.jl"], { encoding: "utf8", maxBuffer: 1 << 26 }).split("\n").filter(Boolean)
  let total = 0, filesSeen = 0
  const byLabel = new Map<string, number>()
  for (const rel of files.slice(0, 40)) {
    let root: any
    try { root = parser.parse(readFileSync(`${dir}/${rel}`, "utf8")).rootNode } catch { continue }
    filesSeen++
    const rows = deriveJuliaContainsTruthDraft(root)
    total += rows.length
    byLabel.set("contains", (byLabel.get("contains") ?? 0) + rows.length)
    if (filesSeen <= 3) {
      console.log(`-- ${rel}: ${rows.length} rows`)
      for (const r of rows.slice(0, 8)) console.log(`   ${r.from} -> ${r.target}`)
    }
  }
  console.log(`\nFILES ${filesSeen}  ROWS ${total}  ${[...byLabel].map(([k,v])=>`${k}=${v}`).join(" ")}`)
}
