/**
 * TYPESCRIPT — A NAME THE LANGUAGE'S OWN LIBRARY DECLARES IS AN EXTERNAL DEPENDENCY,
 * NOT A RESOLUTION FAILURE. This module supplies the missing store-side arm.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE DEFECT
 *
 * A TypeScript file writes `: WheelEvent`, `: Navigator`, `Date.now()` and `new Uint8Array(n)`
 * without importing anything, because the TYPE SCRIPT LANGUAGE ITSELF declares those names in its
 * standard library (`lib.dom.d.ts`, `lib.es5.d.ts`, …). The store-side resolver sees an unbound
 * name, looks for a project declaration called `WheelEvent`, finds none, and leaves the row with
 * no `target_symbol_id` and NO `bindingPolicy` and NO `externalReason`.
 *
 * The coverage contract reads exactly that combination (`script/m14/axis-b-type-coverage.ts`) as
 * INTERNAL_UNRESOLVED — the only column that means "nobody has looked". Measured on the
 * vscode-complete store, TypeScript's GAP is 6,947 rows, and the largest slice of it is this
 * class: 3,168 rows whose name is declared by a TypeScript lib file and by nothing in the project.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THE VOCABULARY ISDERIVED AND NOT TYPED IN
 *
 * A hand-written list of DOM interface names would be a second, drifting copy of a spec that
 * already ships with the compiler. So the vocabulary is READ from the TypeScript package's own
 * `lib.*.d.ts` files at call time and every claim CITES the file and the name it found there —
 * `externalProof` names `typescript lib.dom.d.ts`, so a reader can open the same file and check.
 * If the package is not installed the pass DECLINES (returns `vocabulary: "unavailable"`) rather
 * than guessing: an absent proof is not a proof.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE THREE GUARDS, EACH OF WHICH MEASURABLY COSTS ROWS
 *
 * 1. IT NEVER TOUCHES A BOUND ROW, and never touches a row another arm already classified.
 *    Every statement is scoped `target_symbol_id IS NULL` and to rows whose `bindingPolicy`,
 *    `isExternalTarget` and `externalReason` are ALL absent, so `resolved` cannot move. The first
 *    attempt at a guard here was a PROJECT-WIDE name test ("does any project symbol bear this
 *    name?") and it was WRONG: it refuted `Date.getTime` because an unrelated file declares a
 *    symbol called `Date`. A global is shadowed by a LOCAL declaration, not by a distant one.
 *
 * 2. IT REQUIRES THAT THE CALLING FILE DOES NOT SHADOW THE NAME. A file that declares `Date` or
 *    imports `WheelEvent` from a module means its own binding, not the ambient global — the claim
 *    would be false. The pass reads BOTH the file's declared names and its import bindings, and
 *    skips the row when either contains the name. Measured: this guard refuses **532 rows** that
 *    the vocabulary would otherwise have claimed, which is the price of the claim being true.
 *
 * 3. IT CLAIMS ONLY WHAT THE LIBRARY ACTUALLY DECLARES. The vocabulary is the set of `interface`/
 *    `type`/`class`/`var`/`function` names in the shipped lib files — 1,922 names. A name that is
 *    not in it (`ProtocolURI`, `ISessionFileDiff`, `loadAddon`) is NOT claimed, even though it
 *    looks like a type, because those are project code published under an alias and declaring them
 *    external would be the false-external defect this campaign keeps finding in other lanes.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * ORDERING
 *
 * This is a DECLARATION, not a binding: it only re-labels rows that resolution already examined
 * and could not bind, so it must run AFTER every resolution arm — the same position (and for the
 * same reason) as `declareAnalyzerAssertedExternals`, whose header states the rule: running
 * earlier would let it claim rows a later arm might still have bound.
 *
 * IDEMPOTENT: the eligibility predicate requires a row to carry no policy at all, and a claimed
 * row now carries one, so a second run selects nothing.
 */

import { readFileSync } from "node:fs"

