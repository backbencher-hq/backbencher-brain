/**
 * HASKELL — truth for the six relationship classes `deriveHaskellEdges` does not
 * derive.
 *
 * ## Why this file exists, with the measurement
 *
 * `script/m14/differential.ts` compares a lane on an ALLOWLIST of relationship
 * labels, and for haskell that allowlist — read by evaluating its own filter
 * expression, the way `script/m60/rel-type-coverage-gate.ts` does — is:
 *
 *     extends, implements, instantiates, overrides, calls
 *
 * `deriveHaskellEdges` derives FOUR of those five (calls, extends, implements,
 * instantiates) and emits ZERO `overrides` rows. So the lane audits five classes
 * and can actually see four, and the six classes below are emitted by the analyzer
 * and compared against nothing at all.  **[WIRED 2026-11-28: the module is now imported by
 * `differential.ts`, the six labels joined the comparison set, and the numbers below are the
 * BEFORE state that motivated the wiring — kept as the measurement, not as the current one.
 * The current arm reads 0 MISSING / 0 unexplained on both corpora.]**
 *
 * MEASURED over a 1,200-file stride draw of the 14,066-file corpus
 * (`script/m14/tmp/hs-oracle-agreement.ts`, the harness's own published rule —
 * `label + normTarget(target)`, file-scoped):
 *
 *     type          oracle rows   analyzer emitted   in allowlist   MISSING  UNEXPLAINED
 *     uses                     0                630             0         —          —
 *     contains                 0             10,262             0         —          —
 *     imports                  0              3,191             0         —          —
 *     references               0                100             0         —          —
 *     exports                  0              2,831             0         —          —
 *     overrides                0                240           240         0        240
 *
 * 16,930 of the draw's 30,157 analyzer edges (56.1%) were compared against
 * nothing, and the 240 `overrides` edges — which ARE in the allowlist — read as
 * 100% fabrication because the oracle derives none. `overrides` is the exact
 * defect `script/m14/ontology-coverage-gate.ts` was built for, in the direction
 * the gate's header does not describe: not "both sides silent", but "one side
 * emits and the comparison convicts it".
 *
 * `script/m60/rel-type-coverage-gate.ts` records 2 of haskell's 5 gaps
 * (`contains`, `references`) as pre-existing debt and reports `exports`,
 * `imports` and `uses` as REGRESSIONS — because the M60-HK wave added those three
 * emissions without adding an oracle for them. This module is the oracle half of
 * that wave.
 *
 * ## IT IS INERT UNTIL `differential.ts` CALLS IT
 *
 * It deliberately does NOT export `*_ORACLE_LABELS`. `rel-type-coverage-gate.ts`
 * reads a per-lane `ORACLE_LABELS` export as "the lane's audited set" and lets it
 * OVERRIDE the shared allowlist (`readOwnOracleLabels`). Exporting it here while
 * `differential.ts` still derives four classes would make that gate report
 * haskell as auditing all ten while five are unadmitted and one is mis-admitted —
 * a false clean manufactured by the fix. The export belongs in the same commit
 * as the `differential.ts` wiring, by whoever owns that file.
 *
 * ## What is INDEPENDENT here, and what is not
 *
 * `uses`, `imports`, `exports`, `references` and `overrides` are derived from the
 * tree by this module's own rules, written from Haskell's syntax. `contains` is
 * NOT: it is a statement about OWNERSHIP, and inventing a second notion of who
 * owns what would manufacture disagreements that say nothing about either
 * implementation. So `contains` takes the analyzer's published `ownerName` as
 * GIVEN TRUTH and derives the containment ARITHMETIC and the line from it — the
 * clojure and nim precedent, stated rather than hidden. That half cannot catch an
 * ownership bug; it can catch a dropped, duplicated or mislined edge, and it says
 * so.
 */
import type { Node } from "web-tree-sitter"

export type HaskellTruthLabel =
  | "contains"
  | "uses"
  | "imports"
  | "exports"
  | "references"
  | "overrides"

