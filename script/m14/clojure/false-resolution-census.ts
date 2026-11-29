/**
 * false-resolution-census — HOW MANY "RESOLVED" ROWS ARE BOUND TO THE WRONG DECLARATION.
 *
 * THE QUESTION THE INCOMING GATE DELIBERATELY DOES NOT ANSWER. Its header says so: a PASS is
 * "resolution only. It does NOT say the edges point at the RIGHT declaration." Its own intent table
 * then reports, for this lane, **7,900 of 14,129 resolved `calls`** as `arbitraryTwin` — "the edge's
 * OWN FILE declares nothing, ANOTHER file does". That class is not a defect by itself: Clojure brings
 * names into scope from other files all the time (`(:require [clojure.string :refer [join]])`), so a
 * bare call that binds to a foreign declaration may be exactly right.
 *
 * WHAT DECIDES IT IS THE FILE'S OWN SCOPE TABLES, and this census reads them:
 *
 *   own-file     the target is declared in the edge's own file .................. CORRECT
 *   refer        the target is `:refer`/`:only`/`:rename`d from lib L and is
 *                declared in L (or a prefix of it) ............................ CORRECT
 *   member       the target is a member of a type/protocol the file declares .... CORRECT (a protocol
 *                fn is a var in the protocol's ns, and the call is to it)
 *   foreign-only nothing in the file's scope declares it; some other namespace
 *                does, and the file never refers it ........................... WRONG BINDING
 *   no-decl      no file in the project declares it ............................ UNRESOLVED
 *   collision    2+ declarations compete and none of them is in the file's scope. WRONG-BY-PICK
 *
 * `foreign-only` and `collision` are the two classes that are "resolved" to the gate and WRONG in
 * fact. The instrument prints them per type, with samples, so the list can be worked rather than
 * believed.
 *
 * IT ALSO MEASURES THE KIND QUESTION, which resolution cannot see: a `uses` row is a MEMBER read, so
 * a row that binds to a Function or a Variable declaration has bound to something that is not a
 * member at all.
 *
 * Run: BB_CORPUS_ROOT=… bun run script/m14/clojure/false-resolution-census.ts
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs"
import { dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { createHash } from "node:crypto"
import type { Node } from "web-tree-sitter"
import { getParser } from "../../../src/ast/engine"
import { RealClojureAnalyzer } from "../../../src/ast/real-clojure-analyzer"

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, "..", "..", "..")
const CORPUS = process.env.BB_CORPUS_ROOT ?? join(ROOT, "bb_tests", "repositories")
const EXTS = [".clj", ".cljc", ".cljs", ".edn"]
const CAP = 1024 * 1024
const SCORED = ["calls", "uses", "references", "instantiates", "extends", "implements", "exports", "overrides"]

const parser = await getParser("clojure" as any)
const analyzer = new RealClojureAnalyzer()

type Decl = { name: string; qname: string; ns: string; file: string; kind: string; line: number; owner: string }
type Row = {
  file: string; rel: string; type: string; source: string; target: string; line: number
  /** the file's namespace at the row */
  ns: string
  verdict: string
  detail: string
}

const walk = (dir: string, out: string[]) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === ".git" || e.name === "node_modules") continue
    const p = join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (EXTS.some((x) => e.name.toLowerCase().endsWith(x))) {
      try { if (statSync(p).size <= CAP) out.push(p) } catch { /* gone */ }
    }
  }
}

/**
 * THE FILE'S OWN REFER TABLE, READ FROM THE SOURCE.
 *
 * The analyzer's `imports[]` cannot answer this: it reports `items: ["*"]` for BOTH `(:require [x])`
 * (which refers NOTHING) and `(:refer :all)` / `(:use x)` (which refer EVERY public name). That
 * difference decides whether a bare call binding to another namespace's var is correct or wrong, so
 * this census reads the libspecs itself — a measurement instrument reading the language's directive,
 * not a second copy of the analyzer's resolver (it does not name targets; it only records which
 * namespaces the file may take BARE names from).
 */