/**
 * The lib files whose declarations form the vocabulary, ROOTS only.
 *
 * THE HAND-WRITTEN LIST WAS INCOMPLETE (TS-B2-001). It named fifteen libs and missed the
 * ones the default `es2022` target actually loads: `lib.es2020.bigint` (`BigInt`,
 * `BigInt64Array`), `lib.es2021.weakref` (`WeakRef`, `FinalizationRegistry`),
 * `lib.es2017.sharedmemory` (`Atomics`, `SharedArrayBuffer`), `lib.es2018.asynciterable`
 * (`AsyncIterator`) and `lib.es2015.proxy` (`Proxy`). Measured: 104 of the 2,026 names the
 * shipped libs declare were absent, and those names are exactly the ones an unimported
 * global reference binds. The vocabulary is now DERIVED by following each root's own
 * `/// <reference lib="…" />` closure, so it can never again drift from what the compiler
 * loads for the same target. `lib.es2022.full` is the default target and already pulls
 * `lib.dom`, `lib.dom.iterable`, `lib.dom.asynciterable`, `lib.scripthost` and every ES
 * lib in the chain; listing it is the one declaration that needs to stay current.
 */
const LIB_ROOTS = ["lib.es2022.full", "lib.esnext.full", "lib.dom"] as const

/** The reference libs one file pulls in, read with string helpers (no new regex literals in
 *  this lane): `/// <reference lib="x" />` -> `["x"]`. */
function referencedLibs(text: string): string[] {
  const out: string[] = []
  const marker = "/// <reference lib="
  let i = text.indexOf(marker)
  while (i >= 0) {
    let j = i + marker.length
    const quote = text[j]
    if (quote === '"' || quote === "'") {
      const end = text.indexOf(quote, j + 1)
      if (end > j + 1) {
        const name = text.slice(j + 1, end).trim()
        if (name.length > 0) out.push(name)
      }
    }
    i = text.indexOf(marker, i + marker.length)
  }
  return out
}

/** Close the roots over their own `reference lib` edges. Bounded: a lib graph is small and
 *  acyclic by construction; a hard visit cap keeps a malformed file from looping.
 *
 *  A `reference lib` name is the SHORT spelling (`es2022`, `dom`); the file is `lib.es2022.d.ts`.
 *  The first version compared the short name against `lib.es2022` and closed NOTHING — the
 *  vocabulary shrank to 1,762 names. The short name is normalised to the file stem here. */
function libClosure(): string[] {
  const seen = new Set<string>()
  const queue: string[] = [...LIB_ROOTS]
  while (queue.length > 0 && seen.size < 256) {
    const lib = queue.pop()!
    if (seen.has(lib)) continue
    seen.add(lib)
    let text: string
    try {
      text = readFileSync(new URL(`../../node_modules/typescript/lib/${lib}.d.ts`, import.meta.url), "utf8")
    } catch {
      continue
    }
    for (const ref of referencedLibs(text)) {
      const stem = ref.startsWith("lib.") ? ref : `lib.${ref}`
      if (!seen.has(stem)) queue.push(stem)
    }
  }
  return [...seen]
}

export interface TypeScriptLibExternalResult {
  /** Rows the eligibility predicate selected. */
  scanned: number
  /** Rows declared external because a lib file declares their name. */
  declared: number
  /** Rows skipped because the CALLING FILE declares or imports the same name (guard 2). */
  shadowedBySourceFile: number
  /** Rows whose name the vocabulary does not declare. */
  notInVocabulary: number
  /** Where the vocabulary came from, so a zero is answerable rather than mysterious. */
  vocabulary: "derived" | "unavailable"
  /** How many distinct names the vocabulary held. */
  vocabularySize: number
}

/** The policy written. A declared external is its own column in the contract, never by-design. */
export const TS_LIB_EXTERNAL_POLICY = "declared-external"

/**
 * The lib vocabulary names map `name -> citing lib file`, or null when no lib could be read.
 * Exported so the TypeScript external-receiver disposition can cite the same vocabulary for a
 * member call on a lib global (`Math.max`, `Object.keys`, `document.createElement`): the
 * declaration lives in the language's own library and no project symbol can be its target.
 */
export function typescriptLibVocabulary(): { names: Map<string, string>; size: number } | null {
  return loadVocabulary()
}