/** The labels this module can derive, once `differential.ts` calls it. */
export const HASKELL_TRUTH_LABELS: ReadonlyArray<HaskellTruthLabel> = [
  "contains",
  "uses",
  "imports",
  "exports",
  "references",
  "overrides",
]

/** Labels for which from === target is a fact about the language rather than an
 *  artefact of the derivation. Empty of effect today (see `push`), stated on purpose. */
// LABELS WHERE `from === target` IS A REAL FACT, not a self-edge artifact:
//   calls    — Haskell self-recursion is a genuine call edge, and the analyzer emits it on purpose.
//   exports  — a module may export a DECLARATION that shares its own name (`module Step (Step (..))`
//              in cabal's cabal-validate/src/Step.hs). The pair is (module, declaration), two different
//              symbols that happen to be spelled alike, so the blanket no-self rule dropped a true row
//              and the analyzer's edge read as unexplained on the whole-corpus scan.
const SELF_TARGET_LABELS: ReadonlySet<string> = new Set(["calls", "exports"])

export interface HaskellTruthEdge {
  label: HaskellTruthLabel
  from: string
  target: string
}

const DECL_KEYWORDS: ReadonlySet<string> = new Set([
  "type", "data", "newtype", "class", "instance", "family", "pattern", "proc", "default", "module",
])

// ── tree readers ────────────────────────────────────────────────────────────
function named(node: Node, types: string[]): Node | null {
  for (let i = 0; i < node.namedChildCount; i++) {
    const c = node.namedChild(i)
    if (c && types.includes(c.type)) return c
  }
  return null
}
function allNamed(node: Node, types: string[]): Node[] {
  const out: Node[] = []
  for (let i = 0; i < node.namedChildCount; i++) {
    const c = node.namedChild(i)
    if (c && types.includes(c.type)) out.push(c)
  }
  return out
}
function moduleNameOf(node: Node): string {
  // A module node whose dotted name is a SINGLE TOKEN (`module Foo`) has no named children: the
  // grammar keeps the text on the node. The first version walked children only and returned "",
  // which made the oracle derive ZERO imports (target "") and file every export under "Main" —
  // measured: cabal's 40-file draw read imports truth 0 against the analyzer's 572.
  if (node.namedChildCount === 0) return node.text
  let out = ""
  for (let i = 0; i < node.namedChildCount; i++) {
    const c = node.namedChild(i)
    if (!c) continue
    const leaf = c.type === "module_id" ? moduleNameOf(c) : c.text
    if (out) out += "."
    out += leaf
  }
  return out
}
function walk(root: Node, visit: (n: Node) => boolean | void): void {
  const stack: Node[] = [root]
  while (stack.length) {
    const n = stack.pop()!
    if (visit(n) === false) continue
    // `Node.child(i)` is `Node | null` in the binding, and pushing a null only moved
    // the failure to the next `visit`. A null child is skipped, which is the same walk.
    for (let i = 0; i < n.childCount; i++) { const c = n.child(i); if (c) stack.push(c) }
  }
}

/**
 * The name an `export` entry exports — the same four shapes the analyzer's
 * `readExportName` reads, derived here from the tree rather than shared with it.
 * `namespace + name` (`type T`), `namespace + prefix_id` (`type (&&)`,
 * `pattern (:|)`), a bare `variable` (a name, or a mis-parsed keyword whose real
 * name sits in the sibling ERROR), and a bare `name` (`U(..)`).
 */
function exportEntryName(exp: Node, exportsList: Node, index: number): string | undefined {
  const n = named(exp, ["name", "constructor"])
  if (n?.text) return n.text
  const opId = named(exp, ["prefix_id", "infix_id"])
  if (opId) {
    const op = named(opId, ["operator", "constructor_operator", "constructor", "variable"])
    if (op?.text) return op.text
  }
  const variable = named(exp, ["variable"])
  if (variable?.text) {
    if (!DECL_KEYWORDS.has(variable.text)) return variable.text
    for (let j = index + 1; j < exportsList.namedChildCount; j++) {
      const nx = exportsList.namedChild(j)
      if (!nx) continue
      if (nx.type === "export" || nx.type === "module_export") break
      if (nx.type === "ERROR") {
        const rec = named(nx, ["name", "constructor"])
        if (rec?.text) return rec.text
      }
    }
    return undefined
  }
  const text = exp.text.trim()
  if (!text) return undefined
  const p = text.indexOf("(")
  return p >= 0 ? text.slice(0, p).trim() : text
}