type ReferSpec = { all: boolean; names: Set<string> }
const referSpecsOf = (root: Node): Map<string, ReferSpec> => {
  const specs = new Map<string, ReferSpec>()
  const bump = (lib: string, add?: { all?: boolean; names?: string[] }) => {
    if (!lib) return
    const cur = specs.get(lib) ?? { all: false, names: new Set<string>() }
    if (add?.all) cur.all = true
    for (const n of add?.names ?? []) cur.names.add(n)
    specs.set(lib, cur)
  }
  // `clause` is the directive the spec sits in. It decides the DEFAULT: `:use` / `:use-macros`
  // refer EVERY public name of the libspec (`(:use clojure.test)` — a bare symbol spec, no name
  // list), while `:require` refers nothing unless a name list says so. Reading the spec without its
  // clause is how the first version of this census scored every `:use` file's bare calls as wrong.
  const readSpec = (n: Node | null, clause: string) => {
    if (!n) return
    if (n.type === "quoting_lit") return readSpec(n.namedChild(0), clause)
    if (n.type === "read_cond_lit" || n.type === "splicing_read_cond_lit") {
      for (let i = 0; i < n.namedChildCount; i++) readSpec(n.namedChild(i), clause)
      return
    }
    const refersAllByClause = clause === "use" || clause === "use-macros"
    if (n.type === "sym_lit") { bump(n.text, { all: refersAllByClause }); return }
    if (n.type !== "vec_lit" && n.type !== "list_lit") return
    const head = n.namedChild(0)
    const lib = head && head.type === "sym_lit" ? head.text : ""
    if (!lib) return
    let all = refersAllByClause
    const names: string[] = []
    for (let i = 1; i < n.namedChildCount; i++) {
      const c = n.namedChild(i)
      if (!c || c.type !== "kwd_lit") continue
      const k = c.childForFieldName("name")?.text ?? ""
      if (k === "refer" || k === "only" || k === "use") {
        const v = n.namedChild(i + 1)
        if (v && v.type === "kwd_lit" && (v.childForFieldName("name")?.text ?? "") === "all") all = true
        else if (v && (v.type === "vec_lit" || v.type === "list_lit"))
          for (let j = 0; j < v.namedChildCount; j++) { const x = v.namedChild(j); if (x?.type === "sym_lit") names.push(x.text) }
      }
      if (k === "rename") {
        const v = n.namedChild(i + 1)
        if (v && v.type === "map_lit") {
          for (let j = 0; j + 1 < v.namedChildCount; j += 2) {
            const old = v.namedChild(j); const nw = v.namedChild(j + 1)
            if (old?.type === "sym_lit") names.push(old.text)
            if (nw?.type === "sym_lit") names.push(nw.text)
          }
        }
      }
      // a PREFIX list `[pre.a [sub :as s]]` — the nested spec's lib is `pre.a.sub`
      if (v_isPrefix(n, i)) {
        const v = n.namedChild(i + 1)
        if (v && (v.type === "vec_lit" || v.type === "list_lit")) {
          const sn = v.namedChild(0)
          if (sn && sn.type === "sym_lit") readSpecPrefixed(lib, sn.text, v, clause)
        }
      }
    }
    bump(lib, { all, names })
  }
  const v_isPrefix = (n: Node, i: number): boolean => {
    const c = n.namedChild(i)
    if (!c || c.type !== "sym_lit") return false
    const v = n.namedChild(i + 1)
    return !!v && (v.type === "vec_lit" || v.type === "list_lit")
  }
  const readSpecPrefixed = (pre: string, sub: string, spec: Node, clause: string) => {
    const full = `${pre}.${sub}`
    let all = clause === "use" || clause === "use-macros"
    const names: string[] = []
    for (let i = 1; i < spec.namedChildCount; i++) {
      const c = spec.namedChild(i)
      if (!c || c.type !== "kwd_lit") continue
      const k = c.childForFieldName("name")?.text ?? ""
      if (k === "refer" || k === "only") {
        const v = spec.namedChild(i + 1)
        if (v && v.type === "kwd_lit" && (v.childForFieldName("name")?.text ?? "") === "all") all = true
        else if (v && (v.type === "vec_lit" || v.type === "list_lit"))
          for (let j = 0; j < v.namedChildCount; j++) { const x = v.namedChild(j); if (x?.type === "sym_lit") names.push(x.text) }
      }
    }
    bump(full, { all, names })
  }
  const visit = (n: Node) => {
    if (n.type === "list_lit" || n.type === "vec_lit") {
      const h = n.namedChild(0)
      const hn = h && h.type === "sym_lit" ? h.text : ""
      if (hn === "ns") {
        for (let i = 1; i < n.namedChildCount; i++) {
          const clauseNode = n.namedChild(i)
          if (!clauseNode || clauseNode.type !== "list_lit") continue
          const kh = clauseNode.namedChild(0)
          if (!kh || kh.type !== "kwd_lit") continue
          const k = kh.childForFieldName("name")?.text ?? ""
          if (k !== "require" && k !== "use" && k !== "require-macros" && k !== "use-macros" && k !== "import") continue
          for (let j = 1; j < clauseNode.namedChildCount; j++) readSpec(clauseNode.namedChild(j), k)
        }
      } else if (hn === "require" || hn === "use" || hn === "require-macros" || hn === "use-macros") {
        for (let j = 1; j < n.namedChildCount; j++) readSpec(n.namedChild(j), hn)
      }
    }
    for (let i = 0; i < n.namedChildCount; i++) { const c = n.namedChild(i); if (c) visit(c) }
  }
  visit(root)
  return specs
}