/**
 * RECEIVER TYPES -> THE LIB INTERFACE WHOSE MEMBER SET THEY CARRY.
 *
 * The lib-global arm only covers a member call on a lib GLOBAL (`Math.max`,
 * `document.createElement`). A typed PARAMETER (`components: Plugin[]`, `name: string`,
 * `value: string`) is equally language-known: `components.forEach` is `Array.prototype.forEach`
 * and `name.startsWith` is `String.prototype.startsWith`, because the array/string element or
 * text types are the compiler's own, not the project's. The receiver's type annotation is
 * already stored on the enclosing symbol (`brain_symbol.parameters`), so the class is decidable
 * WITHOUT guessing:
 *
 *   - `string` / `String` / `'a' | 'b'` string-literal unions  -> String members;
 *   - `T[]` / `Array<T>` / `ReadonlyArray<T>` / tuple `[A, B]` -> Array members;
 *   - a member name present in that interface's OWN method declarations (parsed from the
 *     shipped lib files, never a hand list).
 *
 * This returns the receiver-kind -> member-name-set map for the interfaces that carry the
 * common prototype methods. Unknown receiver types contribute nothing.
 */
export interface TypeScriptLibMemberSets {
  /** member spelling -> the lib interfaces that declare it as a method */
  byName: Map<string, Set<string>>
  /** how many (interface, member) entries were read */
  entries: number
}

/** The interface names whose prototype methods cover the typed receiver classes. */
const LIB_MEMBER_INTERFACES = [
  "Array", "ReadonlyArray", "String", "Number", "Boolean", "Date", "Map", "Set", "WeakMap",
  "WeakSet", "Promise", "RegExp", "Function", "URL", "URLSearchParams", "Headers", "FormData",
  "HTMLElement", "Element", "Node", "Event", "Document", "Window", "CSSStyleDeclaration",
  "Blob", "File",
] as const

let memberSetsCache: TypeScriptLibMemberSets | null | undefined

/** Parse the interface's own `name(...)` method declarations from its lib file (string ops,
 *  no regex literal). Depth-tracked so nested object types do not leak names. */