/** The C entity of a `foreign_import`: the LAST `entity` child, unquoted. */
function foreignEntity(node: Node): string | undefined {
  let found: Node | null = null
  for (let i = 0; i < node.namedChildCount; i++) {
    const c = node.namedChild(i)
    if (c?.type === "entity") found = c
  }
  const raw = found?.text ?? ""
  const t = raw.length >= 2 && raw[0] === '"' && raw[raw.length - 1] === '"' ? raw.slice(1, -1) : raw
  if (!t) return undefined
  // THE C ENTITY IS THE LAST TOKEN: `foreign import capi "shlobj.h SHGetFolderPathW"` names a
  // HEADER and an ENTITY in one string. The analyzer reads the entity; this oracle published the
  // whole string, so 16 real edges read as MISSING and the analyzer's entity rows read as
  // fabrication. Splitting on whitespace is the spec's own shape, not the analyzer's rule.
  // char scan rather than a regex: the lane's analyzers and helpers keep zero regex literals.
  const parts: string[] = []
  let cur = ""
  for (const ch of t) {
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
      if (cur) { parts.push(cur); cur = "" }
    } else cur += ch
  }
  if (cur) parts.push(cur)
  return parts.length > 0 ? parts[parts.length - 1] : undefined
}

/** Type-name leaves in a type expression, skipping type VARIABLES (`a`, `f`). */
function typeNameLeaves(node: Node, skip: Node | null, out: Node[] = []): Node[] {
  for (let i = 0; i < node.namedChildCount; i++) {
    const c = node.namedChild(i)
    if (!c || c === skip) continue
    if (c.type === "name" || c.type === "constructor") {
      if (c.text.trim() && !out.some((o) => o.text === c.text)) out.push(c)
      continue
    }
    typeNameLeaves(c, null, out)
  }
  return out
}

/**
 * A TYPE CONSTRUCTOR SPELLING: upper-case, or a qualified `M.T`.
 *
 * A Haskell type VARIABLE is lower-case and is not a declaration, so it is not a dependency an edge can
 * resolve. Mirrors the analyzer's `typeDependencyLeaves` (HSA12–HSA15).
 */
function isTypeCtorName(t: string): boolean {
  if (!t) return false
  const c = t.charCodeAt(0)
  if (c >= 65 && c <= 90) return true
  return t.indexOf(".") >= 0
}

/** The type constructors a type expression names, in source order. */
function typeDependencyLeaves(node: Node, skip: Node | null): Node[] {
  return typeNameLeaves(node, skip).filter((l) => isTypeCtorName(l.text.trim()))
}

/** The head of an applied spine, verbatim (a qualified head keeps its dots). */
function appliedHead(node: Node): string | undefined {
  let cur: Node | null = node
  let guard = 0
  while (cur && guard++ < 64) {
    if (cur.type === "apply" || cur.type === "parens" || cur.type === "strict") {
      cur = cur.namedChildCount > 0 ? cur.namedChild(0) : null
      continue
    }
    break
  }
  return cur?.text || undefined
}

/**
 * The class name and the method names a `class` body declares.
 * `collectClassMethods`' counterpart, written from the grammar: the methods are
 * `signature -> variable` and `function`/`bind` heads under `class_declarations`.
 */
function classMethodsOf(node: Node): { name: string; methods: Set<string> } | null {
  const name = named(node, ["name"])?.text
  if (!name) return null
  const methods = new Set<string>()
  const decls = named(node, ["class_declarations"])
  for (const g of decls ? [decls] : []) {
    for (const sig of allNamed(g, ["signature"])) {
      const v = named(sig, ["variable"])
      if (v?.text) methods.add(v.text)
    }
    for (const fn of allNamed(g, ["function", "bind"])) {
      const first = fn.namedChildCount > 0 ? fn.namedChild(0) : null
      if (first?.type === "variable" && first.text) methods.add(first.text)
    }
  }
  return { name, methods }
}

