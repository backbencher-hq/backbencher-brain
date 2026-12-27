/**
 * PYTHON: a DOTTED `r1-qualified-name` binding whose RECEIVER ROOT cannot name the target's owner.
 *
 * ─────────────────────────────────────────────────────────────────────────────────────────────
 * THE DEFECT, STATED PRECISELY
 *
 * The inline SQL strategy 1 in `parallel-indexer.ts` (the `UPDATE … FROM _res_qname` at the
 * `r1-qualified-name` site) joins `brain_relationship.target_external` to the project-wide
 * `qualified_name` table and takes the `MIN(id)` winner. For a DOTTED target spelling the
 * analyzer put the FULL dotted chain in `metadata.qualified` (`self.json.response`,
 * `ctx.request.blueprints`, `current_app.config`) but the row's `target_external` is only the
 * LEAF. The strategy therefore matches the leaf against every symbol in the project whose
 * `qualified_name` happens to equal it — which for a member name is a DECOY: the alphabetically
 * first same-named declaration, almost never the owner the receiver's type reaches.
 *
 * Measured on the flask store (`.tmp-py-lane/bb-head`, 133 files, python-only rows):
 *     resolved r1-qualified-name rows                374
 *       ... dotted receiver chain (`metadata.qualified` has a dot)   255
 *         ... receiver root's import reaches the target file        121   (left alone)
 *         ... root's import does NOT reach the target file          134   (the candidate set)
 *             ... verified WRONG                                      89
 *             ... verified RIGHT (type-compatible)                    45
 *
 * The 89 wrong rows are the campaign's 88 receiver-root wrongs plus `rule.methods` (already one of
 * the 5 automated wrongs). Every one of the 45 right rows is a genuine member on the receiver's
 * type: `self.json.response` (JSONProvider → DefaultJSONProvider), `ctx.request.*` (Request),
 * `current_app.debug` (FlaskProxy → Flask), `s.app.*` (BlueprintSetupState.app → App) and the
 * like.
 *
 * ─────────────────────────────────────────────────────────────────────────────────────────────
 * WHY THE DISCRIMINATOR IS THE RECEIVER'S TYPE, NOT IMPORT REACHABILITY
 *
 * A first attempt (and the existing `applyR1ScopingRefusal`, which scans 374 and acts on 0 here)
 * tests whether an import of the receiver ROOT reaches the target file. That fails in BOTH
 * directions on this population, measured:
 *     right rows: 35/45 reach in 1 import hop, 9 in 2, 1 in 3
 *     wrong rows: 15/89 reach in 1 hop, 70 in 2, 3 in 3
 * The receiver is a VARIABLE (a local, a `self` attribute, a module global, a lambda parameter),
 * whose type comes from its declaration/inference — not from the spelling of the root. So this
 * guard resolves the ROOT's type and walks the dotted member chain through the owner's own members,
 * superclasses included, and only then compares the resolved receiver class with the target's
 * owning class.
 *
 * ─────────────────────────────────────────────────────────────────────────────────────────────
 * THE RULE, AND WHAT IT REFUSES TO DO
 *
 * Input: python rows bound by `bindingBasis = 'r1-qualified-name'` with a target and a DOTTED
 * `metadata.qualified` (255 here). Only receiver-chain relationship kinds are examined
 * (`calls`/`uses`/`references`/`instantiates`): for an `imports` row `metadata.qualified` is
 * `module.Item` — a module path, not a receiver chain — and the import planner/import-reachability
 * is the resolver for it. Reading those rows here withdrew valid module-qualified imports
 * (`from mypkg.core import Widget` in a `src/`-layout project, measured r2) as
 * `receiver-type-unknown`. For each:
 *   1. Parse `metadata.qualified` into root + member segments. Require the row's target name to
 *      be the final segment; otherwise leave it (the metadata is not this shape).
 *   2. Resolve the ROOT's type (`resolveName`) in the source file at the row's line:
 *        - `self` / `cls` inside a class → the enclosing class;
 *        - an explicit `def` parameter annotation, a `lambda` parameter typed from the enclosing
 *          call's Callable parameter (e.g. `record_once(lambda s: s.app…)` → `BlueprintSetupState`),
 *          or a `brain_symbol.parameters` entry;
 *        - a local assignment's annotation or RHS (constructor calls, walrus, `with … as`,
 *          `for … in`);
 *        - a module-level declaration's annotation (e.g. `current_app: FlaskProxy = LocalProxy(…)`),
 *          an imported class, or an imported MODULE (a module root whose files match the target
 *          file is a legitimate module attribute — kept);
 *        - a class attribute's annotation or `self.x = param` / `self.x = …` inference
 *          (`self.json: JSONProvider`, `self.app = app` where `app: Flask`).
 *   3. Walk every intermediate segment through the receiver class's members and SUPERCLASSES
 *      (`super_types` / `annotations.superTypes`), following property/method return types.
 *      `ContextVar[T].get(...)` yields `T`; `te.Self`/`Self` yields the receiver class.
 *   4. Compare the final receiver class with the TARGET's owner (the class-like symbol that
 *      `contains` the target, or the target's own `owner_symbol_id`): kept when they are the same
 *      class, or one is an ancestor of the other (a subclass receiver legitimately reaches an
 *      inherited member, and a supertype receiver can dispatch to a subclass override).
 *   5. Otherwise WITHDRAW the binding: set `target_symbol_id = NULL`, `is_cross_file = 0`, remove
 *      `bindingBasis`, and record `bindingPolicy = 'withdrawn-python-receiver-root'` plus a specific
 *      `reasonCode` and the withdrawn target in `metadata`. A withdrawn row never matches again.
 *
 * WHAT IS DELIBERATELY KEPT:
 *   - same-file targets (the row's target lives in the source file): left bound;
 *   - module-qualified roots whose imported module set contains the target file;
 *   - any receiver whose resolved type is compatible with the target's owner;
 *   - rows whose type cannot be resolved: WITHDRAWN, because the only evidence the store had was
 *     a name, and a name on a receiver whose type nothing establishes is not a binding. This is
 *     the same refusal stance as the java untyped-receiver guard.
 *
 * WIRED INTO `parallel-indexer.ts` (commit `a40eafdf6`): `runPostProcessing` imports
 * `applyPythonReceiverRootRefusal` and calls it immediately after `applyR1ScopingRefusal`, where
 * the `r1-qualified-name` rows exist; the bounded `--changed` path calls it too (`9b0fa12c7`).
 * The producing strategy 1 SQL lives in `parallel-indexer.ts` (the `_res_qname` UPDATE that writes
 * `bindingBasis = 'r1-qualified-name'`). The module is idempotent, so it can also be run by hand
 * with `script/m14/python-receiver-root-refusal.ts`, and a guard that cannot derive the corpus root
 * fails closed (withdraws nothing) with the reason logged via `describeRootFailure`.
 */

import { readFileSync } from "node:fs"
import { join } from "node:path"

export const PYTHON_RECEIVER_ROOT_POLICY = "withdrawn-python-receiver-root"