type FileInfo = {
  file: string; rel: string; ns: string
  /** var name -> the libspec namespaces it may come from (`:refer`/`:only`/`:rename` targets) */
  refers: Map<string, Set<string>>
  /** libspec namespace -> whether it brings ALL public names into scope (`:refer :all`, `:use`) */
  referAll: Map<string, boolean>
  /** every namespace the file requires/imports (bare libspecs included) */
  libs: Set<string>
  /** the file's own declared names, and names its protocols/types declare */
  own: Set<string>
  kinds: Map<string, string[]>
  rows: Array<{ type: string; source: string; target: string; line: number; md: any }>
}

const repoFiles: Record<string, string[]> = {}
const infos = new Map<string, FileInfo>()
const declsByRepo: Record<string, Map<string, Decl[]>> = {}

for (const repo of readdirSync(CORPUS).sort()) {
  const dir = join(CORPUS, repo)
  let isDir = false
  try { isDir = statSync(dir).isDirectory() } catch { isDir = false }
  if (!isDir) continue
  const files: string[] = []
  walk(dir, files)
  if (files.length === 0) continue
  repoFiles[repo] = files
}

for (const [repo, files] of Object.entries(repoFiles)) {
  const decls = new Map<string, Decl[]>()
  const add = (d: Decl) => {
    const cur = decls.get(d.name)
    if (cur) cur.push(d); else decls.set(d.name, [d])
  }
  for (const f of files) {
    let content = ""
    try { content = readFileSync(f, "utf8") } catch { continue }
    const tree = parser.parse(content)
    if (!tree) continue
    let res: any
    try { res = analyzer.analyze(tree.rootNode as any, content, f) } catch { tree.delete?.(); continue }

    const symbols: any[] = res.symbols ?? []
    const nsSym = symbols.find((s) => s.kind === "module")
    const ns = String(nsSym?.name ?? "")

    // THE SCOPE TABLES the analyzer published: `imports` entries are {module, items} where `items`
    // is the `:refer` name list when the libspec has one, the alias when it has an alias, or ["*"].
    const refers = new Map<string, Set<string>>()
    const referAll = new Map<string, boolean>()
    const libs = new Set<string>()
    const specs = referSpecsOf(tree.rootNode)
    for (const [lib, sp] of specs) {
      libs.add(lib)
      referAll.set(lib, sp.all)
      for (const n of sp.names) {
        const set = refers.get(n) ?? new Set<string>()
        set.add(lib)
        refers.set(n, set)
      }
    }
    for (const im of res.imports ?? []) {
      const mod = String(im?.module ?? "")
      if (!mod) continue
      libs.add(mod)
      const items: string[] = (im?.items ?? []).map((x: any) => String(x))
      if (items.length === 1 && items[0] === "*") continue
      for (const it of items) {
        if (!it || it === mod) continue
        const set = refers.get(it) ?? new Set<string>()
        set.add(mod)
        refers.set(it, set)
      }
    }

    const own = new Set<string>()
    const kinds = new Map<string, string[]>()
    for (const s of symbols) {
      const n = String(s.name)
      own.add(n)
      const k = String(s.kind)
      const arr = kinds.get(n) ?? []
      arr.push(k)
      kinds.set(n, arr)
      add({ name: n, qname: String(s.qualifiedName ?? ""), ns, file: f, kind: k, line: Number(s.range?.startLine ?? s.line ?? 1), owner: String(s.ownerName ?? "") })
      // a member is reachable by its simple name in the file that declares it
      if (s.ownerName) own.add(n)
    }

    tree.delete?.()
    infos.set(f, {
      file: f, rel: relative(CORPUS, f), ns, refers, referAll, libs, own, kinds,
      rows: (res.relationships ?? []).map((r: any) => ({ type: String(r.type), source: String(r.source ?? ""), target: String(r.target ?? ""), line: Number(r.line_number ?? 0), md: r.metadata ?? {} })),
    })
  }
  declsByRepo[repo] = decls
}