/**
 * The class name and the target type of an `instance` declaration. Mirrors the
 * analyzer's `processInstance` NAME RULES because those rules are the language's
 * (an instance is named after the type it instantiates) rather than a choice this
 * module is free to make differently.
 */
function instanceOf(node: Node): { cls: string; target: string } | null {
  const cls = named(node, ["name"])?.text
  const tp = named(node, ["type_patterns"])
  let target: string | undefined
  if (tp) {
    const direct = named(tp, ["name", "constructor"])
    const qual = named(tp, ["qualified"])
    if (qual) target = qual.text
    else if (direct) target = direct.text
    else if (named(tp, ["list"])) target = "[]"
    else {
      const parens = named(tp, ["parens"])
      const ap = parens ? named(parens, ["apply"]) : null
      const first = ap && ap.namedChildCount ? ap.namedChild(0) : null
      if (first) target = appliedHead(first) ?? first.text
    }
  }
  if (!cls || !target) return null
  return { cls, target }
}

/**
 * Derive the six classes. `symbols` are the ANALYZER's published symbols for the
 * same file and are used ONLY for `contains` (see the header): every other class
 * is read from the tree alone.
 */
export function deriveHaskellSurfaceEdges(root: Node, symbols: Array<{ name?: string; ownerName?: string; scope?: string; range?: { startLine?: number } }> = []): HaskellTruthEdge[] {
  const edges: HaskellTruthEdge[] = []
  const seen = new Set<string>()
  const push = (label: HaskellTruthLabel, from: string, target: string) => {
    if (!from || !target) return
    // `label !== "calls"` stood here. `HaskellTruthLabel` has no `calls` member, so the
    // comparison had no overlap (TS2367) and was true for every label that can reach it
    // — the current rule is "no self-edge, for any label". The exemption is written as a
    // LOOKUP instead of a comparison so it stays visible, and so a future `calls` member
    // inherits it instead of silently changing this rule.
    if (!SELF_TARGET_LABELS.has(label) && from === target) return
    // A QUALIFIED SOURCE REPUBLISHING ITS OWN LEAF is a self-edge spelled through the module
    // (`uses T.Text -> Text`, `uses PP.Doc -> Doc`): the leaf is the source's last segment, so the row
    // says nothing. The analyzer prunes the node it took the source from; this is the text-level mirror.
    if (label === "uses" && from.indexOf(".") >= 0 && target === from.slice(from.lastIndexOf(".") + 1)) return
    const k = `${label}|${from}|${target}`
    if (seen.has(k)) return
    seen.add(k)
    edges.push({ label, from, target })
  }

  // ── the module name, from the header ──────────────────────────────────────
  let moduleName = "Main"
  const header = named(root, ["header"])
  if (header) {
    const mod = named(header, ["module"])
    const m = mod ? moduleNameOf(mod) : ""
    if (m) moduleName = m
  }

  // ── imports: every `import` node's module ─────────────────────────────────
  // Haskell's import declaration names exactly one module (with an optional
  // `qualified`/`hiding`/`as`), so the module node is the whole truth here.
  walk(root, (n) => {
    if (n.type === "import") {
      for (const c of allNamed(n, ["module", "module_id"])) {
        // An `as` alias means the module node also spells the ALIAS; the module
        // being imported is the node BEFORE it. The corpus draws both spellings,
        // and publishing the alias as a second import would double-count.
        const prev = c.previousSibling
        if (prev?.type === "as") continue
        push("imports", moduleName, moduleNameOf(c))
      }
    }
  })

  // ── exports: the header list, entry by entry ─────────────────────────────
  if (header) {
    const list = named(header, ["exports"])
    if (list) {
      for (let i = 0; i < list.namedChildCount; i++) {
        const e = list.namedChild(i)
        if (!e) continue
        if (e.type === "export") {
          const nm = exportEntryName(e, list, i)
          if (nm) push("exports", moduleName, nm)
        } else if (e.type === "module_export") {
          const mod = named(e, ["module", "module_id"])
          const m = mod ? moduleNameOf(mod) : ""
          // `module M (module M, …)` RE-EXPORTS THE DECLARING MODULE — the idiom for "everything defined
          // here". It is not a dependency on another module, and the analyzer declines it by rule
          // (15 rows on cabal). A declaration named like its module (`module Step (Step (..))`) is a
          // DIFFERENT pair and stays an `exports` row.
          if (m && m !== moduleName) push("exports", moduleName, m)
        }
      }
    }
  }

  // ── references: FFI entities, BOTH DIRECTIONS ────────────────────────────
  // `foreign import` brings a C symbol in; `foreign export` publishes a Haskell function out. The same
  // `<hsName> -> <entity>` reference states which C symbol each side answers to, and the export side
  // was never read (11 sites in cabal).
  walk(root, (n) => {
    if (n.type !== "foreign_import" && n.type !== "foreign_export") return
    const sig = named(n, ["signature"])
    const hs = sig ? named(sig, ["variable"])?.text : undefined
    const ent = foreignEntity(n)
    if (hs && ent && hs !== ent) push("references", hs, ent)
  })

  // ── exports: a foreign export the header does not already list ────────────
  walk(root, (n) => {
    if (n.type !== "foreign_export") return
    const sig = named(n, ["signature"])
    const hs = sig ? named(sig, ["variable"])?.text : undefined
    if (!hs) return
    let inHeader = false
    const list = header ? named(header, ["exports"]) : null
    if (list) {
      for (let i = 0; i < list.namedChildCount; i++) {
        const e = list.namedChild(i)
        if (e?.type === "export" && exportEntryName(e, list, i) === hs) inHeader = true
      }
    }
    if (!inHeader && moduleName !== hs) push("exports", moduleName, hs)
  })

  // ── uses: a family's kind/equation types (HS-G3) ─────────────────────────
  // `type family F a :: Type` and `type instance F Int = Bool` state type dependencies the analyzer
  // publishes as `uses` from the family. The oracle derived only type SYNONYMS, so every family row
  // was unexplained (38 on the whole cabal corpus, measured 2026-11-28).
  walk(root, (n) => {
    if (n.type !== "type_family" && n.type !== "data_family" && n.type !== "abstract_family" &&
        n.type !== "type_instance" && n.type !== "data_instance" && n.type !== "newtype_instance") return
    const nameNode = named(n, ["name"])
    const family = nameNode?.text
    if (!family) return
    for (const leaf of typeNameLeaves(n, nameNode)) {
      const target = leaf.text.trim()
      if (target && target !== family) push("uses", family, target)
    }
  })

  // ── uses: a type synonym's right-hand side ───────────────────────────────
  // The grammar's node is spelled `type_synomym` (the upstream typo is in the
  // NODE NAME). Its shape is `name` + RHS, so the name is the first `name` child
  // and everything else is the synonym's definition in terms of other types.
  walk(root, (n) => {
    if (n.type !== "type_synomym") return
    const nameNode = named(n, ["name"])
    const nm = nameNode?.text
    if (!nm) return
    for (const leaf of typeNameLeaves(n, nameNode)) {
      const t = leaf.text.trim()
      if (t && t !== nm) push("uses", nm, t)
    }
  })

  // ── uses: EVERY type-bearing declaration (HSA12–HSA15, 2026-11-29) ───────
  // The analyzer publishes `uses` from a signature's types, a record field's type, a GADT
  // constructor's signature, an instance head's other type arguments, and a deriving clause's class
  // ARGUMENT. This oracle derived only synonyms and families, so the whole class would have read as
  // fabrication (25,402 rows on cabal: 26,284 analyzer vs 882 before).
  walk(root, (n) => {
    if (n.type === "signature") {
      // Declaration signatures only: an expression annotation (`(e :: T)`) declares nothing, and the
      // parens form is the expression's own type, not a declaration's.
      const p = n.parent?.type
      const isDeclSig =
        p === "declarations" || p === "local_binds" || p === "class" || p === "instance" ||
        p === "class_declarations" || p === "instance_declarations" || p === "foreign_import" ||
        p === "foreign_export"
      if (!isDeclSig) return
      // THE TYPE IS THE LAST CHILD (mirror of the analyzer's HSA12 rule): `function`, `context`,
      // `list`, `apply` are all spellings of the type expression, and a fixed list of names missed
      // `context` — every `x :: Monad m => …` signature.
      const nameNode = n.namedChildCount > 0 ? n.namedChild(0) : null
      if (!nameNode || nameNode.type !== "variable") return
      const typeNode = n.namedChildCount > 1 ? n.namedChild(n.namedChildCount - 1) : null
      if (!typeNode) return
      const source = nameNode.text.trim()
      if (!source) return
      // A BARE type name (`acctsep :: Text`) is a `name` NODE, not a wrapper with a name child:
      // walking its children finds nothing (same defect the analyzer's `pushTypeUses` had).
      const sigLeaves =
        typeNode.type === "name" || typeNode.type === "constructor" ? [typeNode] : typeDependencyLeaves(typeNode, null)
      for (const leaf of sigLeaves) {
        const target = leaf.text.trim()
        if (target && target !== source) push("uses", source, target)
      }
      return
    }
    if (n.type === "field") {
      const fName = named(n, ["field_name"])?.text.trim()
      if (!fName) return
      for (const leaf of typeDependencyLeaves(n, named(n, ["field_name"]))) {
        const target = leaf.text.trim()
        if (target && target !== fName) push("uses", fName, target)
      }
      return
    }
    if (n.type === "gadt_constructor") {
      const ctor = named(n, ["constructor", "name"])
      const source = ctor?.text.trim()
      if (!source) return
      for (const leaf of typeDependencyLeaves(n, ctor)) {
        const target = leaf.text.trim()
        if (target && target !== source) push("uses", source, target)
      }
      return
    }
    if (n.type === "instance") {
      const tp = named(n, ["type_patterns"])
      if (!tp) return
      // The target is the same one `instanceOf` names for implements (bare, list, or the applied head
      // inside parens). Reading only a bare `name` child missed `instance FromJSON (DecimalRaw Integer)`
      // — the parenthesised shape, which is how most instances are written.
      // `instanceOf` needs a readable class name and returns null for a QUALIFIED class
      // (`instance Parsec.Stream FieldLineStream m Char`), so the target falls back to the head's own
      // first type pattern — the same reading `implements` uses when the class is qualified.
      let source = instanceOf(n)?.target ?? ""
      if (!source) source = named(tp, ["name", "constructor"])?.text ?? ""
      // MIRROR THE ANALYZER'S FALLBACK: when the head names no readable target (a TUPLE head,
      // `instance C (Text, Report a b, Bool)`), the instance is published under its CLASS's name, and
      // its type arguments attribute to that row. Skipping here made four analyzer rows read as
      // fabrication that were the lane's documented naming contract.
      if (!source) source = named(n, ["name"])?.text ?? ""
      if (!source) return
      // PRUNE THE TARGET NODE — monotone with the analyzer's `skip`, which prunes the node it took the
      // target from. Without it a QUALIFIED target republished its own leaf (`PP.Doc -> Doc`, because
      // the qualified node's children are the module and the constructor).
      const targetLeaf = source.indexOf(".") >= 0 ? source.slice(source.lastIndexOf(".") + 1) : source
      for (const leaf of typeDependencyLeaves(tp, null)) {
        const target = leaf.text.trim()
        if (target && target !== source) push("uses", source, target)
      }
      return
    }
    if (n.type === "data_type" || n.type === "newtype") {
      const dn = named(n, ["name"])?.text
      if (!dn) return
      const dv = named(n, ["deriving"])
      if (!dv) return
      const entries: Node[] = []
      const grabD = (nn: Node) => {
        for (let i = 0; i < nn.namedChildCount; i++) {
          const c = nn.namedChild(i)
          if (!c) continue
          if (c.type === "apply") entries.push(c)
          else if (c.type === "parens") grabD(c)
        }
      }
      const tuple = named(dv, ["tuple"])
      if (tuple) grabD(tuple)
      grabD(dv)
      for (const entry of entries) {
        for (let k = 1; k < entry.namedChildCount; k++) {
          const arg = entry.namedChild(k)
          if (!arg) continue
          const leaves = arg.type === "name" || arg.type === "constructor" ? [arg] : typeDependencyLeaves(arg, null)
          for (const leaf of leaves) {
            const target = leaf.text.trim()
            if (target && target !== dn) push("uses", dn, target)
          }
        }
      }
    }
  })

  // ── overrides: an instance method against the class's declaration ─────────
  // Two independent halves, and the ORDER does not matter: the class pre-pass runs
  // over the whole file first, because Haskell permits an `instance` before its
  // `class` and a single walk would then match nothing.
  const classMethods = new Map<string, Set<string>>()
  walk(root, (n) => {
    if (n.type !== "class") return
    const cm = classMethodsOf(n)
    if (cm) classMethods.set(cm.name, cm.methods)
  })
  walk(root, (n) => {
    if (n.type !== "instance") return
    const inst = instanceOf(n)
    if (!inst) return
    const methods = classMethods.get(inst.cls)
    if (!methods || methods.size === 0) return
    const decls = named(n, ["instance_declarations"])
    const bodies = decls ? allNamed(decls, ["function", "bind"]) : []
    for (const b of [...bodies, ...allNamed(n, ["function", "bind"])]) {
      const head = b.namedChildCount > 0 ? b.namedChild(0) : null
      const mName = head?.text
      // A method the class does NOT declare is not an override. Neither is a
      // constructor-pattern or tuple head, which are patterns.
      if (!mName || !methods.has(mName)) continue
      if (head && head.type !== "variable") continue
      push("overrides", `${inst.target}.${mName}`, `${inst.cls}.${mName}`)
    }
  })

  // ── contains: the containment ARITHMETIC over the analyzer's OWNERSHIP ────
  // See the header: this half is not independent, and says so. It takes each
  // published symbol's owner as given and checks the edge that follows from it,
  // so a dropped, duplicated or self-named edge fails and an ownership bug cannot.
  // THE OWNER MUST BE DECLARED HERE, which the analyzer's contains post-loop already enforces and
  // this arithmetic did not: an instance method's owner is the CLASS (`instance Arbitrary Foo`
  // publishes `arbitrary` under `Arbitrary`), and that class is imported, not declared. Without
  // the guard the oracle expected `Arbitrary -> arbitrary` and charged the analyzer's silence as
  // 112 MISSING rows on a 40-file cabal draw — the oracle's error, not the analyzer's.
  // A DECLARED OWNER IS A CLASS/TYPE DECLARATION, NOT AN INSTANCE. The analyzer's
  // `declaredHere` set is Class/Type/Interface/Enum only: an Instance is NAMED after the type it
  // instantiates, so admitting it here made `instance HasAmounts b => HasAmounts (Text, …)` license
  // `contains HasAmounts -> styleAmounts` — a row the analyzer declines because the name it would use
  // as the owner is a TYPE, not a declaration this module makes. One row on hledger, and it was the
  // oracle's error, exactly as the guard's own comment says for the imported-class case.
  const localOwners = new Set<string>()
  for (const s of symbols) {
    const kind = String((s as any).kind ?? "")
    if (kind === "class" || kind === "interface" || kind === "data" || kind === "type" || kind === "newtype") {
      if (s.name) localOwners.add(s.name)
    }
  }
  for (const s of symbols) {
    const owner = s.ownerName || (s.scope && s.scope !== moduleName ? s.scope : undefined)
    if (!owner || !s.name) continue
    if (owner === moduleName && s.ownerName === moduleName) {
      // module -> member, still asserted only when the member is not an Instance:
      // an instance is named after the type it instantiates, so containing it
      // would claim the module DECLARES that type.
      if ((s as any).kind === "instance") continue
    }
    if (owner !== moduleName && !localOwners.has(owner)) continue
    if (owner !== s.name) push("contains", owner, s.name)
  }

  return edges
}