/** The policy this guard writes. Named for the predicate that fired, not for a verdict. */
const WITHDRAWAL_CODES = {
  noClassOwner: "target-has-no-class-owner",
  typeMismatch: "receiver-type-mismatch",
  unknownReceiver: "receiver-type-unknown",
} as const

export interface PythonReceiverRootRefusalResult {
  /** Rows that match the predicate: python, r1-qualified-name, target bound, dotted qualified chain. */
  scanned: number
  /** Rows left bound: receiver type compatible, module root, or same-file target. */
  kept: number
  /** Rows withdrawn for a type mismatch. */
  withdrawnTypeMismatch: number
  /** Rows withdrawn because the target has no owning class (module / bare function). */
  withdrawnNoClassOwner: number
  /** Rows withdrawn because the receiver's type could not be resolved. */
  withdrawnUnknownReceiver: number
  /** Total rows withdrawn (the three arms above). */
  withdrawn: number
  /** Rows whose metadata was malformed or not in this shape; left untouched. */
  skippedNotApplicable: number
  /** Rows left bound because root is a module whose imported files contain the target. */
  keptModuleRoot: number
  /** Rows left bound because the target is in the same source file. */
  keptSameFile: number
  /** Rows left bound because receiver class and target owner match/are related. */
  keptTypeMatch: number
  /**
   * Rows withdrawn because the receiver root's class name is declared in more than one file,
   * so no single declaration is the identity the binding needs (`findClass` declines instead of
   * picking `cands[0]`). Subset of `withdrawnUnknownReceiver`, reported on its own so the
   * ambiguity refusal is visible rather than folded into "type unknown".
   */
  withdrawnAmbiguousReceiver: number
}

interface ClassSym {
  id: string
  name: string
  fileRel: string
  superNames: string[]
}

interface TypeRef {
  /** Resolved project class. */
  cls: ClassSym
}

interface GenericRef {
  name: string
  inner: ResolvedType
}

interface BuiltinRef {
  name: string
}

interface ModuleRef {
  files: Set<string>
}

type ResolvedType =
  | ({ kind: "class" } & TypeRef)
  | ({ kind: "generic" } & GenericRef)
  | ({ kind: "builtin" } & BuiltinRef)
  | ({ kind: "module" } & ModuleRef)
  | null

interface Ctx {
  rawDb: any
  projectId: string
  root: string
  classById: Map<string, ClassSym>
  classesByName: Map<string, ClassSym[]>
  /** class id -> member name -> member rows */
  members: Map<string, Map<string, any[]>>
  /** file relative path -> brain_file.id */
  fileIdByRel: Map<string, string>
  /** Count of class lookups that declined because the name is declared in more than one file. */
  ambiguousClassLookups: number
  /** brain_file.id -> relative path */
  fileRelById: Map<string, string>
  paths: Set<string>
  /** source file rel -> import rows */
  imports: Map<
    string,
    Array<{ importedName: string; importedAs: string; importPath: string; isExternal: number }>
  >
  /** (ownerRel, name) -> symbol rows (for module-level declarations and aliases) */
  symbolsByFile: Map<string, Map<string, any[]>>
  linesCache: Map<string, string[]>
}

function sourceLines(ctx: Ctx, rel: string): string[] {
  let lines = ctx.linesCache.get(rel)
  if (!lines) {
    try {
      lines = readFileSync(join(ctx.root, rel), "utf8").split(/\r?\n/)
    } catch {
      lines = []
    }
    ctx.linesCache.set(rel, lines)
  }
  return lines
}