const repoOf = (f: string): string => relative(CORPUS, f).split("/")[0] ?? ""
const rowsOut: Row[] = []
const perType: Record<string, Record<string, number>> = {}
const samples: Record<string, string[]> = {}

const bump = (t: string, v: string) => {
  const bt = perType[t] ?? (perType[t] = {})
  bt[v] = (bt[v] ?? 0) + 1
}
const sample = (t: string, v: string, s: string) => {
  const k = `${t}/${v}`
  const arr = samples[k] ?? (samples[k] = [])
  if (arr.length < 10) arr.push(s)
}

/** the file's own namespace, plus every namespace it declares a symbol IN (a member's owner) */
const scopesOf = (fi: FileInfo): Set<string> => {
  const out = new Set<string>()
  if (fi.ns) out.add(fi.ns)
  for (const d of declsByRepo[repoOf(fi.file)]?.get("") ?? []) void d
  return out
}

for (const fi of infos.values()) {
  const repo = repoOf(fi.file)
  const decls = declsByRepo[repo]
  if (!decls) continue
  const ownNs = fi.ns
  for (const r of fi.rows) {
    if (!SCORED.includes(r.type)) continue
    const tgt = r.target
    // a QUALIFIED target is the analyzer's own claim about its namespace; the gate joins it directly
    // and this census does not re-litigate it (the qualified channel measures 703 rows resolving).
    // THE BINDING CHANNEL: a target spelled `<caller>\0<name>` is a call to a LOCAL binding, which
    // is the family's own representation (BINDING_SEP). It is not a var, it is not wrong, and it must
    // not be counted as a missing declaration.
    if (tgt.includes("\u0000")) { bump(r.type, "binding"); continue }
    // CLJ-D87: the row DECLARES that its receiver's type is unwritten, so the fleet's owner channel
    // declines it and production leaves it NULL. It is not a wrong binding — it is a refused one, and
    // counting it as wrong would double-charge the same evidence.
    if (r.md?.ownerAbsent === true) { bump(r.type, "owner-declined"); continue }
    const bare = tgt.length > 0 && !tgt.includes("/") && !tgt.includes(".")
    if (!bare) { bump(r.type, "qualified-or-shaped"); continue }

    const cands = decls.get(tgt) ?? []
    let verdict = ""
    let detail = ""
    if (cands.some((d) => d.file === fi.file)) { verdict = "own-file"; detail = "" }
    // THE SAME NAMESPACE IN ANOTHER FILE IS CORRECT, and this is not a small correction: Clojure
    // namespaces routinely span several files (`clojure.pprint` is `pprint.clj` + `cl_format.clj` +
    // …, and `genclass.clj` opens with `(in-ns 'clojure.core)` so it IS clojure.core). A bare call to
    // a sibling file's var in the same namespace is exactly what production's qualified join
    // (`<fileNs>/<target>`) resolves, and the first version of this census scored those as wrong —
    // the largest false-positive class it had.
    else if (cands.some((d) => d.ns === fi.ns && fi.ns !== "")) { verdict = "same-namespace"; detail = cands.find((d) => d.ns === fi.ns)!.qname }
    else if (cands.length === 0) { verdict = "no-decl"; detail = "" }
    else {
      // REFER: the name is brought in from a libspec, and some candidate is declared in that lib's
      // namespace (or a namespace under it).
      const from = new Set<string>(fi.refers.get(tgt) ?? [])
      // `(:refer :all)` / `(:use lib)` bring EVERY public name of the libspec into scope: a bare call
      // that binds there is correct, and the analyzer's `items: ["*"]` cannot distinguish this from a
      // plain require — which is why the census reads the directive itself.
      for (const [lib, all] of fi.referAll) if (all) from.add(lib)
      const referredHit = cands.find((d) => {
        for (const lib of from) if (d.ns === lib || d.qname.startsWith(lib + "/") || d.ns.startsWith(lib + ".")) return true
        return false
      })
      if (referredHit) { verdict = "refer"; detail = `${referredHit.qname}` }
      else {
        // a PROTOCOL/type member: the candidate's owner is a type this file declares
        const memberHit = cands.find((d) => d.owner && fi.own.has(d.owner.slice(d.owner.lastIndexOf(".") + 1)))
        if (memberHit) { verdict = "member"; detail = `${memberHit.qname}` }
        else {
          const inRequired = cands.filter((d) => fi.libs.has(d.ns))
          if (inRequired.length > 0) { verdict = "required-ns-unreferred"; detail = inRequired.map((d) => d.qname).join(",") }
          else if (cands.length > 1) { verdict = "collision"; detail = cands.slice(0, 4).map((d) => `${d.qname}@${d.file.split("repositories/")[1]}:${d.line}`).join(" ") }
          else { verdict = "foreign-only"; detail = `${cands[0]!.qname}@${cands[0]!.file.split("repositories/")[1]}:${cands[0]!.line}` }
        }
      }
    }
    bump(r.type, verdict)
    sample(r.type, verdict, `${fi.rel}:${r.line} ${r.type} ${r.source} -> ${tgt} ${detail ? "[" + detail + "]" : ""}`)
    rowsOut.push({ file: fi.file, rel: fi.rel, type: r.type, source: r.source, target: tgt, line: r.line, ns: ownNs, verdict, detail })
  }
}