function interfaceMemberNames(text: string, intf: string): string[] {
  const out: string[] = []
  const marker = `interface ${intf}`
  let from = 0
  while (true) {
    const at = text.indexOf(marker, from)
    if (at < 0) break
    const before = at === 0 ? "\n" : text[at - 1]!
    const after = text[at + marker.length] ?? ""
    if (before !== "\n" || (after !== " " && after !== "<" && after !== "{" && after !== "\n" && after !== "\r")) {
      from = at + 1
      continue
    }
    const open = text.indexOf("{", at)
    if (open < 0) break
    let depth = 0
    let seg = ""
    let i = open
    for (; i < text.length; i++) {
      const ch = text[i]!
      if (ch === "{") { depth++; if (depth === 1) { seg = ""; continue } }
      if (ch === "}") { depth--; if (depth === 0) break }
      if (depth === 1) seg += ch
    }
    // Strip comments with string scans; then read identifier-followed-by-( at depth 0.
    let body = ""
    for (let k = 0; k < seg.length; k++) {
      if (seg[k] === "/" && seg[k + 1] === "*") {
        const close = seg.indexOf("*/", k + 2)
        if (close < 0) break
        body += " "
        k = close + 1
        continue
      }
      if (seg[k] === "/" && seg[k + 1] === "/") {
        const nl = seg.indexOf("\n", k + 2)
        if (nl < 0) break
        k = nl
        continue
      }
      body += seg[k]
    }
    let d2 = 0
    let idx = 0
    while (idx < body.length) {
      const ch = body[idx]!
      if (ch === "{") { d2++; idx++; continue }
      if (ch === "}") { d2--; idx++; continue }
      const isStart = (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || ch === "_" || ch === "$"
      if (d2 === 0 && isStart) {
        let j = idx
        while (j < body.length) {
          const cj = body[j]!
          const ok = (cj >= "a" && cj <= "z") || (cj >= "A" && cj <= "Z") || (cj >= "0" && cj <= "9") || cj === "_" || cj === "$"
          if (!ok) break
          j++
        }
        const id = body.slice(idx, j)
        if (body[j] === "(" || (body[j] === "?" && body[j + 1] === "(")) out.push(id)
        idx = j
        continue
      }
      idx++
    }
    from = at + 1
  }
  return out
}

/** member spelling -> the lib interfaces that declare it as a method, or null when no lib
 *  could be read. Cached for the process (same access pattern as the lib vocabulary). */
export function typescriptLibMemberSets(): TypeScriptLibMemberSets | null {
  if (memberSetsCache !== undefined) return memberSetsCache
  const byName = new Map<string, Set<string>>()
  let entries = 0
  let readAny = false
  for (const lib of libClosure()) {
    let text = ""
    try {
      text = readFileSync(new URL(`../../node_modules/typescript/lib/${lib}.d.ts`, import.meta.url), "utf8")
    } catch {
      continue
    }
    readAny = true
    for (const intf of LIB_MEMBER_INTERFACES) {
      for (const m of interfaceMemberNames(text, intf)) {
        if (!byName.has(m)) byName.set(m, new Set())
        const set = byName.get(m)!
        if (!set.has(intf)) { set.add(intf); entries++ }
      }
    }
  }
  memberSetsCache = readAny ? { byName, entries } : null
  return memberSetsCache
}

/**
 * ALL lib interfaces' OWN member names + `extends` bases, parsed from the shipped lib files.
 * Heritage-aware: `HTMLElement.contains` is inherited through
 * `HTMLElement extends Element extends Node extends EventTarget`, and a member reached through
 * that chain is still declared by the TypeScript library — no project symbol can own it.
 */
interface LibInterfaceShape {
  members: Set<string>
  bases: string[]
}
let libInterfacesCache: Map<string, LibInterfaceShape> | null | undefined

function parseLibInterfaces(): Map<string, LibInterfaceShape> | null {
  if (libInterfacesCache !== undefined) return libInterfacesCache
  const shapes = new Map<string, LibInterfaceShape>()
  let readAny = false
  for (const lib of libClosure()) {
    let text = ""
    try {
      text = readFileSync(new URL(`../../node_modules/typescript/lib/${lib}.d.ts`, import.meta.url), "utf8")
    } catch {
      continue
    }
    readAny = true
    // Find every `interface Name<...>? extends A, B {` at a line start (string scan, no regex).
    let at = 0
    while (true) {
      const hdr = text.indexOf("interface ", at)
      if (hdr < 0) break
      const before = hdr === 0 ? "\n" : text[hdr - 1]!
      if (before !== "\n") { at = hdr + 1; continue }
      let i = hdr + "interface ".length
      let name = ""
      while (i < text.length) {
        const c = text[i]!
        const ok = (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || (c >= "0" && c <= "9") || c === "_" || c === "$"
        if (!ok) break
        name += c
        i++
      }
      if (!name) { at = hdr + 1; continue }
      // Skip a generic parameter list `<...>`.
      while (i < text.length && (text[i] === " " || text[i] === "\t")) i++
      if (text[i] === "<") {
        let depth = 0
        for (; i < text.length; i++) {
          if (text[i] === "<") depth++
          else if (text[i] === ">") { depth--; if (depth === 0) { i++; break } }
        }
      }
      while (i < text.length && (text[i] === " " || text[i] === "\t" || text[i] === "\n" || text[i] === "\r")) i++
      const bases: string[] = []
      if (text.startsWith("extends ", i)) {
        const open = text.indexOf("{", i)
        if (open < 0) break
        const baseText = text.slice(i + "extends ".length, open)
        for (const part of baseText.split(",")) {
          let b = part.trim()
          const lt = b.indexOf("<")
          if (lt >= 0) b = b.slice(0, lt).trim()
          if (b.length > 0 && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(b)) bases.push(b)
        }
        i = open
      }
      if (text[i] !== "{") { at = hdr + 1; continue }
      // Depth-track the body.
      let depth = 0
      let seg = ""
      let j = i
      for (; j < text.length; j++) {
        const ch = text[j]!
        if (ch === "{") { depth++; if (depth === 1) { seg = ""; continue } }
        if (ch === "}") { depth--; if (depth === 0) break }
        if (depth === 1) seg += ch
      }
      // Strip comments (string scans) and read depth-0 member declarations.
      let body = ""
      for (let k = 0; k < seg.length; k++) {
        if (seg[k] === "/" && seg[k + 1] === "*") { const c = seg.indexOf("*/", k + 2); if (c < 0) break; body += " "; k = c + 1; continue }
        if (seg[k] === "/" && seg[k + 1] === "/") { const n = seg.indexOf("\n", k + 2); if (n < 0) break; k = n; continue }
        body += seg[k]
      }
      const members = new Set<string>()
      let d2 = 0
      let idx = 0
      while (idx < body.length) {
        const ch = body[idx]!
        if (ch === "{") { d2++; idx++; continue }
        if (ch === "}") { d2--; idx++; continue }
        const isStart = (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || ch === "_" || ch === "$"
        if (d2 === 0 && isStart) {
          let jj = idx
          while (jj < body.length) {
            const cj = body[jj]!
            const ok = (cj >= "a" && cj <= "z") || (cj >= "A" && cj <= "Z") || (cj >= "0" && cj <= "9") || cj === "_" || cj === "$"
            if (!ok) break
            jj++
          }
          const id = body.slice(idx, jj)
          // A METHOD (`id(` / `id?(`), a PROPERTY (`id:` / `id?:`), or a readonly property
          // (`readonly id:`) — the name is a member declaration either way. A `new (...)` or a
          // call signature has no name before `(`, so it is skipped naturally.
          let after = jj
          if (body[after] === "?") after++
          const next = body[after] ?? ""
          if (next === "(" || next === ":") members.add(id)
          idx = jj
          continue
        }
        idx++
      }
      const prev = shapes.get(name)
      if (prev) {
        for (const m of members) prev.members.add(m)
        for (const b of bases) if (!prev.bases.includes(b)) prev.bases.push(b)
      } else shapes.set(name, { members, bases })
      at = j + 1
    }
  }
  libInterfacesCache = readAny ? shapes : null
  return libInterfacesCache
}

/** The full member set (own + inherited) of a lib interface, or null when `owner` is not a lib
 *  interface. Bounded by a visited set and a hard depth so a cyclic/odd declaration cannot loop. */
export function typescriptLibInterfaceMembers(owner: string): Set<string> | null {
  if (!owner) return null
  const shapes = parseLibInterfaces()
  if (!shapes || !shapes.has(owner)) return null
  const out = new Set<string>()
  const seen = new Set<string>()
  const queue: string[] = [owner]
  while (queue.length > 0 && seen.size < 256) {
    const cur = queue.pop()!
    if (seen.has(cur)) continue
    seen.add(cur)
    const shape = shapes.get(cur)
    if (!shape) continue
    for (const m of shape.members) out.add(m)
    for (const b of shape.bases) if (shapes.has(b) && !seen.has(b)) queue.push(b)
  }
  return out
}

/** The `externalReason` value, so the class is greppable in the store. */
export const TS_LIB_EXTERNAL_REASON = "typescript-stdlib-declaration"

type Vocabulary = { names: Map<string, string>; size: number }

/**
 * Read the vocabulary from the installed TypeScript lib files.
 *
 * Returns null when no lib file could be read — the caller then declines the whole pass. That is
 * deliberate: a declaration without a citation is prose, and this pass exists to stop exactly that
 * kind of unreviewable claim.
 */
function loadVocabulary(): Vocabulary | null {
  const names = new Map<string, string>()
  let readAny = false
  for (const lib of libClosure()) {
    let text: string
    try {
      text = readFileSync(new URL(`../../node_modules/typescript/lib/${lib}.d.ts`, import.meta.url), "utf8")
    } catch {
      continue
    }
    readAny = true
    for (const m of text.matchAll(/^(?:declare\s+)?(?:interface|type|class|var|function)\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm)) {
      const name = m[1]!
      if (!names.has(name)) names.set(name, `typescript ${lib}.d.ts`)
    }
  }
  if (!readAny) return null
  return { names, size: names.size }
}

/**
 * Declare external the TypeScript rows whose name the language's own library declares.
 *
 * @param rawDb a better-sqlite3-shaped handle (`prepare`/`run`).
 * @param projectId the project whose rows are examined.
 * @param languages language scope; defaults to `["typescript","tsx"]`. Scoping exists because a
 *        vocabulary derived for one language's library must not be applied to another's — the rule
 *        that made kotlin's owner tier settle 0 rows while java's settled 984.
 */
export function applyTypeScriptLibExternalDeclaration(
  rawDb: any,
  projectId: string,
  languages: readonly string[] = ["typescript", "tsx"],
): TypeScriptLibExternalResult {
  const out: TypeScriptLibExternalResult = {
    scanned: 0,
    declared: 0,
    shadowedBySourceFile: 0,
    notInVocabulary: 0,
    vocabulary: "unavailable",
    vocabularySize: 0,
  }

  const vocab = loadVocabulary()
  if (!vocab) return out
  out.vocabulary = "derived"
  out.vocabularySize = vocab.size

  const langList = languages.length > 0 ? [...languages] : []
  const langSql = langList.length > 0 ? `(${langList.map(() => "?").join(",")})` : `('typescript','tsx')`

  /**
   * The candidate rows.
   *
   * TWO SOURCE SHAPES, because the store holds both and an arm written for one silently misses the
   * other (this campaign's most repeated defect):
   *   - a row whose source is a DECLARATION  -> language from its source file;
   *   - a row whose source is a FILE         -> language from the extension in its own id.
   * A file-level row has no `brain_symbol` row to join, so it is selected by its id's own shape.
   */
  const candidates = rawDb
    .prepare(
      `SELECT r.id AS id, r.relationship_type AS kind, r.target_external AS leaf,
              json_extract(r.metadata, '$.owner') AS owner,
              sf.relative_path AS srcpath
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file   sf ON sf.id = ss.file_id
        WHERE r.project_id = ?
          AND lower(sf.language) IN ${langSql}
          AND r.target_symbol_id IS NULL
          AND COALESCE(json_extract(r.metadata, '$.bindingPolicy') IS NOT NULL, 0) = 0
          AND COALESCE(json_extract(r.metadata, '$.isExternalTarget') IS NOT NULL, 0) = 0
          AND COALESCE(json_extract(r.metadata, '$.externalReason') IS NOT NULL, 0) = 0
          AND COALESCE(r.target_external, '') <> ''`,
    )
    .all(projectId, ...(langList.length > 0 ? langList : [])) as any[]

  const fileLevelRows = rawDb
    .prepare(
      `SELECT r.id AS id, r.relationship_type AS kind, r.target_external AS leaf,
              json_extract(r.metadata, '$.owner') AS owner,
              substr(r.id, 51) AS rest
         FROM brain_relationship r
        WHERE r.project_id = ?
          AND substr(r.id, 41, 10) = ':rel:file:'
          AND (lower(substr(r.id, 51)) LIKE '%.ts:%' OR lower(substr(r.id, 51)) LIKE '%.tsx:%')
          AND r.target_symbol_id IS NULL
          AND COALESCE(json_extract(r.metadata, '$.bindingPolicy') IS NOT NULL, 0) = 0
          AND COALESCE(json_extract(r.metadata, '$.isExternalTarget') IS NOT NULL, 0) = 0
          AND COALESCE(json_extract(r.metadata, '$.externalReason') IS NOT NULL, 0) = 0
          AND COALESCE(r.target_external, '') <> ''`,
    )
    .all(projectId) as any[]

  for (const r of fileLevelRows) {
    const leaf = String(r.leaf ?? "")
    const marker = `:${leaf}:${r.kind}:`
    const at = String(r.rest ?? "").indexOf(marker)
    r.srcpath = at >= 0 ? String(r.rest).slice(0, at) : null
  }

  /**
   * names each source FILE declares and imports — guard 2. A file that binds the name itself means
   * its own binding, so the ambient global is not what the line refers to.
   */
  const declaredByFile = new Map<string, Set<string>>()
  const importedByFile = new Map<string, Set<string>>()
  const addTo = (m: Map<string, Set<string>>, path: string, name: string) => {
    if (!path || !name) return
    let s = m.get(path)
    if (!s) { s = new Set(); m.set(path, s) }
    s.add(name)
  }
  for (const row of rawDb
    .prepare(
      `SELECT f.relative_path AS p, s.name AS n
         FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
        WHERE s.project_id = ? AND lower(f.language) IN ${langSql}`,
    )
    .all(projectId, ...(langList.length > 0 ? langList : [])) as any[]) {
    addTo(declaredByFile, String(row.p ?? ""), String(row.n ?? ""))
  }
  for (const row of rawDb
    .prepare(
      `SELECT f.relative_path AS p, json_extract(ir.metadata,'$.alias') AS a,
              json_extract(ir.metadata,'$.importedBindings') AS ib, ir.target_external AS te
         FROM brain_relationship ir
         JOIN brain_symbol ss ON ss.id = ir.source_symbol_id
         JOIN brain_file   f  ON f.id = ss.file_id
        WHERE ir.project_id = ? AND ir.relationship_type = 'imports'`,
    )
    .all(projectId) as any[]) {
    const p = String(row.p ?? "")
    if (row.a) addTo(importedByFile, p, String(row.a))
    if (row.te) addTo(importedByFile, p, String(row.te).split(":").pop()!)
    try { for (const b of JSON.parse(String(row.ib ?? "[]"))) addTo(importedByFile, p, String(b)) } catch {}
  }
  for (const row of rawDb
    .prepare(
      `SELECT substr(ir.id, 51) AS rest, json_extract(ir.metadata,'$.importedBindings') AS ib,
              ir.target_external AS te
         FROM brain_relationship ir
        WHERE ir.project_id = ? AND ir.relationship_type = 'imports'
          AND substr(ir.id, 41, 10) = ':rel:file:'`,
    )
    .all(projectId) as any[]) {
    const leaf = String(row.te ?? "")
    const marker = `:${leaf}:imports:`
    const at = String(row.rest ?? "").indexOf(marker)
    if (at < 0) continue
    const p = String(row.rest).slice(0, at)
    addTo(importedByFile, p, leaf.split(":").pop()!)
    try { for (const b of JSON.parse(String(row.ib ?? "[]"))) addTo(importedByFile, p, String(b)) } catch {}
  }

  const declare = rawDb.prepare(
    `UPDATE brain_relationship
        SET metadata = json_set(COALESCE(metadata, '{}'),
              '$.isExternalTarget', 1,
              '$.externalReason', ?,
              '$.externalProof', ?,
              '$.externalProvenance', 'typescript-lib-external-declaration',
              '$.bindingPolicy', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )

  const leafOf = (raw: string): string => (raw.includes(":") ? raw.split(":").pop()! : raw)

  for (const r of [...candidates, ...fileLevelRows]) {
    out.scanned++
    const leaf = leafOf(String(r.leaf ?? ""))
    const owner = typeof r.owner === "string" && r.owner.length > 0 ? r.owner : null
    const path = String(r.srcpath ?? "")
    const localDecl = declaredByFile.get(path)
    const localImp = importedByFile.get(path)
    const shadowed = (n: string | null): boolean =>
      n !== null && (Boolean(localDecl?.has(n)) || Boolean(localImp?.has(n)))

    // An owner-carrying row (`Date.now`, `new Uint8Array().subarray`) is about the OWNER's type.
    // If the file shadows the owner the claim is false; otherwise the owner is the entity whose
    // declaration must be found in the library.
    let cite: string | undefined
    if (owner !== null && shadowed(owner)) { out.shadowedBySourceFile++; continue }
    if (owner !== null && vocab.names.has(owner)) cite = vocab.names.get(owner)
    else {
      if (shadowed(leaf)) { out.shadowedBySourceFile++; continue }
      cite = vocab.names.get(leaf)
    }
    if (!cite) { out.notInVocabulary++; continue }

    const ok = declare.run(
      TS_LIB_EXTERNAL_REASON,
      `the TypeScript standard library declares '${owner ?? leaf}' (${cite}); the calling file neither declares nor imports that name, so the reference is to the language's own declaration and no project symbol can be its target`,
      TS_LIB_EXTERNAL_POLICY,
      r.id,
      projectId,
    )
    if (Number(ok?.changes ?? 0) > 0) out.declared++
  }

  return out
}