function parseJsonArray(v: unknown): any[] {
  if (typeof v !== "string" || v.length === 0) return []
  try {
    const parsed = JSON.parse(v)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function buildCtx(rawDb: any, projectId: string, root: string): Ctx {
  const ctx: Ctx = {
    rawDb,
    projectId,
    root,
    classById: new Map(),
    classesByName: new Map(),
    members: new Map(),
    fileIdByRel: new Map(),
    fileRelById: new Map(),
    ambiguousClassLookups: 0,
    paths: new Set(),
    imports: new Map(),
    symbolsByFile: new Map(),
    linesCache: new Map(),
  }

  for (const r of rawDb
    .prepare(`SELECT id, relative_path AS rel FROM brain_file WHERE project_id = ?`)
    .all(projectId) as any[]) {
    ctx.fileIdByRel.set(String(r.rel), String(r.id))
    ctx.fileRelById.set(String(r.id), String(r.rel))
    ctx.paths.add(String(r.rel))
  }
  const fileRelOf = (fileId: unknown): string => ctx.fileRelById.get(String(fileId)) ?? ""

  const syms = rawDb
    .prepare(
      `SELECT s.id AS id, s.name AS name, s.symbol_type AS kind, s.file_id AS fileId,
              s.owner_symbol_id AS owner, s.return_type AS ret, s.parameters AS params,
              s.annotations AS ann, s.super_types AS supers, s.line_start AS lineStart,
              s.line_end AS lineEnd
         FROM brain_symbol s
         JOIN brain_file f ON f.id = s.file_id
        WHERE f.project_id = ? AND COALESCE(f.language, '') = 'python'`,
    )
    .all(projectId) as any[]

  for (const s of syms) {
    const rel = fileRelOf(s.fileId)
    if (!ctx.symbolsByFile.has(rel)) ctx.symbolsByFile.set(rel, new Map())
    const fm = ctx.symbolsByFile.get(rel)!
    if (!fm.has(String(s.name))) fm.set(String(s.name), [])
    fm.get(String(s.name))!.push(s)

    if (s.kind === "class" || s.kind === "enum" || s.kind === "interface") {
      let superNames: string[] = parseJsonArray(s.supers).map((x) => String(x).split(".").pop() ?? "")
      if (superNames.length === 0) {
        try {
          const ann = JSON.parse(String(s.ann ?? "{}"))
          if (Array.isArray(ann?.superTypes)) {
            superNames = ann.superTypes.map((x: unknown) => String(x).split(".").pop() ?? "")
          }
        } catch {
          // no annotations
        }
      }
      const cls: ClassSym = {
        id: String(s.id),
        name: String(s.name),
        fileRel: rel,
        superNames: superNames.filter((x) => x.length > 0),
      }
      ctx.classById.set(cls.id, cls)
      const arr = ctx.classesByName.get(cls.name) ?? []
      arr.push(cls)
      ctx.classesByName.set(cls.name, arr)
    }

    if (s.owner) {
      if (!ctx.members.has(String(s.owner))) ctx.members.set(String(s.owner), new Map())
      const mm = ctx.members.get(String(s.owner))!
      if (!mm.has(String(s.name))) mm.set(String(s.name), [])
      mm.get(String(s.name))!.push(s)
    }
  }
  // Some stores (or fixtures) omit `super_types`; the class HEADER still states the bases, and a
  // base class is exactly what the superclass walk needs. Read it only when the column is empty.
  for (const cls of ctx.classById.values()) {
    if (cls.superNames.length > 0) continue
    const lines = sourceLines(ctx, cls.fileRel)
    for (const l of lines) {
      const hm = new RegExp(`^\\s*class\\s+${escapeRe(cls.name)}\\s*\\(([^)]*)\\)`).exec(l)
      if (!hm) continue
      const bases = (hm[1] ?? "")
        .split(",")
        .map((x) => x.trim().split("[")[0]?.split(".").pop() ?? "")
        .filter((x) => x.length > 0)
      cls.superNames = bases
      break
    }
  }
  return ctx
}

function loadImports(ctx: Ctx): void {
  for (const r of ctx.rawDb
    .prepare(
      `SELECT f.relative_path AS p, i.imported_name AS n, i.imported_as AS a,
              i.import_path AS ip, i.is_external AS ext
         FROM brain_import i JOIN brain_file f ON f.id = i.file_id
        WHERE f.project_id = ? AND COALESCE(f.language, '') = 'python'`,
    )
    .all(ctx.projectId) as any[]) {
    const p = String(r.p ?? "")
    const arr = ctx.imports.get(p) ?? []
    arr.push({
      importedName: String(r.n ?? ""),
      importedAs: String(r.a ?? ""),
      importPath: String(r.ip ?? ""),
      isExternal: Number(r.ext ?? 0),
    })
    ctx.imports.set(p, arr)
  }
}

function modFiles(ctx: Ctx, src: string, spec: string): Set<string> {
  const out = new Set<string>()
  if (spec.startsWith(".")) {
    const dots = spec.length - spec.replace(/^\.+/, "").length
    const rest = spec.replace(/^\.+/, "")
    const dirParts = src.includes("/") ? src.slice(0, src.lastIndexOf("/")).split("/") : []
    let parts = [...dirParts]
    const up = dots - 1
    if (up > 0) {
      if (up > parts.length) return out
      parts = parts.slice(0, parts.length - up)
    }
    const tail = rest.replace(/\./g, "/")
    const base = [...parts, ...(tail ? [tail] : [])].filter((x) => x.length > 0).join("/")
    out.add(`${base}.py`)
    out.add(`${base}/__init__.py`)
    return out
  }
  const tail = spec.replace(/\./g, "/")
  for (const p of ctx.paths) {
    if (
      p === `${tail}.py` ||
      p.endsWith(`/${tail}.py`) ||
      p === `${tail}/__init__.py` ||
      p.endsWith(`/${tail}/__init__.py`)
    ) {
      out.add(p)
    }
  }
  return out
}

function importModuleFiles(
  ctx: Ctx,
  src: string,
  imp: { importedName: string; importedAs: string; importPath: string },
): Set<string> {
  const ip = imp.importPath
  const nm = imp.importedName
  const out = new Set<string>()
  if (ip.endsWith(".") && nm) {
    for (const f of modFiles(ctx, src, ip + nm)) out.add(f)
  } else if (ip.endsWith(".") || ip === "") {
    for (const f of modFiles(ctx, src, ip)) out.add(f)
  } else {
    for (const f of modFiles(ctx, src, ip)) out.add(f)
    if (nm && nm !== "*") {
      const spec = ip.endsWith(".") ? ip + nm : `${ip}.${nm}`
      for (const f of modFiles(ctx, src, spec)) out.add(f)
    }
  }
  return out
}

function importAlias(imp: { importedName: string; importedAs: string }): string {
  if (imp.importedAs) return imp.importedAs
  if (imp.importedName) return imp.importedName.split(".").pop() ?? ""
  return ""
}

function findClass(ctx: Ctx, name: string, preferFile?: string): ClassSym | null {
  const cands = ctx.classesByName.get(name)
  if (!cands || cands.length === 0) return null
  if (preferFile) {
    const same = cands.find((c) => c.fileRel === preferFile)
    if (same) return same
  }
  // A bare class name declared in TWO OR MORE files is not an identity. The first
  // version returned `cands[0]`, so a `self` receiver whose class was named twice
  // (or an unimported annotation naming a twin) compared an arbitrary declaration
  // against the target's owner — a wrong reason to keep or withdraw. Same refusal
  // stance as the member-owner-resolution owner channel: an ambiguous spelling
  // declines (`ownerAmbiguous`-style counter) instead of picking one.
  if (cands.length > 1) {
    ctx.ambiguousClassLookups++
    return null
  }
  return cands[0] ?? null
}

function ancestors(ctx: Ctx, cls: ClassSym): Map<string, ClassSym> {
  const out = new Map<string, ClassSym>()
  const seen = new Set<string>()
  const stack: Array<{ cls: ClassSym; depth: number }> = [{ cls, depth: 0 }]
  while (stack.length > 0) {
    const { cls: c, depth } = stack.pop()!
    if (seen.has(c.id) || depth > 12) continue
    seen.add(c.id)
    out.set(c.id, c)
    for (const sn of c.superNames) {
      for (const p of ctx.classesByName.get(sn) ?? []) {
        stack.push({ cls: p, depth: depth + 1 })
      }
    }
  }
  return out
}

function stripGenerics(t: string): string {
  let out = ""
  let depth = 0
  for (const ch of t) {
    if (ch === "[") {
      depth++
      continue
    }
    if (ch === "]") {
      depth--
      continue
    }
    if (depth === 0) out += ch
  }
  return out.trim()
}

function splitUnion(t: string): string[] {
  const parts: string[] = []
  let depth = 0
  let cur = ""
  for (const ch of t) {
    if (ch === "[") depth++
    else if (ch === "]") depth--
    if (ch === "|" && depth === 0) {
      parts.push(cur)
      cur = ""
    } else {
      cur += ch
    }
  }
  parts.push(cur)
  return parts.map((p) => p.trim()).filter((p) => p.length > 0)
}

function cleanAnnotation(ann: string): string {
  let a = ann.trim()
  if (
    (a.startsWith('"') && a.endsWith('"')) ||
    (a.startsWith("'") && a.endsWith("'"))
  ) {
    a = a.slice(1, -1)
  }
  return a
}

function typeFromAnnotation(
  ctx: Ctx,
  ann: string | null | undefined,
  fileRel: string,
  contextClass?: ClassSym | null,
): ResolvedType {
  if (!ann) return null
  let a = cleanAnnotation(ann)
  if (a.startsWith("t.") || a.startsWith("typing.")) a = a.split(".").slice(1).join(".")
  for (const raw of splitUnion(a)) {
    const p = cleanAnnotation(raw)
    if (p === "None" || p === "t.Any" || p === "Any" || p === "NoneType") continue
    if (p === "te.Self" || p === "typing_extensions.Self" || p === "Self" || p === "t.Self") {
      if (contextClass) return { kind: "class", cls: contextClass }
      continue
    }
    const callable = /^(?:t\.)?Callable\[\s*\[?(.+?)\]?\s*,\s*([^,\]]+)\]?$/.exec(p)
    if (callable) {
      return typeFromAnnotation(ctx, callable[2] ?? "", fileRel, contextClass)
    }
    const generic =
      /^(?:t\.|typing\.)?(ContextVar|list|dict|set|tuple|ContextManager|Iterator|Iterable)\[(.+)\]$/.exec(
        p,
      )
    if (generic) {
      const inner = typeFromAnnotation(ctx, generic[2] ?? "", fileRel, contextClass)
      return { kind: "generic", name: generic[1] ?? "", inner }
    }
    const base = (stripGenerics(p).split(".").pop() ?? "").trim()
    if (!/^[A-Za-z_]\w*$/.test(base)) continue
    const cls = findClass(ctx, base, fileRel)
    if (cls) return { kind: "class", cls }
    if (
      [
        "dict",
        "list",
        "set",
        "tuple",
        "str",
        "int",
        "float",
        "bool",
        "bytes",
        "object",
        "Any",
        "NoneType",
        "ContextVar",
        "LocalProxy",
      ].includes(base)
    ) {
      return { kind: "builtin", name: base }
    }
  }
  return null
}

function resolveImportBinding(
  ctx: Ctx,
  fileRel: string,
  name: string,
): { files: Set<string>; symbols: any[]; imp: any } | null {
  for (const imp of ctx.imports.get(fileRel) ?? []) {
    if (importAlias(imp) !== name) continue
    const files = importModuleFiles(ctx, fileRel, imp)
    const symbols: any[] = []
    if (imp.importedName && imp.importedName !== "*") {
      for (const mf of files) {
        for (const s of ctx.symbolsByFile.get(mf)?.get(imp.importedName) ?? []) {
          symbols.push(s)
        }
      }
    }
    return { files, symbols, imp }
  }
  return null
}

function symbolAnnotationType(
  ctx: Ctx,
  s: any,
  contextClass?: ClassSym | null,
): ResolvedType {
  const fileRel = ctx.fileRelById.get(String(s.fileId)) ?? ""
  // Prefer the stored return_type, then the source line's annotation.
  if (s.ret) {
    const t = typeFromAnnotation(ctx, String(s.ret), fileRel, contextClass)
    if (t) return t
  }
  const lines = sourceLines(ctx, fileRel)
  const ln = Number(s.lineStart ?? 0)
  if (ln >= 1 && ln <= lines.length) {
    const line = lines[ln - 1] ?? ""
    const attr = new RegExp(`(?:self\\.)?\\b${escapeRe(String(s.name))}\\s*:\\s*([^=]+?)\\s*=`).exec(
      line,
    )
    if (attr) {
      const t = typeFromAnnotation(ctx, attr[1], fileRel, contextClass)
      if (t) return t
    }
    if (s.kind === "method" || s.kind === "function") {
      const ret = /->\s*([^:]+):/.exec(line)
      if (ret) {
        const t = typeFromAnnotation(ctx, ret[1], fileRel, contextClass)
        if (t) return t
      }
    }
  }
  return null
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function findEnclosingClass(ctx: Ctx, fileRel: string, line: number): ClassSym | null {
  let best: ClassSym | null = null
  // The class spans are on the symbol rows; walk them from the file's symbols.
  for (const arr of ctx.symbolsByFile.get(fileRel)?.values() ?? []) {
    for (const s of arr) {
      if (!["class", "enum", "interface"].includes(String(s.kind))) continue
      const ls = Number(s.lineStart ?? 0)
      const le = Number(s.lineEnd ?? 0)
      if (ls >= 1 && ls <= line && line <= le) {
        const cls = ctx.classById.get(String(s.id))
        if (cls && (!best || ls > Number(s.lineStart ?? 0))) best = cls
      }
    }
  }
  return best
}

function enclosingDefParams(ctx: Ctx, fileRel: string, line: number, name: string): string | null {
  const lines = sourceLines(ctx, fileRel)
  for (let i = Math.min(line - 1, lines.length) - 1; i >= 0; i--) {
    const l = lines[i] ?? ""
    if (l.trim().length === 0) continue
    const def = /^\s*(?:async\s+)?def\s+\w+\s*\((.*)/.exec(l)
    if (def) {
      let sig = l
      let j = i
      while (!sig.includes(")") && j + 1 < lines.length) {
        j++
        sig += " " + (lines[j] ?? "").trim()
      }
      const paramsPart = sig.slice(sig.indexOf("(") + 1)
      const pm = new RegExp(`\\b${escapeRe(name)}\\s*:\\s*([^,)=]+)`).exec(paramsPart)
      if (pm) return pm[1]?.trim() ?? null
    }
  }
  return null
}

function lambdaParamType(
  ctx: Ctx,
  fileRel: string,
  line: number,
  name: string,
): ResolvedType {
  const lines = sourceLines(ctx, fileRel)
  const text = lines.slice(Math.max(0, line - 3), Math.min(lines.length, line + 1)).join("\n")
  if (!new RegExp(`lambda\\s+[^:]*\\b${escapeRe(name)}\\b`).test(text)) return null
  let meth = /\.([A-Za-z_]\w*)\s*\(\s*lambda\b/.exec(text)?.[1]
  if (!meth) meth = /([A-Za-z_]\w*)\s*\(\s*lambda\b/.exec(text)?.[1]
  if (!meth) return null
  const cands: any[] = []
  for (const fm of ctx.symbolsByFile.values()) {
    for (const arr of fm.values()) {
      for (const s of arr) {
        if (s.name === meth && (s.kind === "method" || s.kind === "function")) cands.push(s)
      }
    }
  }
  if (cands.length === 0) return null
  // Every same-named callable declaration that types a Callable parameter is a candidate; the
  // lambda's type is the parameter's. When the candidates disagree, refuse rather than pick one.
  const resolved = new Map<string, ResolvedType>()
  for (const ms of cands) {
    const params = parseJsonArray(ms.params)
    const mrel = ctx.fileRelById.get(String(ms.fileId)) ?? ""
    for (const p of params) {
      const ann = String(p?.type ?? "")
      if (!ann) continue
      if (!ann.includes("Callable") && !ann.includes("DeferredSetupFunction")) continue
      const cm = /^(?:t\.)?Callable\[\s*\[?\s*(.+?)\s*\]?\s*,/.exec(ann)
      let t: ResolvedType = null
      if (cm) t = typeFromAnnotation(ctx, cm[1] ?? "", mrel)
      if (!t) t = resolveAliasType(ctx, mrel, ann.split(".").pop() ?? "")
      if (t) resolved.set(`${t.kind}:${t.kind === "class" ? t.cls.id : ""}`, t)
    }
  }
  if (resolved.size !== 1) return null
  for (const t of resolved.values()) return t
  return null
}

function resolveAliasType(
  ctx: Ctx,
  fileRel: string,
  name: string,
  seen = new Set<string>(),
): ResolvedType {
  if (seen.has(`${fileRel}\0${name}`)) return null
  seen.add(`${fileRel}\0${name}`)
  for (const s of ctx.symbolsByFile.get(fileRel)?.get(name) ?? []) {
    if (!["variable", "type", "type_alias"].includes(String(s.kind))) continue
    const lines = sourceLines(ctx, fileRel)
    const ln = Number(s.lineStart ?? 0)
    if (ln < 1 || ln > lines.length) continue
    const line = lines[ln - 1] ?? ""
    const m = /=\s*(.+)$/.exec(line)
    if (!m) continue
    const rhs = (m[1] ?? "").trim()
    const cm = /^(?:t\.)?Callable\[\s*\[?\s*(.+?)\s*\]?\s*,/.exec(rhs)
    if (cm) return typeFromAnnotation(ctx, (cm[1] ?? "").replace(/^\[+|\]+$/g, ""), fileRel)
    const t = typeFromAnnotation(ctx, rhs, fileRel)
    if (t) return t
  }
  return null
}

function findEnclosingFunc(ctx: Ctx, fileRel: string, line: number): any | null {
  let best: any = null
  for (const arr of ctx.symbolsByFile.get(fileRel)?.values() ?? []) {
    for (const s of arr) {
      if (s.kind !== "function" && s.kind !== "method") continue
      const ls = Number(s.lineStart ?? 0)
      const le = Number(s.lineEnd ?? 0)
      if (ls >= 1 && ls <= line && line <= le) {
        if (!best || ls > Number(best.lineStart ?? 0)) best = s
      }
    }
  }
  return best
}

function resolveLocal(
  ctx: Ctx,
  fileRel: string,
  line: number,
  name: string,
  enclosingClass: ClassSym | null,
): ResolvedType {
  const lines = sourceLines(ctx, fileRel)
  for (let i = Math.min(line - 1, lines.length) - 1; i >= 0; i--) {
    const l = lines[i] ?? ""
    if (l.trim().length === 0 || l.trim().startsWith("#")) continue
    const withM = new RegExp(
      `^\\s*(?:with|async\\s+with)\\s+(.+?)\\s+as\\s+${escapeRe(name)}\\s*:`,
    ).exec(l)
    if (withM) return resolveExpr(ctx, fileRel, i + 1, withM[1] ?? "", enclosingClass)
    const walrus = new RegExp(`\\b${escapeRe(name)}\\s*:=\\s*(.+)$`).exec(l)
    if (walrus) return resolveExpr(ctx, fileRel, i + 1, walrus[1] ?? "", enclosingClass)
    const forM = new RegExp(
      `^\\s*for\\s+${escapeRe(name)}\\b(?:\\s*,\\s*[A-Za-z_]\\w*)*\\s+in\\s+(.+?)\\s*:`,
    ).exec(l)
    if (forM) return resolveExpr(ctx, fileRel, i + 1, forM[1] ?? "", enclosingClass)
    const assign = new RegExp(
      `^\\s*${escapeRe(name)}\\s*(?::\\s*([^=]+?))?\\s*=\\s*(.+)$`,
    ).exec(l)
    if (assign && !l.includes("==") && !l.includes("!=")) {
      const ann = assign[1]
      if (ann) {
        const t = typeFromAnnotation(ctx, ann, fileRel, enclosingClass)
        if (t) return t
      }
      return resolveExpr(ctx, fileRel, i + 1, assign[2] ?? "", enclosingClass)
    }
  }
  return null
}

function skipParens(s: string): [string, boolean] {
  let depth = 0
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "(") depth++
    else if (s[i] === ")") {
      depth--
      if (depth === 0) return [s.slice(i + 1), true]
    }
  }
  return ["", false]
}

function uniqueMethodReturn(ctx: Ctx, name: string): ResolvedType {
  const cands: any[] = []
  for (const fm of ctx.symbolsByFile.values()) {
    for (const arr of fm.values()) {
      for (const s of arr) {
        if (s.name === name && (s.kind === "method" || s.kind === "function") && s.ret) {
          cands.push(s)
        }
      }
    }
  }
  if (cands.length !== 1) return null
  const s = cands[0]
  return typeFromAnnotation(ctx, String(s.ret), ctx.fileRelById.get(String(s.fileId)) ?? "")
}

function memberType(
  ctx: Ctx,
  cls: ClassSym,
  member: string,
  contextClass?: ClassSym | null,
): ResolvedType {
  const ans = ancestors(ctx, cls)
  for (const c of [cls, ...ans.values()]) {
    for (const m of ctx.members.get(c.id)?.get(member) ?? []) {
      if (m.ret && ["te.Self", "Self", "typing_extensions.Self", "t.Self"].includes(String(m.ret).trim())) {
        return { kind: "class", cls }
      }
      const t = symbolAnnotationType(ctx, m, contextClass ?? cls)
      if (t) return t
      const inferred = inferAttributeFromInit(ctx, c, member)
      if (inferred) return inferred
    }
  }
  return null
}

function inferAttributeFromInit(ctx: Ctx, cls: ClassSym, member: string): ResolvedType {
  const frel = cls.fileRel
  const lines = sourceLines(ctx, frel)
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i] ?? ""
    const m = new RegExp(
      `self\\.${escapeRe(member)}\\s*(?::\\s*([^=]+?))?\\s*=\\s*(.+)$`,
    ).exec(l)
    if (!m) continue
    if (m[1]) {
      const t = typeFromAnnotation(ctx, m[1], frel, cls)
      if (t) return t
    }
    const rhs = (m[2] ?? "").trim()
    const pname = /^([A-Za-z_]\w*)\b/.exec(rhs)?.[1]
    if (pname) {
      for (let j = i; j >= Math.max(0, i - 80); j--) {
        const dl = lines[j] ?? ""
        if (/^\s*(?:async\s+)?def\s+\w+\s*\(/.test(dl)) {
          let sig = dl
          let k = j
          while (!sig.includes(")") && k + 1 < lines.length) {
            k++
            sig += " " + (lines[k] ?? "").trim()
          }
          const p = new RegExp(`\\b${escapeRe(pname)}\\s*:\\s*([^,)=]+)`).exec(sig)
          if (p) {
            const t = typeFromAnnotation(ctx, p[1] ?? "", frel, cls)
            if (t) return t
          }
          break
        }
      }
    }
    const t = resolveExpr(ctx, frel, i + 1, rhs, cls)
    if (t) return t
    break
  }
  return null
}

function resolveExpr(
  ctx: Ctx,
  fileRel: string,
  line: number,
  exprIn: string,
  enclosingClass: ClassSym | null,
  depth = 0,
): ResolvedType {
  if (depth > 6) return null
  const expr = exprIn.trim().replace(/\s+#.*$/, "").trim().replace(/,$/, "")
  const ctor = /^([A-Za-z_]\w*)\s*\(/.exec(expr)
  if (ctor) {
    const cname = ctor[1] ?? ""
    const cls = findClass(ctx, cname, fileRel)
    if (cls) return { kind: "class", cls }
    const ib = resolveImportBinding(ctx, fileRel, cname)
    for (const s of ib?.symbols ?? []) {
      const c = ctx.classById.get(String(s.id))
      if (c) return { kind: "class", cls: c }
    }
    return { kind: "builtin", name: cname }
  }
  if (expr.startsWith("(") && expr.endsWith(")")) {
    return resolveExpr(ctx, fileRel, line, expr.slice(1, -1), enclosingClass, depth + 1)
  }
  const m = /^([A-Za-z_]\w*)(.*)$/.exec(expr)
  if (!m) return null
  let t = resolveName(ctx, fileRel, line, m[1] ?? "", enclosingClass, depth + 1)
  let rest = m[2] ?? ""
  while (rest.trim().length > 0) {
    rest = rest.trim()
    if (rest.startsWith(".")) {
      const mm = /^\.([A-Za-z_]\w*)(.*)$/.exec(rest)
      if (!mm) return null
      const mem = mm[1] ?? ""
      rest = mm[2] ?? ""
      const call = rest.trimStart().startsWith("(")
      if (call) {
        const [after, ok] = skipParens(rest.trimStart())
        if (!ok) return null
        if (t && t.kind === "generic" && mem === "get") {
          t = t.inner
        } else if (t && t.kind === "class") {
          const mt = memberType(ctx, t.cls, mem, enclosingClass)
          t = mt ?? uniqueMethodReturn(ctx, mem)
        } else {
          t = uniqueMethodReturn(ctx, mem)
        }
        rest = after
      } else {
        if (t && t.kind === "class") {
          t = memberType(ctx, t.cls, mem, enclosingClass)
        } else if (t && t.kind === "builtin" && t.name === "ContextVar") {
          // stays ContextVar; a following .get() is handled above once a generic is produced
          t = { kind: "builtin", name: "ContextVar" }
        } else {
          t = null
        }
      }
    } else if (rest.startsWith("(")) {
      const [after] = skipParens(rest)
      rest = after
    } else if (rest.startsWith("[")) {
      rest = rest.includes("]") ? rest.slice(rest.indexOf("]") + 1) : ""
    } else {
      break
    }
  }
  return t
}

function resolveName(
  ctx: Ctx,
  fileRel: string,
  line: number,
  name: string,
  enclosingClass: ClassSym | null,
  depth = 0,
): ResolvedType {
  if (depth > 8) return null
  if ((name === "self" || name === "cls") && enclosingClass) {
    return { kind: "class", cls: enclosingClass }
  }
  // lambda parameter typed from the enclosing call's Callable parameter
  const lt = lambdaParamType(ctx, fileRel, line, name)
  if (lt) return lt
  const defAnn = enclosingDefParams(ctx, fileRel, line, name)
  if (defAnn) {
    const t = typeFromAnnotation(ctx, defAnn, fileRel, enclosingClass)
    if (t) return t
  }
  const ef = findEnclosingFunc(ctx, fileRel, line)
  if (ef) {
    for (const p of parseJsonArray(ef.params)) {
      if (p?.name !== name) continue
      if (p?.type) {
        const t = typeFromAnnotation(ctx, String(p.type), fileRel, enclosingClass)
        if (t) return t
      }
      return null
    }
  }
  const local = resolveLocal(ctx, fileRel, line, name, enclosingClass)
  if (local) return local

  // module-level declaration in the same file
  for (const s of ctx.symbolsByFile.get(fileRel)?.get(name) ?? []) {
    if (s.owner) continue
    const t = symbolAnnotationType(ctx, s, enclosingClass)
    if (t) return t
    const c = ctx.classById.get(String(s.id))
    if (c) return { kind: "class", cls: c }
  }
  // imported name
  const ib = resolveImportBinding(ctx, fileRel, name)
  if (ib) {
    for (const s of ib.symbols) {
      const c = ctx.classById.get(String(s.id))
      if (c) return { kind: "class", cls: c }
      const t = symbolAnnotationType(ctx, s, enclosingClass)
      if (t) return t
    }
    return { kind: "module", files: ib.files }
  }
  return null
}

function classCompatible(ctx: Ctx, receiver: ClassSym, owner: ClassSym): boolean {
  if (receiver.id === owner.id) return true
  if (ancestors(ctx, receiver).has(owner.id)) return true
  if (ancestors(ctx, owner).has(receiver.id)) return true
  return false
}

/**
 * Apply the python receiver-root refusal.
 *
 * `rawDb` is a better-sqlite3 handle; `projectId` scopes every query. Options:
 *   `corpusRoot` — the corpus root for reading source (defaults to the store's own recorded root);
 *   `apply` — false for a read-only census (default true, matching the guard-set convention).
 *
 * Idempotent: a withdrawn row loses its `bindingBasis`, so the next run's predicate does not select
 * it. Safe to call after strategy 1 on every index.
 */
export function applyPythonReceiverRootRefusal(
  rawDb: any,
  projectId: string,
  options: { apply?: boolean; corpusRoot?: string } = {},
): PythonReceiverRootRefusalResult {
  const out: PythonReceiverRootRefusalResult = {
    scanned: 0,
    kept: 0,
    withdrawnTypeMismatch: 0,
    withdrawnNoClassOwner: 0,
    withdrawnUnknownReceiver: 0,
    withdrawn: 0,
    skippedNotApplicable: 0,
    keptModuleRoot: 0,
    keptSameFile: 0,
    keptTypeMatch: 0,
    withdrawnAmbiguousReceiver: 0,
  }
  const apply = options.apply !== false
  const root = options.corpusRoot ?? deriveRoot(rawDb, projectId)
  if (!root) return out

  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.line_number AS line, r.metadata AS md,
              ss.id AS ssid, ss.name AS sname, ss.file_id AS sfid,
              ts.id AS tsid, ts.name AS tname, ts.owner_symbol_id AS towner, ts.file_id AS tfid
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file sf ON sf.id = ss.file_id
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
        WHERE r.project_id = ?
          AND r.target_symbol_id IS NOT NULL
          AND COALESCE(sf.language, '') = 'python'
          AND r.relationship_type IN ('calls','uses','references','instantiates')
          AND json_extract(r.metadata, '$.bindingBasis') = 'r1-qualified-name'`,
    )
    .all(projectId) as any[]

  const ctx = buildCtx(rawDb, projectId, root)
  loadImports(ctx)

  const withdraw = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = NULL, is_cross_file = 0,
            metadata = json_set(
              json_remove(COALESCE(metadata, '{}'), '$.bindingBasis'),
              '$.bindingPolicy', ?,
              '$.withdrawalReasonCode', ?,
              '$.withdrawnTargetSymbolId', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`,
  )

  for (const r of rows) {
    out.scanned++
    let md: any = {}
    try {
      md = JSON.parse(String(r.md ?? "{}"))
    } catch {
      out.skippedNotApplicable++
      continue
    }
    const qualified = String(md?.qualified ?? "")
    if (!qualified.includes(".")) {
      out.skippedNotApplicable++
      continue
    }
    const segs = qualified.split(".")
    const tname = String(r.tname ?? "")
    if (segs[segs.length - 1] !== tname) {
      out.skippedNotApplicable++
      continue
    }
    const sfRel = ctx.fileRelById.get(String(r.sfid))
    const tfRel = ctx.fileRelById.get(String(r.tfid))
    if (!sfRel || !tfRel) {
      out.skippedNotApplicable++
      continue
    }
    const rootName = segs[0] ?? ""
    const line = Number(r.line ?? 0)

    // Same-file target: leave bound.
    if (sfRel === tfRel) {
      out.kept++
      out.keptSameFile++
      continue
    }

    const enclosingClass = findEnclosingClass(ctx, sfRel, line)
    const ambiguousBefore = ctx.ambiguousClassLookups
    const rootType = resolveName(ctx, sfRel, line, rootName, enclosingClass)

    // A root that is an imported MODULE whose files contain the target file is a module
    // attribute, not a receiver-root guess.
    if (rootType && rootType.kind === "module") {
      if (rootType.files.has(tfRel)) {
        out.kept++
        out.keptModuleRoot++
        continue
      }
      out.withdrawnNoClassOwner++
      out.withdrawn++
      if (apply) {
        withdraw.run(
          PYTHON_RECEIVER_ROOT_POLICY,
          WITHDRAWAL_CODES.noClassOwner,
          String(r.tsid),
          String(r.id),
          projectId,
        )
      }
      continue
    }

    // Walk the intermediate segments through the receiver type.
    let cur: ResolvedType = rootType
    let walked = true
    for (let i = 1; i < segs.length - 1; i++) {
      const seg = segs[i] ?? ""
      if (cur && cur.kind === "class") {
        cur = memberType(ctx, cur.cls, seg, enclosingClass)
        if (!cur) {
          walked = false
          break
        }
      } else if (cur && cur.kind === "generic" && seg === "get") {
        cur = cur.inner
        if (!cur) {
          walked = false
          break
        }
      } else {
        walked = false
        break
      }
    }

    if (!walked || !cur || cur.kind !== "class") {
      out.withdrawnUnknownReceiver++
      if (ctx.ambiguousClassLookups > ambiguousBefore) out.withdrawnAmbiguousReceiver++
      out.withdrawn++
      if (apply) {
        withdraw.run(
          PYTHON_RECEIVER_ROOT_POLICY,
          WITHDRAWAL_CODES.unknownReceiver,
          String(r.tsid),
          String(r.id),
          projectId,
        )
      }
      continue
    }

    const owner =
      ctx.classById.get(String(r.towner)) ??
      // fall back to the target's owning class from `contains` membership
      (() => {
        for (const [ownerId, mm] of ctx.members) {
          for (const arr of mm.values()) {
            if (arr.some((s) => String(s.id) === String(r.tsid))) {
              const c = ctx.classById.get(ownerId)
              if (c) return c
            }
          }
        }
        return null
      })()
    if (!owner) {
      out.withdrawnNoClassOwner++
      out.withdrawn++
      if (apply) {
        withdraw.run(
          PYTHON_RECEIVER_ROOT_POLICY,
          WITHDRAWAL_CODES.noClassOwner,
          String(r.tsid),
          String(r.id),
          projectId,
        )
      }
      continue
    }
    if (classCompatible(ctx, cur.cls, owner)) {
      out.kept++
      out.keptTypeMatch++
      continue
    }
    out.withdrawnTypeMismatch++
    out.withdrawn++
    if (apply) {
      withdraw.run(
        PYTHON_RECEIVER_ROOT_POLICY,
        WITHDRAWAL_CODES.typeMismatch,
        String(r.tsid),
        String(r.id),
        projectId,
      )
    }
  }
  return out
}

// ─────────────────────────────────────────────────────────────────────────────
// PY-R-007 — A QUALIFIED BASE MUST NOT BIND TO A LOCAL NAMESAKE
//
// `class Sub(external.Comparator)` (and `class Inner(Outer.Comparator)`,
// `class HSTORE(sqltypes.Indexable.Comparator)`) puts the written chain in
// `metadata.qualified`, but the row's `target_external` is only the LEAF
// (`Comparator`). The same-file name strategy (`r2-bare-name-same-file`) then
// binds the row to whichever local `Comparator` the source file happens to
// declare — a decoy, because the qualified root (`external`) names a different
// module (or a different local class) entirely.
//
// The rule: for a Python `extends`/`implements` row that is BOUND, carries a
// DOTTED `metadata.qualified` whose last segment is the target's name, and was
// bound by a NAME arm (never by a proven basis), resolve the qualified root in
// the source file and walk the intermediate segments:
//
//   root is an imported module with NO project file      -> WITHDRAW (external base)
//   root is a project module and target is in its files   -> KEEP
//   root is a project module, target bound in source file -> WITHDRAW
//   root is a class (local or imported)                   -> walk members and
//       compare the final class with the target/its owner -> KEEP or WITHDRAW
//   root cannot be resolved (value/local, dynamic)        -> SKIP (counted, never guessed)
//
// This is the same `resolveName`/member-walk the receiver-root guard above uses,
// so the two rules cannot disagree about what a qualified root names. It runs
// on any bound row — full post and bounded refresh alike — because the wrong
// binding is written by resolution, whichever path wrote it.
// ─────────────────────────────────────────────────────────────────────────────

export const PYTHON_QUALIFIED_BASE_POLICY = "withdrawn-python-qualified-base"

const QUALIFIED_BASE_NAME_ARMS = new Set([
  "r2-bare-name-same-file",
  "r2-bare-name",
  "r1-qualified-name",
  "i13-ranked",
  "r3-suffix-global",
  "r3-suffix-own",
  "declaring-type-unique-ancestor",
  "r2-bare-name-project",
])

export interface PythonQualifiedBaseRefusalResult {
  /** Bound Python extends/implements rows carrying a dotted metadata.qualified. */
  scanned: number
  kept: number
  withdrawn: number
  /** Root could not be resolved; row left bound and counted rather than guessed at. */
  skippedUnresolved: number
}

/** A class named `name` declared by `cls` or inherited from it. */
function memberClass(ctx: Ctx, cls: ClassSym, name: string): ClassSym | null {
  for (const c of [cls, ...ancestors(ctx, cls).values()]) {
    for (const s of ctx.members.get(c.id)?.get(name) ?? []) {
      const cc = ctx.classById.get(String(s.id))
      if (cc) return cc
    }
  }
  return null
}

type QualifiedBaseVerdict =
  | { verdict: "keep"; reason: string }
  | { verdict: "mismatch"; reason: string }
  | { verdict: "unknown"; reason: string }

function resolveQualifiedBase(
  ctx: Ctx,
  sourceRel: string,
  line: number,
  qualified: string,
  targetName: string,
  targetId: string,
  targetOwnerId: string,
  targetFileRel: string,
): QualifiedBaseVerdict {
  const segs = qualified.split(".").map((x) => x.trim()).filter((x) => x.length > 0)
  if (segs.length < 2) return { verdict: "unknown", reason: "qualified-has-no-dot" }
  const root = segs[0]!
  const leaf = segs[segs.length - 1]!
  const mid = segs.slice(1, segs.length - 1)
  if (leaf !== targetName) return { verdict: "unknown", reason: "qualified-leaf-differs-from-target" }

  const rootType = resolveName(ctx, sourceRel, line, root, null)
  if (!rootType) return { verdict: "unknown", reason: "root-not-bound-in-source-file" }

  const leafMatches = (finalCls: ClassSym): QualifiedBaseVerdict => {
    if (finalCls.id === targetId || finalCls.id === targetOwnerId) {
      return { verdict: "keep", reason: "qualified-chain-reaches-target" }
    }
    const targetCls = ctx.classById.get(targetId) ?? (targetOwnerId ? ctx.classById.get(targetOwnerId) : undefined)
    if (targetCls && classCompatible(ctx, finalCls, targetCls)) {
      return { verdict: "keep", reason: "qualified-chain-reaches-ancestor-of-target" }
    }
    return { verdict: "mismatch", reason: "qualified-chain-names-a-different-class" }
  }

  if (rootType.kind === "class") {
    let cur: ClassSym | null = rootType.cls
    for (const seg of mid) {
      cur = memberClass(ctx, cur, seg)
      if (!cur) return { verdict: "mismatch", reason: "qualified-chain-member-not-declared" }
    }
    // The final segment must name a member class of the walked class (`Outer.Comparator`).
    const finalCls = cur ? memberClass(ctx, cur, leaf) : null
    if (!finalCls) return { verdict: "mismatch", reason: "qualified-chain-leaf-not-declared" }
    return leafMatches(finalCls)
  }

  if (rootType.kind === "module") {
    const files = rootType.files
    if (files.size === 0) {
      return { verdict: "mismatch", reason: "qualified-root-names-an-external-module" }
    }
    if (files.has(targetFileRel)) {
      return { verdict: "keep", reason: "qualified-root-module-owns-the-target-file" }
    }
    // A project module root while the target is the SOURCE file's own namesake: the
    // base is a different module's class, so the local binding is the decoy.
    if (targetFileRel === sourceRel) {
      return { verdict: "mismatch", reason: "qualified-root-names-a-project-module-not-the-source-file" }
    }
    if (mid.length > 0) {
      // `pkg.Outer.Comparator` where the import names `pkg`: look the first middle
      // segment up as a class in the module's files, then walk the rest.
      let cur: ClassSym | null = null
      for (const f of files) {
        for (const s of ctx.symbolsByFile.get(f)?.get(mid[0]!) ?? []) {
          const c = ctx.classById.get(String(s.id))
          if (c) { cur = c; break }
        }
        if (cur) break
      }
      if (!cur) return { verdict: "unknown", reason: "qualified-module-middle-not-resolved" }
      for (const seg of mid.slice(1)) {
        cur = memberClass(ctx, cur, seg)
        if (!cur) return { verdict: "mismatch", reason: "qualified-chain-member-not-declared" }
      }
      const finalCls = memberClass(ctx, cur, leaf)
      if (!finalCls) return { verdict: "mismatch", reason: "qualified-chain-leaf-not-declared" }
      return leafMatches(finalCls)
    }
    return { verdict: "unknown", reason: "module-root-target-elsewhere" }
  }

  return { verdict: "unknown", reason: "root-is-not-a-class-or-module" }
}

/**
 * Withdraw Python `extends`/`implements` rows bound to a local namesake when
 * `metadata.qualified` names a different declaration (PY-R-007).
 *
 * Idempotent: a withdrawn row loses `bindingBasis` and `target_symbol_id`, so a
 * second run selects none of it. Safe to call after resolution on every index
 * and on the bounded refresh path.
 */
export function applyPythonQualifiedBaseRefusal(
  rawDb: any,
  projectId: string,
  options: { apply?: boolean; corpusRoot?: string } = {},
): PythonQualifiedBaseRefusalResult {
  const out: PythonQualifiedBaseRefusalResult = {
    scanned: 0,
    kept: 0,
    withdrawn: 0,
    skippedUnresolved: 0,
  }
  const apply = options.apply !== false
  const root = options.corpusRoot ?? deriveRoot(rawDb, projectId)
  if (!root) return out

  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.line_number AS line, r.metadata AS md,
              ss.id AS ssid, ss.file_id AS sfid, ss.owner_symbol_id AS sowner,
              ts.id AS tsid, ts.name AS tname, ts.file_id AS tfid,
              ts.owner_symbol_id AS towner
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file sf ON sf.id = ss.file_id
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
        WHERE r.project_id = ?
          AND r.relationship_type IN ('extends','implements')
          AND r.target_symbol_id IS NOT NULL
          AND COALESCE(sf.language, '') = 'python'
          AND json_extract(COALESCE(r.metadata, '{}'), '$.qualified') IS NOT NULL`,
    )
    .all(projectId) as any[]

  const ctx = buildCtx(rawDb, projectId, root)
  loadImports(ctx)

  const withdraw = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = NULL, is_cross_file = 0,
            metadata = json_set(
              json_remove(COALESCE(metadata, '{}'), '$.bindingBasis'),
              '$.bindingPolicy', ?,
              '$.withdrawalReasonCode', ?,
              '$.withdrawnTargetSymbolId', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`,
  )

  for (const r of rows) {
    let md: Record<string, any> = {}
    try {
      md = JSON.parse(String(r.md ?? "{}"))
    } catch {
      continue
    }
    const qualified = String(md?.qualified ?? "")
    if (!qualified.includes(".")) continue
    const basis = typeof md?.bindingBasis === "string" ? md.bindingBasis : ""
    if (!QUALIFIED_BASE_NAME_ARMS.has(basis)) continue
    out.scanned++

    const sfRel = ctx.fileRelById.get(String(r.sfid))
    const tfRel = ctx.fileRelById.get(String(r.tfid))
    if (!sfRel || !tfRel) {
      out.skippedUnresolved++
      continue
    }
    const verdict = resolveQualifiedBase(
      ctx,
      sfRel,
      Number(r.line ?? 0),
      qualified,
      String(r.tname ?? ""),
      String(r.tsid),
      String(r.towner ?? ""),
      tfRel,
    )
    if (verdict.verdict === "keep") {
      out.kept++
      continue
    }
    if (verdict.verdict === "unknown") {
      out.skippedUnresolved++
      continue
    }
    out.withdrawn++
    if (apply) {
      withdraw.run(
        PYTHON_QUALIFIED_BASE_POLICY,
        verdict.reason,
        String(r.tsid),
        String(r.id),
        projectId,
      )
    }
  }
  return out
}

/**
 * PY-B-013: why `deriveRoot` returned null, for an operator-facing log line.
 *
 * The receiver-root and qualified-base guards fail CLOSED when the corpus root cannot be
 * derived — they withdraw nothing rather than guess — but a silent zero is indistinguishable
 * from "this project had no rows to examine". This names the cause so the caller can log it
 * instead of leaving the guard's inaction unexplained.
 */
export function describeRootFailure(rawDb: any, projectId: string): string | null {
  let row: any
  try {
    row = rawDb
      .prepare(`SELECT path, relative_path FROM brain_file WHERE project_id = ? ORDER BY relative_path LIMIT 1`)
      .get(projectId)
  } catch {
    return "brain_file could not be read"
  }
  if (!row) return "the project has no brain_file rows"
  if (!row.path) return `brain_file ${String(row.relative_path ?? "?")} records no absolute path`
  if (!row.relative_path) return "brain_file row records no relative_path"
  if (!String(row.path).endsWith(String(row.relative_path))) {
    return `brain_file.path (${String(row.path)}) does not end in relative_path (${String(row.relative_path)})`
  }
  return null
}

/** Reconstruct the corpus root from the store's own recorded absolute paths. */
export function deriveRoot(rawDb: any, projectId: string): string | null {
  let row: any
  try {
    row = rawDb
      .prepare(`SELECT path, relative_path FROM brain_file WHERE project_id = ? AND path IS NOT NULL LIMIT 1`)
      .get(projectId)
  } catch {
    return null
  }
  if (!row || !row.path || !row.relative_path) return null
  if (!String(row.path).endsWith(String(row.relative_path))) return null
  const root = String(row.path)
    .slice(0, String(row.path).length - String(row.relative_path).length)
    .replace(/\/+$/, "")
  return root.length > 0 ? root : null
}