// ── THE KIND QUESTION: a `uses` row is a MEMBER read; binding it to a Function is a wrong KIND ──
const usesKind: Record<string, number> = {}
for (const row of rowsOut) {
  if (row.type !== "uses" || row.verdict === "no-decl") continue
  const fi = infos.get(row.file)!
  const kinds = (declsByRepo[repoOf(row.file)]?.get(row.target) ?? []).flatMap((d) => fi.kinds.get(d.name) ?? [])
  const k = kinds[0] ?? "?"
  usesKind[k] = (usesKind[k] ?? 0) + 1
}

// ── CROSS-LANGUAGE: class-grain targets vs the non-Clojure sources in the SAME repo ─────────────
const otherLang = new Map<string, Set<string>>()   // repo -> fully-qualified class identities
for (const repo of Object.keys(repoFiles)) {
  const set = new Set<string>()
  const dir = join(CORPUS, repo)
  const scan = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name === ".git" || e.name === "node_modules") continue
      const p = join(d, e.name)
      if (e.isDirectory()) { scan(p); continue }
      const low = e.name.toLowerCase()
      if (!(low.endsWith(".java") || low.endsWith(".kt") || low.endsWith(".scala") || low.endsWith(".js"))) continue
      let txt = ""
      try { if (statSync(p).size > CAP * 4) continue; txt = readFileSync(p, "utf8") } catch { continue }
      const pkg = /^\s*package\s+([A-Za-z0-9_.]+)/m.exec(txt)?.[1] ?? ""
      const cls = e.name.replace(/\.(java|kt|scala|js)$/i, "")
      if (pkg) set.add(`${pkg}.${cls}`)
      set.add(cls)
      for (const m of txt.matchAll(/(?:class|interface|record|object|trait)\s+([A-Za-z0-9_]+)/g)) {
        if (pkg) set.add(`${pkg}.${m[1]}`)
      }
    }
  }
  try { scan(dir) } catch { /* unreadable repo */ }
  if (set.size > 0) otherLang.set(repo, set)
}
let crossReachable = 0
const crossSamples: string[] = []
for (const row of rowsOut) {
  const t = row.target
  const last = t.slice(t.lastIndexOf(".") + 1)
  if (!/^[A-Z]/.test(last)) continue
  const set = otherLang.get(repoOf(row.file))
  if (!set) continue
  if (set.has(t) || set.has(last)) {
    crossReachable++
    if (crossSamples.length < 12) crossSamples.push(`${row.rel}:${row.line} ${row.type} -> ${t}`)
  }
}

const digest = createHash("sha256").update(readFileSync(join(ROOT, "src/ast/real-clojure-analyzer.ts"))).digest("hex")
const table: Record<string, Record<string, number>> = {}
for (const t of Object.keys(perType).sort()) {
  const bt = perType[t]!
  const keys = ["own-file", "same-namespace", "refer", "member", "binding", "owner-declined", "required-ns-unreferred", "foreign-only", "collision", "no-decl", "qualified-or-shaped"]
  table[t] = Object.fromEntries(keys.map((k) => [k, bt[k] ?? 0]))
  table[t]!["WRONG"] = (bt["foreign-only"] ?? 0) + (bt["collision"] ?? 0) + (bt["required-ns-unreferred"] ?? 0)
}
const totalWrong = Object.values(table).reduce((a, r) => a + (r["WRONG"] ?? 0), 0)

const out = {
  generatedFrom: { analyzerSha256: digest, corpusRoot: CORPUS, extensions: EXTS },
  population: { files: infos.size, repos: Object.keys(repoFiles).length },
  rule: {
    "own-file": "the target is declared in the edge's own file",
    "binding": "the target is spelled <caller>\0<name>: a call to a LOCAL binding (the family's channel)",
    "owner-declined": "CLJ-D87: the row carries ownerAbsent, so the owner channel DECLINES it and production leaves it NULL — a refused binding, not a wrong one",
    "same-namespace": "the target is declared in the SAME NAMESPACE, in another file (the qualified join's own answer)",
    refer: "the target is :refer/:only/:rename'd and declared in the libspec's namespace",
    member: "the target is a member of a type this file declares",
    "required-ns-unreferred": "the target is declared in a namespace the file REQUIRES but never refers — a bare name cannot bind there in Clojure",
    "foreign-only": "nothing in the file's scope declares it; one foreign declaration does",
    collision: "2+ declarations compete and none is in the file's scope",
    "no-decl": "no declaration in the project",
    "qualified-or-shaped": "the target carries a namespace, a dot, or a class shape — the qualified channel's business",
  },
  perType: table,
  wrongTotal: totalWrong,
  usesBoundKind: usesKind,
  crossLanguage: {
    otherLanguageClassesFound: Object.fromEntries([...otherLang].map(([k, v]) => [k, v.size])),
    classTargetsReachable: crossReachable,
    samples: crossSamples,
  },
  samples,
}
const outPath = join(ROOT, "validation/m14/measurements/clojure-false-resolution-census.json")
writeFileSync(outPath, JSON.stringify(out, null, 2) + "\n")

console.log(`false-resolution census · ${infos.size} files · ${Object.keys(repoFiles).length} repos · analyzer ${digest.slice(0, 12)}`)
console.log("")
const cols = ["own-file", "same-ns", "refer", "member", "binding", "declined", "required-ns-unreferred", "foreign-only", "collision", "no-decl", "qualified-or-shaped", "WRONG"]
console.log("type".padEnd(13) + cols.map((c) => c.padStart(12)).join(""))
for (const [t, r] of Object.entries(table)) {
  console.log(t.padEnd(13) + cols.map((c) => String(r[c === "same-ns" ? "same-namespace" : c === "declined" ? "owner-declined" : c] ?? 0).padStart(12)).join(""))
}
console.log("")
console.log(`ROWS BOUND TO THE WRONG DECLARATION (foreign-only + collision + unreferred-required): ${totalWrong}`)
console.log(`uses bound by KIND: ${JSON.stringify(usesKind)}`)
console.log(`cross-language: ${crossReachable} class-shaped targets name a class a NON-Clojure file in the same repo declares`)
console.log(`JSON: ${relative(ROOT, outPath)}`)
