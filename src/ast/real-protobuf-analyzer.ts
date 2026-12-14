// PROTOBUF LANE — the pure-AST analyzer for Protobuf schemas (.proto).
// Author: Muhammad Ishaq Khan
// What this file is: parses the pinned tree-sitter-proto grammar and publishes the schema lane's
// symbols (finite messages, enums, services, rpcs, fields, oneofs, ranges) and the FIVE relationship
// types it actually emits: contains, imports, uses, exports and overrides. `calls`, `extends`,
// `implements` and `instantiates` are RULED grammar-absence for a schema language (a .proto declares
// declarations only) — see the spec's coverage.excluded block; a census showing any of them is a defect.
// THE `sourcePath` CLAIM KIND EXISTS PARTLY BECAUSE OF THIS LANE: its 581 unresolved MODULE PATHS were
// one of the three independent cases that forced that claim kind into existence — a path is a FILE, not
// a namespace, so a namespace claim cannot reach them. MEASURED after the claim landed (whole admitted
// .proto population, incoming gate): 2,923 claims verified, 997 of them against the project's own file
// list, with ext? = 0 and extFAIL = 0 — every path-shaped target is verified, none unreachable.
// Grammar: tree-sitter-proto, pinned as wasm/tree-sitter-protobuf.wasm.
// Docs / spec / fixtures / validations: docs/analyzers/protobuf.md ·
// script/m14/spec/protobuf-completeness.json · validation/m14/fixtures/protobuf/** ·
// validation/m14/verification/PROTOBUF-STATE.md.
// CO-EDIT LIST — when this file changes, review in the SAME pass: the docs above, the spec's node-type
// buckets + emission sites, the fixtures/expectations pinning a changed edge, and PROTOBUF-STATE.md.
// Shared registration/routing: src/ast/engine.ts (getAnalyzer) and src/ast/language-detection.ts.
import type { Node } from "web-tree-sitter"
import { ASTEngine } from "./engine"
import * as path from "node:path"
import { dirOf, fileClaimForTarget } from "./file-claim"

// ── M49.R2 (task-133): char scans replacing this lane's regex literals, with the proofs inline ──
// /^\s*package\s+/ — EXACT for this input: optional leading JS whitespace (the enumerable ES set), the
// literal word "package", then at least one JS whitespace. Scanned left to right; no backtracking is
// possible because the whitespace run is maximal and the word must follow it immediately.
const hasJsWhitespace = (c: number): boolean =>
  c === 9 || c === 10 || c === 11 || c === 12 || c === 13 || c === 32 || c === 160 || c === 5760 ||
  (c >= 8192 && c <= 8202) || c === 8232 || c === 8233 || c === 8239 || c === 8287 || c === 12288 || c === 65279
const stripPackagePrefix = (s: string): string => {
  let i = 0
  while (i < s.length && hasJsWhitespace(s.charCodeAt(i))) i++
  if (!s.startsWith("package", i)) return s
  i += 7
  if (i >= s.length || !hasJsWhitespace(s.charCodeAt(i))) return s
  while (i < s.length && hasJsWhitespace(s.charCodeAt(i))) i++
  return s.slice(i)
}
// /;\s*$/ — EXACT: strip trailing JS whitespace, then drop a final ';' if that is what is left.
const stripTrailingSemicolon = (s: string): string => {
  let e = s.length
  while (e > 0 && hasJsWhitespace(s.charCodeAt(e - 1))) e--
  if (e > 0 && s.charCodeAt(e - 1) === 59) e--
  return s.slice(0, e)
}
// /\/$/ — EXACT: at most ONE trailing '/' is removed (not a run: the literal has no `+`).
const stripOneTrailingSlash = (s: string): string => (s.endsWith("/") ? s.slice(0, -1) : s)
// /[/\\]/ — EXACT: includes '/' or '\\'.
const hasPathSeparator = (s: string): boolean => s.includes("/") || s.includes("\\")
// /^[a-z][a-z0-9+.-]*:/i — EXACT: `i` folds ASCII case, so the scan accepts either case for the first
// letter and the tail class, and requires the first ':' after the run (the class cannot hold ':').
const hasUriSchemePrefix = (s: string): boolean => {
  const isLetter = (c: number) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122)
  if (s.length === 0 || !isLetter(s.charCodeAt(0))) return false
  for (let i = 1; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c === 58) return true
    if (!isLetter(c) && !(c >= 48 && c <= 57) && c !== 43 && c !== 46 && c !== 45) return false
  }
  return false
}


/**
 * THE PROTOBUF DECLARATION SPEC for the project index — the fact this lane needs the indexer to hold
 * so its import-scope rule can accept a candidate ONLY WHEN THE PROJECT DECLARES IT.
 *
 * ## Why it exists at all
 *
 * `resolveViaImports` builds the right candidate and a guard that assumes a directory mirrors a
 * package discards it. That refusal is CORRECT given what it can see: a `.proto` directory need not
 * mirror its package (consul's `private/pbcommon` declares `hashicorp.consul.internal.common`), so a
 * rule that accepted the candidate unchecked would be a guess. The fix is not to soften the rule but
 * to give it something to see, and this spec is that something.
 *
 * ## Measured, before it was written
 *
 * PRICE (`validation/m14/fixtures/protobuf/tools/index-spec-pricing.mts`, whole corpus, 847 `.proto`
 * files across 21 repos):
 *   * the SOLIDITY default — what an `PROJECT_INDEX_EXTENSIONS` entry would use today, because
 *     `specByLang` has no protobuf entry — yields **0 names and 0 types** over the whole corpus. An
 *     entry without a spec indexes the right SHAPE and holds nothing;
 *   * this spec yields **8,048 names at ~18ms/file (~15–25s for the whole corpus)**, paid ONCE per
 *     project run before workers dispatch.
 *
 * ## The two traps this spec exists to avoid, each of which cost a measurement run
 *
 * 1. **THE GRAMMAR PUTS NO DECLARATION NAME IN A `name` FIELD.** `message Foo { }` is a `message`
 *    node whose FIRST NAMED CHILD is `message_name` (`enum`/`rpc`/`service` behave the same), and the
 *    index's generic extractor reads `childForFieldName("name")` — undefined for every one of them.
 *    A spec that lists only `typeNodes` therefore holds nothing at all.
 * 2. **`package` IS A SIBLING OF THE DECLARATION, NOT AN ANCESTOR.** A file is
 *    `source_file > (syntax, package, import…, message…)`, so walking parents upward never sees it.
 *    The first resolver written here produced 6,377 BARE names and the walk's candidate read ABSENT
 *    from the key space; reading the package from the ROOT's children is what makes the index speak
 *    the spelling the walk builds.
 *
 * `memberNodes` and `baseNodes` are required by the builder and are EMPTY ON PURPOSE: a protobuf
 * field is not a member of a TYPE the way a method is, and the language has no inheritance — which is
 * why this lane's `extends`/`implements` columns are empty. Borrowing Solidity's arrays would
 * fabricate structure the language does not have.
 */

export const PROTOBUF_DECLARATION_SPEC = {
  typeNodes: { message: "class", enum: "enum", service: "interface" },
  memberNodes: [] as string[],
  baseNodes: [] as string[],
  nameResolver: (n: Node): string => {
    // `namedChildren` is `(Node | null)[]` in this grammar's typings, so every read goes through a
    // null filter rather than a `!`: a null child here would be a parser artefact, not a declaration.
    const children = (n.namedChildren ?? []).filter((c): c is Node => c !== null && c !== undefined)
    const own = children.find((c) => String(c.type).endsWith("_name"))?.text
      ?? n.childForFieldName("name")?.text ?? ""
    if (own.length === 0) return ""
    let root: Node = n
    while (root.parent !== null && root.parent !== undefined) root = root.parent
    const rootChildren = (root.namedChildren ?? []).filter((c): c is Node => c !== null && c !== undefined)
    const packages: string[] = []
    for (const c of rootChildren) {
      if (String(c.type) !== "package") continue
      const text = stripTrailingSemicolon(stripPackagePrefix(String(c.text ?? ""))).trim()
      if (text.length > 0) packages.push(text)
    }
    return packages.length > 0 ? `${packages.join(".")}.${own}` : own
  },
}

/**
 * REAL PROTOBUF ANALYZER — pure tree-sitter AST extraction against the vendored,
 * patched and pinned `tree-sitter-proto` grammar (snake_case node types:
 * `source_file`, `message`, `enum`, `service`, `rpc`, `field`, `map_field`,
 * `oneof`, `oneof_field`, `enum_field`, `extend`, `import`, `package`, …).
 *
 * The grammar is vendored at `grammars/tree-sitter-proto/` and the node names
 * above are a CONTRACT, not an implementation detail: see that directory's
 * README for the eight patches and the one ruled construct. Three of those
 * patches added grammar fields that this analyzer depends on (`name` on a
 * group, `path` on an import, `value` on an edition), which is why the surface
 * here is a little richer than upstream's.
 *
 * ## Symbol contract (declaration nodes only — usages are relationships)
 *
 *   - `message`               → `class`  (a record type; nested types nest)
 *   - `enum`                  → `enum`
 *   - `service`               → `interface` (a contract of operations)
 *   - `rpc`                   → `method`, owned by its service, with the
 *                                request type as its single `parameter` and
 *                                the response type as its `returnType`
 *   - `field`, `map_field`,
 *     `oneof_field`           → `property`, owned by the enclosing message
 *   - `oneof`                 → `union`, owned by the enclosing message
 *   - `enum_field`            → `enum_member`, owned by the enum
 *   - `package`               → `namespace`
 *   - `syntax`, `edition`     → file metadata, not symbols
 *   - `option`, `reserved`,
 *     `extensions`            → metadata on the file or the owning message
 *
 * ## Relationship ontology
 *
 *   - `contains`  declaration → member. message→field, message→nested type,
 *                 message→oneof, enum→enum_field, service→rpc. There is
 *                 deliberately NO oneof→field edge: the message owns the field
 *                 and the oneof is a sibling grouping, so one edge meaning both
 *                 membership and grouping would make one edge mean two things. The
 *                 grouping travels as `metadata.oneof` on the field.
 *   - `uses`      declaration → referenced type. A field's declared type, a
 *                 map value type, a `oneof_field` type, and BOTH of an rpc's
 *                 request and response types. A SCALAR type is not a reference
 *                 and produces no edge.
 *   - `imports`   file → a file it depends on. The source is the importing
 *                 file's own identity — its `package` namespace symbol where it
 *                 declares one, its basename otherwise — and the target is the
 *                 path as written, because `protoc` resolves an import against
 *                 `-I` include roots this file is never told, so the TARGET is a
 *                 module path and is external by necessity. The SOURCE was
 *                 measured rather than assumed (pass 16): it was a basename,
 *                 which resolved at 0 of 1,565 module edges and was shared with
 *                 another corpus file on 967 of them. It is now the `package`
 *                 namespace this analyzer already publishes, so 1,560 of 1,565
 *                 (99.68%) resolve, and `metadata.moduleOwner` says which
 *                 spelling an edge used.
 *   - `exports`   file → a file it re-exports. `import public "x.proto"` is
 *                 BOTH a dependency and a republication, so it emits BOTH
 *                 edges: the two are separate facts, and pass 1's ruling that
 *                 `exports` alone suffices was overturned in pass 2.
 *   - `overrides` the later declaration of a FIELD SLOT. Protobuf has no
 *                 inheritance and no method to replace, so the only sense of
 *                 `overrides` the language reaches is two declarations in one
 *                 message claiming the same field number. The discriminator is
 *                 the NUMBER: same slot under two names is an override attempt,
 *                 one name across two slots replaces nothing. See `slotClaims`.
 *   - `extends` is deliberately NOT used. Proto's `extend Foo { … }` does not
 *     make the block a subclass of Foo — it adds FIELDS to Foo — so the honest
 *     edge is `Foo -contains-> field` with `metadata.viaExtension = true`, and
 *     the fields carry `ownerName` = the extended type. There is no
 *     inheritance in protobuf and no edge is invented for one.
 *
 * ## Extensions, and where this file stops
 *
 * A proto file splits a type across files with `extend`. An extension's members
 * are members of the EXTENDED type, so they are emitted with `ownerName` =
 * the extended type and `metadata.viaExtension = true` — the same ruling the
 * GraphQL analyzer makes for `extend type`. The block itself emits no symbol
 * of its own: emitting one would be a fabricated type, since the type already
 * has a declaration in the file that owns it.
 *
 * Reference resolution implements protobuf's own rule — a leading dot is
 * absolute, anything else is resolved from the innermost scope outward — but
 * only against the symbols THIS file declares. An unqualified reference to an
 * imported type, and a dotted one whose true owner lives in another file, fall
 * back to `<package>.<name>`. That is a real, declared boundary rather than a
 * silent guess: the resolution is correct within a file and correct for
 * absolute references, and only the cross-file dotted case can land on an
 * unresolved name. Resolution is by construction, not by a hardcoded scalar
 * list: a `type` node that contains a `message_or_enum_type` child is a
 * reference, and one with no named children is a scalar keyword.
 */
/**
 * THE RUNTIME'S OWN NAMESPACES, DECLARED AS THE EVIDENCE OF A NAMESPACE CLAIM (task-19).
 *
 * These are the namespaces this analyzer certifies as external when a type reference is not declared
 * in the file that writes it. They are carried ON THE EDGE (`metadata.languageNamespace`) so the
 * arbiter checks the target's leading segments against THIS LIST and never against the symbol table
 * (`script/m14/incoming-rule.ts`, `NAMESPACE_CLAIM_KEY`), and so widening the list is one reviewable
 * diff in this file.
 *
 * WHY EACH ENTRY IS HERE, from measurement rather than convenience:
 *   * `google.protobuf` — 904 of this lane's 971 unresolved `uses` name `google.protobuf.*`: the
 *     well-known types (`Timestamp`, `Struct`, `StringValue`, `Duration`, `FieldMask`, …) that the
 *     protobuf RUNTIME provides and no admitted corpus file declares. This is the class the claim
 *     exists for.
 *   * `google.api` · `gogoproto` · `protoc-gen-openapiv2` — the three namespaces this lane's
 *     unresolved `imports` name by path (`google/api/annotations.proto` 30, `gogoproto/gogo.proto` 22,
 *     `protoc-gen-openapiv2/options/annotations.proto` 30), i.e. the same runtime surface reached
 *     through type references.
 *
 * WHY THE ENTRIES ARE MULTI-SEGMENT, and this is the whole reason the rule grew a segment-boundary
 * matcher for its second adopter: the ROOT of `google.protobuf.Timestamp` is `google`, and `google`
 * is a namespace PROJECTS USE FOR THEIR OWN PACKAGES. MEASURED whole-corpus: of 3,608 `uses` targets
 * not declared in their own file, 2,637 (73.1%) ARE declared elsewhere in the same project — 810
 * under `k8s.*`, 441 under `controller.*`, 187 under `docker.*` and 534 under `google.*`. Declaring
 * `google` would have certified all of those as external.
 *
 * WHAT THIS LIST WOULD WRONGLY *REFUTE* IF SOMEONE NARROWED IT: any type reference whose namespace is
 * removed reads `externalRefuted`, which `extFAIL` counts against the lane — the reason the entries
 * are exactly the measured ones. WHAT IT WOULD WRONGLY *CERTIFY* IF SOMEONE WIDENED IT: a project
 * package whose namespace was added would have its cross-file references certified external. The list
 * is asymmetric in that way, and property 1 is the half that protects the graph.
 */
const PROTOBUF_EXTERNAL_NAMESPACES: readonly string[] = [
  "google.protobuf",
  "google.api",
  // `google.rpc` is the Google API's error-code/status surface (`google.rpc.Status`,
  // `google.rpc.Code`, `google/rpc/error_details.proto`), and it was missing from a list whose
  // job is exactly the runtime namespaces no admitted file declares FOR THE PROJECT THAT READS
  // THEM. MEASURED whole population before adding it
  // (validation/m14/fixtures/protobuf/measurements/claim-pricing.mts §A): the entry attaches to
  // 30 `uses` edges — 17 read in projects that do NOT ship `google/rpc` (docker 6,
  // waypoint 10, kubernetes 1) and are `unresolved` today, 13 read in `pb-googleapis`, which
  // DOES ship `google/rpc/status.proto` and where the edges resolve today. The 13 are the
  // `resolved -> extOK` shape §8.2 of `FOUR-CLAUSE-protobuf.md` already pre-authorized for
  // `google.protobuf` (415 such moves): a per-file analyzer cannot know which project it is in,
  // so a namespace claim is a statement about the LIST and the arbiter checks it against the
  // list — never the symbol table. Widening an array is a visible, reviewable act, which is
  // what makes the 13 acceptable in exchange for closing 17.
  "google.rpc",
  "gogoproto",
  "protoc-gen-openapiv2",
]

/** The declared namespace this target belongs to, or null. Segment-boundary matching, longest first. */
function protobufExternalNamespaceOf(target: string): string | null {
  if (target.length === 0) return null
  const segs = target.split(".")
  for (let n = segs.length; n >= 1; n--) {
    const cand = segs.slice(0, n).join(".")
    if (PROTOBUF_EXTERNAL_NAMESPACES.includes(cand)) return cand
  }
  return null
}

export class RealProtobufAnalyzer implements ASTEngine.LanguageAnalyzer {
  analyze(
    rootNode: Node,
    content: string,
    filePath: string,
    context?: ASTEngine.AnalyzeContext,
  ): Omit<ASTEngine.ParseResult, "language" | "metadata"> & {
    metadata?: Partial<ASTEngine.FileMetadata>
  } {
    const symbols: ASTEngine.UniversalSymbol[] = []
    const relationships: ASTEngine.UniversalRelationship[] = []
    const imports: ASTEngine.ImportInfo[] = []

    // ------------------------------------------------------ node plumbing
    const typeCache = new Map<number, string>()
    const idOf = (n: Node): number => (n as unknown as { id?: number }).id ?? -1
    const typeOf = (n: Node): string => {
      const id = idOf(n)
      const hit = typeCache.get(id)
      if (hit !== undefined) return hit
      const t = n.type
      typeCache.set(id, t)
      return t
    }
    /** Named children only. `n.children` includes nulls and anonymous tokens. */
    const kids = (n: Node): Node[] => {
      const out: Node[] = []
      for (const c of n.children) if (c && c.isNamed) out.push(c)
      return out
    }
    const firstOfType = (n: Node, t: string): Node | null => {
      for (const c of kids(n)) if (typeOf(c) === t) return c
      return null
    }
    const lineOf = (n: Node | null): number => (n ? n.startPosition.row + 1 : 0)
    /** A 1-based line for a byte offset, for the two places a range carries no line. */
    const lineOfOf = (startIndex: number): number => {
      let row = 1
      for (let i = 0; i < startIndex && i < content.length; i++) if (content.charCodeAt(i) === 10) row++
      return row
    }

    /**
     * Drop one layer of quoting by SLICING, not by a character-class replace.
     * Protobuf string literals are `"…"` or `'…'` and a bare identifier is not
     * quoted, so the check is a pair of single-character comparisons. A
     * `/["']/g` would be equivalent here and still a regex, and this analyzer
     * carries none — the same bar real-graphql-analyzer.ts holds.
     */
    const unquote = (s: string | undefined | null): string => {
      if (!s || s.length < 2) return s ?? ""
      const a = s[0]
      const b = s[s.length - 1]
      if ((a === '"' || a === "'") && a === b) return s.slice(1, -1)
      return s
    }
    /**
     * The anonymous token immediately before a child, or null.
     *
     * `prevSibling` does not exist on this binding, and the wrapper objects are
     * not identity-stable across `children` reads, so the child is located by
     * its byte span — startIndex/endIndex together are unique per node.
     */
    const prevSiblingOf = (parent: Node, child: Node): Node | null => {
      const all = parent.children
      for (let i = 0; i < all.length; i++) {
        const c = all[i]
        if (c && c.startIndex === child.startIndex && c.endIndex === child.endIndex) {
          return i > 0 ? all[i - 1] : null
        }
      }
      return null
    }

    // ------------------------------------------------------- doc comments
    // A proto doc comment is an own-line `comment` node immediately preceding a
    // declaration. A TRAILING comment (`int32 x = 1; // note`) is excluded by
    // testing that only whitespace precedes it on its own line — a byte scan,
    // not a regex — so it cannot be misattributed to the NEXT declaration.
    // `prevSibling` does not exist on this binding, so this is one pre-pass
    // rather than a backward walk per symbol.
    const docComments = new Map<number, string[]>()
    {
      const lineStarts: number[] = [0]
      for (let i = 0; i < content.length; i++) {
        if (content.charCodeAt(i) === 10) lineStarts.push(i + 1)
      }
      const onOwnLine = (n: Node): boolean => {
        const s = lineStarts[n.startPosition.row]
        if (s === undefined || s > n.startIndex) return true
        for (let i = s; i < n.startIndex; i++) {
          const c = content.charCodeAt(i)
          if (c !== 32 && c !== 9 && c !== 13) return false
        }
        return true
      }
      const stack: Node[] = [rootNode]
      while (stack.length) {
        const n = stack.pop()!
        let pending: string[] = []
        for (const c of n.children) {
          if (!c) continue
          if (typeOf(c) === "comment") {
            if (onOwnLine(c)) pending.push(c.text.trim())
            continue
          }
          if (pending.length && c.isNamed) {
            docComments.set(idOf(c), pending)
            pending = []
          }
          stack.push(c)
        }
      }
    }

    // -------------------------------------------------------------- ranges
    // 1-based, byte offsets. The range starts at the declaration's first
    // non-comment child, so a documented symbol's range points at the line
    // that actually contains its name (M59/#861).
    const nodeToRange = (node: Node): ASTEngine.UniversalSymbol["range"] => {
      let anchor: Node = node
      for (const c of node.children) {
        if (!c) continue
        if (typeOf(c) === "comment") continue
        anchor = c
        break
      }
      // W1: `endPosition.row + 1` is one past the last line when the node ends at the START
      // of the row after its final token — which is exactly what a whole-document node does in
      // a file whose last line is terminated. A symbol ending at the start of line L does not
      // occupy L, so the end is clamped by one. Measured: every such file stored its `module`
      // symbol as `1-<line_count + 1>`, breaking the invariant `line_end <= file.line_count`.
      const endRow = node.endPosition.row + 1
      const endsAtLineStart = node.endPosition.column === 0 && endRow > 1
      const endLine = endsAtLineStart ? endRow - 1 : endRow
      return {
        startLine: anchor.startPosition.row + 1,
        startColumn: anchor.startPosition.column + 1,
        endLine,
        endColumn: node.endPosition.column + 1,
        startIndex: anchor.startIndex,
        endIndex: node.endIndex,
      }
    }

    // --------------------------------------------------------- file header
    const fileDecls = kids(rootNode)
    let pkg = ""
    let syntax: string | null = null
    let edition: string | null = null
    const fileOptions: { name: string; value: string; line: number }[] = []
    // Every directory this file imports a module from. Collected from the root's
    // own children BEFORE the walk, because `resolveViaImports` needs it and the
    // walk is a LIFO stack: an import node visited later cannot be relied on.
    //
    // A parse fact, not a name guess: `import "a/b/c.proto"` is one `import` node
    // whose `path` field is the quoted string, and the directory is everything
    // before the LAST "/". The split is on "/" and never on ".", because a dot is
    // a legal character inside a protobuf filename.
    const importDirs = new Set<string>()
    for (const d of fileDecls) {
      if (typeOf(d) !== "import") continue
      const mod = unquote(String(d.childForFieldName("path")?.text ?? ""))
      if (mod.length === 0) continue
      const cut = mod.lastIndexOf("/")
      importDirs.add(cut > 0 ? mod.slice(0, cut) : "")
    }

    /**
     * THE PROJECT'S OWN KEY SPACE, when production hands one over. `symbolNames` is documented as
     * "every declared symbol name anywhere in the project", which is exactly the fact the guard
     * below needs and the one fact this analyzer cannot derive from a single file.
     *
     * MEASURED (PROTO-D1). `consul/proto/private/pbconfigentry/config_entry.proto` declares
     * `package hashicorp.consul.internal.configentry`, imports `private/pbcommon/common.proto`, and
     * writes `common.EnterpriseMeta`. The declaration is
     * `hashicorp.consul.internal.common.EnterpriseMeta` (`pbcommon/common.proto:171`) — and
     * `resolveViaImports` builds that candidate and then discards it, because its guard asks whether
     * the candidate's PACKAGE-derived directory (`hashicorp/consul/internal/common`) is one this file
     * imports, and the imported directory is `private/pbcommon`. **Consul's proto layout does not
     * mirror its package layout**, so the walk threw away the right answer.
     *
     * 43 edges on the lane's admitted population have this shape (2.1% of the `uses` residual), and
     * `common.EnterpriseMeta` is read in consul and declared in consul — a reference the language's
     * own rule resolves, left unresolved. The incoming clause says every edge resolves to exactly one
     * declaration, so this is a defect and not a size question.
     */
    const projectNames: Set<string> | undefined =
      (context as any)?.projectIndex?.symbolNames instanceof Set
        ? (context as any).projectIndex.symbolNames
        : undefined
    for (const d of fileDecls) {
      const t = typeOf(d)
      if (t === "package") pkg = firstOfType(d, "full_ident")?.text ?? ""
      else if (t === "syntax") {
        // The value is an ANONYMOUS token whose type IS the quoted value, not a
        // named `string` node, so a named-children lookup returns null and a
        // slice of the node text keeps the `;` (`"proto2;"`). It is read as the
        // token after `=`, which is the only structural anchor available.
        // (An `edition` value IS a named `string` node — the grammar models the
        // two differently, so the two paths cannot be shared.)
        const all = d.children
        let value: string | null = null
        for (let i = 0; i < all.length; i++) {
          const c = all[i]
          if (c && !c.isNamed && c.text === "=") {
            const nxt = all[i + 1]
            if (nxt) value = unquote(nxt.text)
            break
          }
        }
        syntax = value
      } else if (t === "edition") {
        edition =
          unquote(d.childForFieldName("value")?.text) || unquote(firstOfType(d, "string")?.text) || null
      } else if (t === "option") {
        const k = kids(d)
        fileOptions.push({
          name: k[0]?.text ?? "",
          value: k[1]?.text ?? "",
          line: lineOf(d),
        })
      }
    }

    // ------------------------------------------------------------- symbols
    const SymbolKind = ASTEngine.SymbolKind

    /** Dotted identity: `pkg.Outer.Inner`. A file-level decl is `pkg.name`. */
    const qualify = (owner: string | null, name: string): string =>
      owner ? `${owner}.${name}` : name

    const declaredIds = new Set<string>()
    const usedIds = new Set<string>()
    /** The live metadata object of each emitted symbol, keyed by its id. */
    const metaOf = new Map<string, Record<string, any>>()
    /**
     * A symbol id is an `owner.name` string with no kind component, so two
     * same-named symbols in one owner collide. The only construct that
     * LEGITIMATELY does this is a proto2 `group`, which declares a nested type
     * and a field of the same name in the same message — emitting either one
     * alone would misrepresent the language, and emitting both on one id
     * produced a self-loop. `#` cannot occur in a protobuf identifier
     * (identifiers are `[A-Za-z_][A-Za-z0-9_]*`), so `#<kind>` is a
     * disambiguator no real name can forge. Damaged input can collide too — a
     * oneof sharing a field's name is rejected by protoc but not by this
     * grammar — so the guard is general rather than group-specific.
     */
    const uniqueId = (base: string, kind: string): string => {
      if (!usedIds.has(base)) return base
      let n = 0
      let cand = `${base}#${kind}`
      while (usedIds.has(cand)) {
        n++
        cand = `${base}#${kind}${n}`
      }
      return cand
    }
    /**
     * Ids that are IN THE TYPE NAMESPACE, which is what a reference resolves
     * against — deliberately narrower than `declaredIds`.
     *
     * Protobuf resolves a type name through nested scopes, and what lives in
     * those scopes is TYPES: messages and enums. A field is not in that
     * namespace, because a field declares no type. Resolving against every
     * declaration therefore let a FIELD answer a reference to a type, and the
     * shape that triggers it is ordinary protobuf — a field whose name equals
     * the type it names:
     *
     *   message Extra { repeated IPAMStatus IPAMStatus = 1; }
     *
     * The field is published as `pkg.Extra.IPAMStatus` moments before its own
     * `uses` edge is emitted, so the innermost scope candidate matched the
     * field and the edge became `pkg.Extra.IPAMStatus -> pkg.Extra.IPAMStatus`
     * — the field pointing at ITSELF — instead of at the top-level
     * `pkg.IPAMStatus` the specification names.
     *
     * Measured on the corpus: 9 self-edges over 606 files, every one of them
     * this shape — docker/daemon/cluster/convert/netextra/extra.proto:12, and 8
     * in docker/vendor/github.com/moby/buildkit (api/types/worker.proto:13-14,
     * frontend/gateway/pb/gateway.proto:173/193/197, solver/pb/ops.proto:117/120/317).
     * `pb.Definition.Source`, `pb.Mount.SSHOpt` and `pb.Mount.TmpfsOpt` are the
     * same defect reached through the package-relative spelling `pb.X`.
     *
     * A self-edge is the shape a fabricated edge takes when two declarations
     * collide on one id, so this is the defect class the workstream calls the
     * most expensive one available: `bb_graph`, `bb_impact` and `bb_migrate`
     * would each read it as a field whose type is itself.
     */
    const declaredTypeIds = new Set<string>()
    /**
     * Who has claimed each FIELD SLOT, keyed `<owner>\u0000<fieldNumber>` — the
     * same-slot override test's input.
     *
     * Pass 1 ruled `overrides` on a parse-tree count and MEASURED the construct at
     * 1, not 0 — while still calling the type absent. That is the exact defect class
     * `ontology-coverage-gate.ts` exists to catch: its rule is that a ruled type
     * whose construct probe finds a non-zero count is FALSIFIED. A ruling cannot be
     * "the construct occurs once, but that once does not count". So the type is
     * emitted, and this map is what makes the emission a decision rather than a
     * guess.
     *
     * WHAT THE CONSTRUCT IS HERE. Protobuf has no inheritance and no method to
     * replace, so the only sense of `overrides` the language can reach is a SECOND
     * DECLARATION OF A FIELD SLOT: two declarations in one message claiming the same
     * field number, where the later one states what that slot means. That is a fact
     * about the text and it is decidable on the tree, which is the structural
     * standard the rest of this analyzer holds to.
     *
     * The key is the SLOT and not the name, and the distinction is load-bearing:
     *
     *   - same number, either name -> both claim slot N. The second is stating what
     *     slot N holds. That is an override attempt. Both shapes are counted: the
     *     corpus's single site duplicates the name AND the number
     *     (`required string Value = 2; required CustomType Value = 2;`), and a
     *     file may instead re-typify a slot under a fresh name
     *     (`string legacy = 7; int64 modern = 7;`), which is the same claim.
     *   - same name, DIFFERENT number -> two DIFFERENT slots that share a label. The
     *     second replaces nothing; `protoc` rejects the name collision, but no slot
     *     is redefined. Corpus count: 0, and `protobuf/slot-and-grouping` pins the
     *     absence so the rule cannot collapse into "a repeated name is an override".
     *
     * A proto2 `group` is excluded by KIND rather than by a special case: the group
     * declares a nested type `G` (a `class`) and a field `G` of it (a `property`),
     * and only the property claims a slot. `uniqueId` keeps the two ids apart, so the
     * pair cannot read as an override of itself.
     */
    const slotClaims = new Map<string, { id: string; startIndex: number; name: string }>()
    /** `class` is a message or a group's type and `enum` is a type; a service, a
     *  field, a oneof and an rpc are declarations but NOT types, so none of them
     *  may satisfy a type reference. */
    const isTypeDeclaring = (kind: ASTEngine.SymbolKind): boolean =>
      kind === ASTEngine.SymbolKind.Class || kind === ASTEngine.SymbolKind.Enum

    /** Returns the id actually assigned, which is what relationships must use. */
    const addSymbol = (id: string, s: ASTEngine.UniversalSymbol): string => {
      const real = uniqueId(id, String(s.kind))
      const fieldNumber =
        s.metadata && s.metadata.fieldNumber !== undefined
          ? (s.metadata.fieldNumber as string | null)
          : null
      if (s.kind === ASTEngine.SymbolKind.Property && fieldNumber !== null) {
        const slotKey = `${String(s.ownerName ?? "")}\u0000${fieldNumber}`
        const prev = slotClaims.get(slotKey)
        // Direction is DOCUMENT order, read off the range, because the worklist is
        // LIFO: for two sibling fields the declaration added second here is the
        // EARLIER of the two.
        if (prev) {
          const later = (s.range.startIndex ?? 0) > prev.startIndex
          // The edge's LINE is the SOURCE's line, not the line of whichever
          // declaration this call happens to be adding. `line_number` is what
          // `bb_graph` and the store's relId key on, and for a LIFO worklist those
          // are two different declarations. Getting it wrong was measured, not
          // imagined: the first version reported the override of slot 7 at line 26,
          // which is `legacy` — the declaration being OVERRIDDEN.
          const srcStart = later ? s.range.startIndex ?? 0 : prev.startIndex
          if (!collectOnly) {
            addRel(
              later ? real : prev.id,
              later ? prev.id : real,
              RelationshipTypeOverrides,
              lineOfOf(srcStart),
              { role: "fieldSlot", fieldNumber },
            )
          }
        }
        slotClaims.set(slotKey, { id: real, startIndex: s.range.startIndex ?? 0, name: String(s.name) })
      }
      usedIds.add(real)
      declaredIds.add(real)
      if (isTypeDeclaring(s.kind)) declaredTypeIds.add(real)
      if (collectOnly) return real
      // The resolved id is published on the symbol, not just used in
      // relationships. A consumer that re-derives `ownerName + "." + name`
      // reconstructs the WRONG id for a proto2 group, because the group's field
      // and its type share a name — which is how the corpus probe first
      // reported 28 phantom duplicate ids and 48 phantom unresolved endpoints.
      //
      // `qualifiedName` and `metadata.qualifiedName` are the SAME value on two
      // channels, and both are load-bearing. `s.qualifiedName` is the one the
      // product reads: it survives pool-worker's symbol projection (metadata.id
      // does not) and becomes `brain_symbol.qualified_name`, which is the column
      // `resolveRelationships` strategy 1 matches `target_external` against. The
      // metadata copy exists because `run-fixtures.ts`'s `CONSTRAINT_KEY_ALLOWLIST`
      // does not carry `qualifiedName`, so a fixture cannot assert the channel that
      // decides whether an edge binds — and an assertion that cannot be written is
      // an assertion nobody can catch a regression with. The `meta.` prefix is the
      // runner's own documented route for exactly this, and both rows are asserted
      // by `protobuf/absolute-and-scope-resolution`.
      s.metadata = { ...s.metadata, id: real, qualifiedName: real }
      // The id is ALSO `qualifiedName`, and that is a different fix from the one
      // above. `metadata.id` does not survive pool-worker's symbol projection, so
      // it never reached the store; `qualifiedName` is the field the projection
      // carries, and `brain_symbol.qualified_name` is the column
      // `resolveRelationships` strategy 1 matches `target_external` against.
      //
      // Measured end to end through the real indexer and the real store over 40
      // reference `.proto` files, before this line existed
      // (script/m14/tmp/protobuf/probe/store-binding.mts), analyzer edges only, two
      // runs each:
      //
      //   before: 3,075 edges, ~3,000 bound, and 0 of 3,075 PROVABLY the declaration
      //           the edge named. `contains` 0 of 2,565; `uses` 0 of 489.
      //   after:  3,075 edges, ~3,020 bound, and 2,977 of 3,075 provably named
      //           (96.81%). `contains` 2,563 of 2,565; `uses` 414 of 489.
      //   `brain_symbol.qualified_name == name`: 2,603 of 2,603 → 40 of 2,603.
      //
      // The cause is not the store. Every endpoint here is dotted and
      // package-qualified (`google.protobuf.Mixin.root`), and with
      // `qualified_name` equal to the bare name (`root`) strategy 1 cannot match,
      // strategy 2 compares the whole dotted string to a bare name, and strategy 3
      // takes the text after the FIRST dot — `protobuf.Mixin.root`, which the
      // language cannot declare. What binds instead is the store's leaf-name
      // fallback, first-wins. So the edge bound, and bound to whichever declaration
      // happened to be stored first: measured BOUND for `uses` moved between 446 and
      // 470 across identical runs, and the count of `uses` edges bound to a symbol in
      // ANOTHER FILE moved between 2 and 26. The provably-named count did not move at
      // all (414 both runs), which is the point — strategy 1 is deterministic and the
      // fallback is not.
      //
      // That is the "a name collision becomes a wrong refactor" shape `bb_impact`
      // cannot detect from the stored row. Publishing the id here makes the edge's own
      // endpoint the column strategy 1 compares, so the binding is exact and the leaf
      // fallback never runs for a target this analyzer named. It carries the
      // `#property` suffix too, which is the disambiguator a proto2 group's two
      // same-named declarations need — `#` cannot occur in a protobuf identifier.
      s.qualifiedName = real
      metaOf.set(real, s.metadata)
      symbols.push(s)
      return real
    }
    /**
     * Amend a symbol's metadata AFTER it was emitted.
     *
     * `reserved` and `extensions` are read while walking a message's body, by
     * which point the message symbol already exists and is already in the
     * `symbols` array. Mutating the object the symbol holds is correct here and
     * is why `addSymbol` records the live metadata object rather than a copy.
     */
    const ownerMeta = (id: string, fn: (m: Record<string, any>) => void): void => {
      const m = metaOf.get(id)
      if (m) fn(m)
    }
    /** File-scope `reserved`/`extensions`, which have no owning message. */
    const fileRanges: { kind: string; range?: string; name?: string }[] = []
    /**
     * Phase 1 of the walk records DECLARATIONS only; phase 2 records facts.
     * `collectOnly` is what makes the two phases share one code path, so the id
     * a type gets in phase 1 is by construction the id it gets in phase 2.
     */
    let collectOnly = false

    /**
     * The evidence tier of an edge, in the vocabulary the graph panel reads
     * (`structural` / `import_based` / `usage_contextual` / `reference_qualified`
     * / `inferred`).
     *
     * Every edge this analyzer emits is read off the parse tree — a declaration
     * node, a named child, an anonymous sibling token, a position — so
     * `contains`, `uses` and `exports` are `structural` and an import is
     * `import_based`, which is what the C analyzer assigns the same two shapes.
     *
     * The lane previously set NO tier at all: measured over the corpus,
     * 40,562 of 40,562 production edges carried no `evidenceClass`, so the
     * honesty contract's requirement that a heuristic be COUNTABLE had nothing
     * to count and the graph panel had to fall back to inferring a tier from the
     * confidence value. Nothing here is inferred from confidence — that is the
     * point of writing it down where the derivation is a fact about the tree.
     */
    const evidenceClassFor = (type: ASTEngine.RelationshipType): string => {
      if (type === ASTEngine.RelationshipType.Imports) return "import_based"
      if (type === ASTEngine.RelationshipType.Exports) return "structural"
      return "structural"
    }

    const addRel = (
      source: string,
      target: string,
      type: ASTEngine.RelationshipType,
      line: number,
      metadata: Record<string, unknown> = {},
    ): void => {
      if (collectOnly) return
      relationships.push({
        source,
        target,
        type,
        relationshipType: type,
        line_number: line,
        confidence: 1.0,
        metadata: {
          evidenceClass: evidenceClassFor(type),
          // THE NAMESPACE CLAIM (task-19). Attached ONLY where this edge is a TYPE REFERENCE that
          // this file does not declare AND whose namespace is one of the declared runtime
          // namespaces above — i.e. exactly the class that used to read `unresolved` with no claim
          // at all. The `declaredTypeIds` guard is what keeps the lane from certifying a reference
          // its own file already answers; it is also why this adoption moves no `resolved` edge.
          ...(type === ASTEngine.RelationshipType.References
            && !declaredTypeIds.has(target)
            && protobufExternalNamespaceOf(target) !== null
            ? { languageNamespace: [...PROTOBUF_EXTERNAL_NAMESPACES] }
            : {}),
          ...metadata,
        },
      })
    }

    /**
     * protobuf name resolution, restricted to this file (see the header).
     *
     * The specification's rule: a leading dot is absolute, anything else is
     * resolved from the innermost enclosing scope outward. The scope chain is
     * therefore walked from the owner down to the package and then to the root,
     * and the first candidate this file actually DECLARED wins. An earlier
     * version concatenated the scope segments with the package segments and
     * compared only the last segment, so `User` referenced from
     * `demo.v1.Auth` resolved to `demo.v1.Auth.demo.v1.User` — a name that
     * exists in no file. Comparing whole ids is what makes the walk terminate
     * on the right answer.
     *
     * THE CHAIN ABOVE IS NOT THE CHAIN THE SPECIFICATION WALKS, and the difference
     * is measured rather than argued. It keeps only scopes inside the package
     * subtree, which is complete for IN-FILE resolution — a file has one package, so
     * it declares nothing above it — but it omits the package's own ANCESTORS, and
     * protobuf's rule is C++ name lookup, which walks every enclosing scope. The
     * corpus has 431 `uses` targets that pay for the omission:
     * `boundary/.../accounts/v1/account.proto`, in package
     * `controller.api.resources.accounts.v1`, writes the field type
     * `resources.scopes.v1.ScopeInfo`, which `protoc` resolves from the scope
     * `controller.api` to `controller.api.resources.scopes.v1.ScopeInfo` — a
     * declaration that exists, in `scopes/v1/scope.proto`, which this very file
     * imports. Emitting the name as written named a file that does not exist, and
     * 379 of the 431 were measured to become uniquely bound by the walk below.
     */
    const resolveRef = (text: string, scope: string | null): string => {
      if (text.startsWith(".")) return text.slice(1)
      const chain: (string | null)[] = []
      if (scope) {
        const segs = scope.split(".")
        for (let i = segs.length; i > 0; i--) {
          const cand = segs.slice(0, i).join(".")
          if (!pkg || cand === pkg || cand.startsWith(pkg + ".")) chain.push(cand)
        }
      }
      if (pkg) chain.push(pkg)
      chain.push(null)
      for (const base of chain) {
        const cand = base ? `${base}.${text}` : text
        // `declaredTypeIds`, not `declaredIds`: only a TYPE can satisfy a type
        // reference. A field is a declaration but not a type, so admitting one
        // here let a field named after its own type resolve to ITSELF — the
        // 9 self-edges measured in `declaredTypeIds`'s comment. The candidate
        // `declaredTypeIds` rejects is exactly the field the walk just
        // published, and the walk then continues outward to the real type.
        if (declaredTypeIds.has(cand)) return cand
      }
      // Not declared in this file. The two cases differ, and the difference is
      // measured rather than guessed: an UNQUALIFIED name resolves within the
      // package by specification, so `pkg.name` is right for a type imported
      // from elsewhere. A DOTTED name is USUALLY written fully qualified — `extend
      // google.protobuf.MessageOptions` inside `package a` means the GLOBAL
      // `google.protobuf.MessageOptions`, and prefixing the package produced
      // `a.google.protobuf.MessageOptions`, a name that exists in no file — but
      // "usually" is not "always", and `resources.scopes.v1.ScopeInfo` written from
      // `controller.api.resources.accounts.v1` is a dotted name that is not fully
      // qualified. So a dotted name gets the full scope walk.
      if (text.includes(".")) {
        const hit = resolveViaImports(text, scope)
        if (hit !== null) return hit
        return text
      }
      // An unqualified name is assumed package-relative — but "assumed" is where
      // this used to end, and the assumption is wrong whenever the declaration is
      // in an ANCESTOR package the file imports. protoc's rule is C++ scope
      // lookup: `plugin.proto` in `package google.protobuf.compiler` imports
      // `google/protobuf/descriptor.proto` and writes its field type BARE as
      // `repeated FileDescriptorProto proto_file = 15;`, and
      // `FileDescriptorProto` is declared in `package google.protobuf` — the
      // imported file's package, an ancestor of this one. protoc resolves it
      // there; prefixing this file's package produced
      // `google.protobuf.compiler.FileDescriptorProto`, which no corpus file
      // publishes. So the assumption emitted a name that resolves to nothing for
      // the shape the reference implementation's own corpus is built from.
      // `echo_duplicate.proto` is the same shape one package over: it declares
      // `package grpc.testing.duplicate`, imports the file holding
      // `package grpc.testing`, spells one rpc's types in full and leaves the
      // next rpc's bare.
      //
      // The walk is `resolveViaImports`' condition applied to an unqualified
      // name: the candidate is `${scope}.${text}`, and it is accepted only when
      // that scope's directory is one this file actually imports. Same evidence,
      // same suffix guard, same refusal to guess when a more specific scope is
      // also imported — so this cannot resolve a name to a package this file
      // cannot see.
      const bare = resolveBareViaImports(text, scope)
      if (bare !== null) return bare
      return qualify(pkg || null, text)
    }

    /**
     * The unqualified-name form of `resolveViaImports`: does any ENCLOSING scope
     * name a directory this file imports?
     *
     * Where `resolveViaImports` asks "is the package written into the dotted
     * name one of my imports", this asks "is one of my ANCESTOR packages one of my
     * imports" — which is the only question an unqualified name leaves open. The
     * scope chain is walked innermost first, because protoc stops at the first
     * scope that holds a declaration, and a nearer scope is the one it stops at.
     *
     * The directory-suffix guard is the same one `resolveViaImports` carries, and
     * for the same reason: a directory name need not be the package it holds, so a
     * match at a broad scope whose directory is a proper suffix of a more
     * specific candidate's is not evidence. Declining leaves the caller's
     * package-relative guess in place, which is what this function's caller did
     * before any of it existed.
     */
    const resolveBareViaImports = (text: string, scope: string | null): string | null => {
      if (importDirs.size === 0) return null
      const chain = specScopeChain(scope)
      for (const base of chain) {
        if (base.length === 0) continue
        const dir = base.split(".").join("/")
        if (!importDirs.has(dir)) continue
        for (const other of chain) {
          if (other.length === 0) continue
          const otherDir = other.split(".").join("/")
          if (otherDir !== dir && otherDir.endsWith(dir)) return null
        }
        return `${base}.${text}`
      }
      return null
    }

    /**
     * The full specification scope chain — the enclosing scopes, then the package's
     * own ancestors, then the root — innermost first, with no repeats.
     */
    const specScopeChain = (scope: string | null): string[] => {
      const chain: string[] = []
      const push = (v: string): void => { if (!chain.includes(v)) chain.push(v) }
      if (scope) {
        const segs = scope.split(".")
        for (let i = segs.length; i > 0; i--) push(segs.slice(0, i).join("."))
      }
      if (pkg) {
        const segs = pkg.split(".")
        for (let i = segs.length; i > 0; i--) push(segs.slice(0, i).join("."))
      }
      push("")
      return chain
    }

    /**
     * The dotted-name walk, and the one condition that makes it safe.
     *
     * A directory name need not be the package it holds: `protoc` resolves an
     * import against the `-I` include roots it was given, and this file is never
     * told them. docker vendors containerd, whose `api/types/platform.proto`
     * declares `package containerd.types;` and is imported as
     * `types/platform.proto` — so the candidate `types.Platform` looks confirmed
     * (`types` IS an imported directory) while the declaration is
     * `containerd.types.Platform`. That mistake was MEASURED at 7 corpus edges
     * before the guard below existed, and the guard is decidable per file: when the
     * matched directory is a proper SUFFIX of a MORE SPECIFIC candidate's
     * directory, this file's include root sits above the package, the directory is
     * not evidence of the package, and the walk DECLINES rather than guessing.
     * Declining leaves the name as written, which is what this function's caller did
     * before any of it existed.
     */
    const resolveViaImports = (text: string, scope: string | null): string | null => {
      if (importDirs.size === 0) return null
      const lastDot = text.lastIndexOf(".")
      if (lastDot <= 0) return null
      const rootedAt = text.slice(0, lastDot)
      const typeName = text.slice(lastDot + 1)
      const chain = specScopeChain(scope)
      for (const base of chain) {
        const packageOf = base.length > 0 ? `${base}.${rootedAt}` : rootedAt
        const dir = packageOf.split(".").join("/")
        if (!importDirs.has(dir)) {
          // PROTO-D1. THE PROJECT INDEX SPEAKS FOR THE PROJECT, AND NOTHING ELSE DOES.
          //
          // The directory guard above is right about what it knows: the candidate's package-derived
          // directory is not one this file imports. It is wrong to conclude the candidate does not
          // exist, because a proto directory need not mirror its package — that is exactly the consul
          // case in `projectNames`' comment. So the walk gets ONE further arm, and the arm is
          // EXACTLY "the project publishes this qualified name".
          //
          // **DO NOT SOFTEN THIS.** A basename match (`common.proto` for `…common`), a directory
          // guess, or any arm that accepts a candidate the project does not declare REINSTATES THE
          // GUESS this lane refused: it cannot check existence, so it can re-point an edge silently —
          // julia's 1%-ceiling shape. The sizing is deliberately small and a small ceiling is no
          // reason to buy it with a rule that can mis-bind.
          //
          // MEASURED AFTER THE SPEC EXISTED, and it replaces the 43 this comment used to quote:
          // parsing every admitted file twice, with and without the index, changes **38 edges**
          // (38 gained, 38 lost — the same rows re-pointed). The 43 was the SIZE OF THE SHAPE;
          // 38 is what the arm actually reaches, and the gap is edges of that shape that already
          // resolve another way or never reach here. Both numbers are real; they answer different
          // questions, and this comment quotes the one a reader can check against the code. A candidate accepted here reaches a
          // declaration that genuinely exists, which is why this is a fix rather than a ruling, and
          // any other arm destroys that property.
          //
          // THE 7 NEGATIVE CONTROLS (`xds.data.orca.v3.OrcaLoadReport`, `sls.asfd.asfd.{JsonFormat,
          // CustomType}`, `grpc.testing.duplicate.{EchoRequest,EchoResponse}`,
          // `github.com.hashicorp.go.kms.wrapping.v2.types.BlobInfo`) are declared NOWHERE in the
          // corpus and must NOT bind. If any of them starts binding, this arm is accepting
          // candidates that do not exist and the change is refuted.
          const candidate = `${packageOf}.${typeName}`
          if (projectNames !== undefined && projectNames.has(candidate)) return candidate
          continue
        }
        for (const other of chain) {
          const otherPackage = other.length > 0 ? `${other}.${rootedAt}` : rootedAt
          const otherDir = otherPackage.split(".").join("/")
          if (otherDir !== dir && otherDir.endsWith(dir)) return null
        }
        return `${packageOf}.${typeName}`
      }
      return null
    }

    /** A `type` node is a reference iff it holds a `message_or_enum_type`. */
    const refTypeOf = (typeNode: Node | null): string | null => {
      if (!typeNode) return null
      const inner = firstOfType(typeNode, "message_or_enum_type")
      return inner ? inner.text : null
    }

    /**
     * The owner a member's PUBLISHED ID is built from — which is not always the
     * owner it belongs to.
     *
     * Everywhere except inside an `extend` this is `ctx.owner`, so nothing moves.
     * Inside an `extend` it is `ctx.scope`, and the difference is `protoc`'s
     * rather than this lane's: an extension's identity is its own enclosing
     * declaration chain plus its own name, and the EXTENDEE is a separate
     * descriptor field (`extendee`) that is never part of the name.
     *
     *     package pb;
     *     extend google.protobuf.FeatureSet {
     *       TestFeatures test = 9999;          // protoc: pb.test
     *     }
     *
     * `google.protobuf.FeatureSet.test` is a name no compiler defines and no
     * source file writes. It was what this analyzer published, for all 834
     * extension members in 64 corpus files, and it merged genuinely distinct
     * symbols into one id: `pb-reference/src/google/protobuf/
     * unittest_features.proto:32` declares `test = 9999` in `package pb` and
     * `unittest_custom_features.proto:14` declares `test = 9995` in `package
     * custom_features`, and both were published as
     * `google.protobuf.FeatureSet.test`. One id, two extensions, two field
     * numbers, two packages.
     *
     * The merge is what the reverse walk suffers from, and it is the only
     * class-B bucket in this corpus the analyzer owns: `protoc` ACCEPTS a
     * compilation unit holding both files, so it sees two symbols where this
     * analyzer saw one. `ownerName` and the `contains` edge keep pointing at the
     * EXTENDEE, because membership is unchanged and is what `contains` means;
     * only the published identity moves, to the name `protoc` uses.
     *
     * A member id is now built from `ctx.scope` in exactly the one place the
     * group TYPE already did (`typeOwner` below), so a proto2 `group` inside an
     * `extend` gets the same treatment as a plain field there — its type and its
     * field share a name, which `uniqueId` already disambiguates.
     */
    const idOwner = (ctx: Ctx): string | null => (ctx.viaExtension ? ctx.scope : ctx.owner)

    const addFieldLike = (
      node: Node,
      nameNode: Node,
      ctx: Ctx,
      extra: Record<string, unknown>,
    ): string | null => {
      const name = nameNode.text
      if (!name) return null
      const meta: Record<string, unknown> = { ...extra }
      if (ctx.oneof) meta.oneof = ctx.oneof
      if (ctx.viaExtension) meta.viaExtension = true
      const id = addSymbol(qualify(idOwner(ctx), name), {
        name,
        kind: SymbolKind.Property,
        range: nodeToRange(node),
        ownerName: ctx.owner ?? undefined,
        ownerKind: ctx.ownerKind ?? undefined,
        metadata: meta,
      })
      if (ctx.owner) {
        addRel(ctx.owner, id, RelationshipTypeContains, lineOf(node), {
          member: "field",
          // `viaExtension` on the EDGE as well as on the symbol. It was on the
          // symbol only, so a consumer reading `google.protobuf.MessageOptions
          // -contains-> audit_ticket` could not tell an extension field added in
          // another file from a field declared in the message's own body — and the
          // header's claim that the edge carries it was false. Measured over the
          // corpus before this change: 0 of the extension-derived `contains` edges
          // carried `viaExtension`, because `addFieldLike` set it on the symbol's
          // metadata object and the `addRel` call passed only `member`.
          ...(ctx.viaExtension ? { viaExtension: true } : {}),
        })
      }
      return id
    }

    // ------------------------------------------------------------- the walk
    // Explicit stack, never recursion: a proto file can nest messages to any
    // depth and the reference corpus contains 8-level nestings, so a recursive
    // descent would be a stack-overflow waiting for a hostile file.
    type Ctx = {
      pkg: string
      /**
       * Who OWNS the declarations emitted from here. For a field inside
       * `extend Foo { … }` this is `Foo`, because the block's members belong to
       * the extended type — the ruling this analyzer has always made, and the
       * one that keeps an extension from publishing a phantom second
       * declaration of a type that already has one.
       */
      owner: string | null
      /**
       * Where the reference is WRITTEN — the enclosing declaration chain, which
       * is a different question from `owner` and was the same value until a
       * nested `extend` proved they differ.
       *
       * `protoc` resolves a type reference by C++ name lookup from the point of
       * use, and an `extend` block does NOT become a scope: the extended type
       * is where the members go, not where their types are looked up. So for
       *
       *   message ComplexOptionType2 {
       *     message ComplexOptionType4 {
       *       extend google.protobuf.MessageOptions {
       *         optional ComplexOptionType4 complex_opt4 = 7633546;
       *       }
       *     }
       *   }
       *
       * the reference `ComplexOptionType4` resolves outward from
       * `proto2_unittest.ComplexOptionType2.ComplexOptionType4` to the
       * declaration `proto2_unittest.ComplexOptionType2.ComplexOptionType4`.
       * Passing `owner` instead passed `google.protobuf.MessageOptions`, a scope
       * the language never established, and the walk found nothing and emitted
       * `proto2_unittest.ComplexOptionType4` — an id no file publishes.
       *
       * The two fields are equal everywhere else: a message, an enum, a service,
       * a group body and a oneof all set both to the declaration they open. The
       * ONLY site that separates them is `extend`, and it is where the corpus
       * found the difference.
       */
      scope: string | null
      ownerKind: ASTEngine.SymbolKind | null
      oneof: string | null
      viaExtension: boolean
    }
    const RelationshipTypeContains = ASTEngine.RelationshipType.Contains
    const RelationshipTypeReferences = ASTEngine.RelationshipType.References
    const RelationshipTypeImports = ASTEngine.RelationshipType.Imports
    const RelationshipTypeExports = ASTEngine.RelationshipType.Exports
    const RelationshipTypeOverrides = ASTEngine.RelationshipType.Overrides

    const emitField = (node: Node, ctx: Ctx): void => {
      const typeNode = firstOfType(node, "type")
      const body = firstOfType(node, "message_body")
      const numNode = firstOfType(node, "field_number")
      const label = (node.children ?? [])
        .filter((c) => c && !c.isNamed)
        .map((c) => c!.text)
        .find((t) => t === "optional" || t === "required" || t === "repeated")

      // A proto2 `group` is a field whose type is a nested message written
      // inline: the grammar gives it NO `type` child and a `message_body`
      // instead. It declares BOTH a type and a field, so it emits both, with
      // distinct kinds (the store does not collapse by name).
      if (!typeNode && body) {
        const gname = node.childForFieldName("name")?.text ?? firstOfType(node, "identifier")?.text
        if (gname) {
          // A group's TYPE is declared where the `extend` block SITS; only the
          // group's FIELD belongs to the extendee. `protoc` agrees, and this lane
          // got it wrong until an oracle independent of this grammar said so:
          // `optional group GroupField = 121 { … }` written inside a FILE-LEVEL
          // `extend TestAllTypesProto2 { … }` in
          // `pb-reference/src/google/protobuf/test_messages_proto2.proto` produces
          //
          //   protoc   proto2_unittest.GroupField          (a top-level message)
          //            proto2_unittest.GroupField.group_int32
          //            extension `groupfield` extendee .…TestAllTypesProto2
          //
          // while this analyzer produced
          //
          //   analyzer  …TestAllTypesProto2.GroupField              (a TYPE)
          //            …TestAllTypesProto2.GroupField.group_int32
          //            extension `GroupField#property` owned by the extendee
          //
          // so the analyzer published a nested type `…TestAllTypesProto2.GroupField`
          // that no compiler defines, and three edges pointed into it. A phantom
          // declaration is the expensive kind of wrong: `bb_impact` on it returns
          // confident advice about a type that does not exist.
          //
          // `ctx.scope` is the enclosing DECLARATION and `ctx.owner` is the
          // EXTENDEE, and they are equal everywhere except inside an `extend` — the
          // one site pass 8's nested-`extend` fix already found them differing. So
          // the type takes `scope` and the field keeps `owner`, and in every group
          // outside an `extend` the two are the same string and nothing moves.
          //
          // `viaExtension` is cleared with the scope, because a type declared at
          // the block's own scope is not itself an extension member. It was true for
          // these rows and is false now; on a group outside an `extend` it was
          // already false.
          const typeOwner = idOwner(ctx)
          // Two symbols, two ids: the type takes the plain dotted id and the
          // field is disambiguated by `uniqueId`, so the `uses` edge below
          // points field→type instead of looping a symbol onto itself.
          const typeId = addSymbol(qualify(typeOwner, gname), {
            name: gname,
            kind: SymbolKind.Class,
            range: nodeToRange(node),
            ownerName: typeOwner ?? undefined,
            // Inside an `extend`, `ctx.ownerKind` is the EXTENDEE's kind, which is
            // not the kind of the scope the type is being declared in, so it is
            // omitted rather than asserted. Outside an `extend` the two agree and it
            // is carried through unchanged.
            ...(ctx.viaExtension ? {} : { ownerKind: ctx.ownerKind ?? undefined }),
            // `isGroupType` and nothing else: a type declared at the block's own
            // scope is not an extension member, so it does not carry `viaExtension`.
            // The group's FIELD below still does.
            metadata: { isGroupType: true },
          })
          if (typeOwner) addRel(typeOwner, typeId, RelationshipTypeContains, lineOf(node), { member: "groupType" })
          const fieldId = addSymbol(qualify(idOwner(ctx), gname), {
            name: gname,
            kind: SymbolKind.Property,
            range: nodeToRange(node),
            ownerName: ctx.owner ?? undefined,
            ownerKind: ctx.ownerKind ?? undefined,
            metadata: {
              type: gname,
              isGroup: true,
              fieldNumber: numNode?.text ?? null,
              ...(label ? { label } : {}),
              ...(ctx.viaExtension ? { viaExtension: true } : {}),
            },
          })
          if (ctx.owner) addRel(ctx.owner, fieldId, RelationshipTypeContains, lineOf(node), { member: "field", ...(ctx.viaExtension ? { viaExtension: true } : {}) })
          addRel(fieldId, typeId, RelationshipTypeReferences, lineOf(node), { role: "groupType" })
          // the group's own body
          const inner: Ctx = {
            ...ctx,
            owner: typeId,
            scope: typeId,
            ownerKind: SymbolKind.Class,
            oneof: null,
            viaExtension: false,
          }
          pushAll(kids(body), inner)
          return
        }
      }

      const nameNode = firstOfType(node, "identifier")
      if (!nameNode) return
      const ref = refTypeOf(typeNode)
      const fieldId = addFieldLike(node, nameNode, ctx, {
        type: ref ?? typeNode?.text ?? null,
        ...(ref ? {} : { scalar: true }),
        fieldNumber: numNode?.text ?? null,
        ...(label ? { label } : {}),
      })
      if (fieldId && ref) {
        addRel(fieldId, resolveRef(ref, ctx.scope), RelationshipTypeReferences, lineOf(node), { role: "fieldType" })
      }
    }

    const emitMapField = (node: Node, ctx: Ctx): void => {
      const nameNode = firstOfType(node, "identifier")
      if (!nameNode) return
      const keyNode = firstOfType(node, "key_type")
      const valType = firstOfType(node, "type")
      const valRef = refTypeOf(valType)
      const numNode = firstOfType(node, "field_number")
      const fieldId = addFieldLike(node, nameNode, ctx, {
        isMap: true,
        mapKey: keyNode?.text ?? null,
        mapValue: valRef ?? valType?.text ?? null,
        ...(valRef ? {} : { valueIsScalar: true }),
        fieldNumber: numNode?.text ?? null,
      })
      if (fieldId && valRef) {
        addRel(fieldId, resolveRef(valRef, ctx.scope), RelationshipTypeReferences, lineOf(node), {
          role: "mapValueType",
        })
      }
    }

    const emitOneofField = (node: Node, ctx: Ctx): void => {
      const nameNode = firstOfType(node, "identifier")
      if (!nameNode) return
      const typeNode = firstOfType(node, "type")
      const ref = refTypeOf(typeNode)
      const fieldId = addFieldLike(node, nameNode, ctx, {
        type: ref ?? typeNode?.text ?? null,
        ...(ref ? {} : { scalar: true }),
        fieldNumber: firstOfType(node, "field_number")?.text ?? null,
      })
      if (fieldId && ref) {
        addRel(fieldId, resolveRef(ref, ctx.scope), RelationshipTypeReferences, lineOf(node), { role: "oneofFieldType" })
      }
    }

    const emitEnumField = (node: Node, ctx: Ctx): void => {
      const nameNode = firstOfType(node, "identifier")
      if (!nameNode) return
      const name = nameNode.text
      const id = addSymbol(qualify(idOwner(ctx), name), {
        name,
        kind: SymbolKind.EnumMember,
        range: nodeToRange(node),
        ownerName: ctx.owner ?? undefined,
        ownerKind: SymbolKind.Enum,
        metadata: {
          value: firstOfType(node, "int_lit")?.text ?? null,
          ...(ctx.viaExtension ? { viaExtension: true } : {}),
        },
      })
      if (ctx.owner) addRel(ctx.owner, id, RelationshipTypeContains, lineOf(node), { member: "enumValue", ...(ctx.viaExtension ? { viaExtension: true } : {}) })
    }

    const emitRpc = (node: Node, ctx: Ctx): void => {
      const nameNode = firstOfType(node, "rpc_name")
      if (!nameNode) return
      const name = nameNode.text
      // The grammar gives an rpc's request and response the SAME node type,
      // `message_or_enum_type`, with no distinguishing wrapper or field name.
      // They are told apart by position only: the first is the request, the
      // second the response. Ruled alternative: matching on the `returns`
      // keyword would need the anonymous token's index, and positional order
      // is what the grammar itself guarantees.
      const types = kids(node).filter((c) => typeOf(c) === "message_or_enum_type")
      const request = types[0]?.text ?? null
      const response = types[1]?.text ?? null
      // `stream` is an anonymous sibling IMMEDIATELY BEFORE the type it
      // qualifies, so streaming is read off the tree rather than matched out
      // of the node text. An earlier version tested the text for `(stream`,
      // which is a regex AND gets it wrong on `option (x) = "stream(1)"`.
      const isStreaming = (t: Node | undefined): boolean => {
        if (!t) return false
        const p = prevSiblingOf(node, t)
        return !!p && !p.isNamed && p.text === "stream"
      }
      const clientStreaming = isStreaming(types[0])
      const serverStreaming = isStreaming(types[1])
      const id = addSymbol(qualify(ctx.owner, name), {
        name,
        kind: SymbolKind.Method,
        range: nodeToRange(node),
        ownerName: ctx.owner ?? undefined,
        ownerKind: SymbolKind.Interface,
        ...(request ? { parameters: [{ name: "request", type: request }] } : {}),
        ...(response ? { returnType: response } : {}),
        metadata: {
          ...(request ? { requestType: request } : {}),
          ...(response ? { responseType: response } : {}),
          clientStreaming,
          serverStreaming,
        },
      })
      if (ctx.owner) addRel(ctx.owner, id, RelationshipTypeContains, lineOf(node), { member: "rpc", ...(ctx.viaExtension ? { viaExtension: true } : {}) })
      if (request) addRel(id, resolveRef(request, ctx.scope), RelationshipTypeReferences, lineOf(node), { role: "rpcRequest" })
      if (response) addRel(id, resolveRef(response, ctx.scope), RelationshipTypeReferences, lineOf(node), { role: "rpcResponse" })
    }

    /**
     * The worklist. This walk is ITERATIVE and must stay that way.
     *
     * An earlier version of this comment already said so while the code called
     * `visit` from `visit` — a recursive descent wearing an iterative comment.
     * The robustness gate caught it the only way it could be caught: a
     * 5,000-level message nest overflowed Node's stack and took the process
     * down. Nesting depth is not a theoretical input for a schema language, and
     * an indexer that crashes on a deeply nested file is a denial of service on
     * any repository that contains one.
     */
    const stack: { node: Node; ctx: Ctx }[] = []
    const pushAll = (children: Node[], ctx: Ctx): void => {
      for (const c of children) stack.push({ node: c, ctx })
    }
    // `visit` handles ONE node and enqueues its children; it never descends.
    const visit = (node: Node, ctx: Ctx): void => {
      switch (typeOf(node)) {
        case "message": {
          const nameNode = firstOfType(node, "message_name")
          if (!nameNode) return
          const name = nameNode.text
          const id = addSymbol(qualify(ctx.owner, name), {
            name,
            kind: SymbolKind.Class,
            range: nodeToRange(node),
            ...(docComments.has(idOf(node)) ? { comments: docComments.get(idOf(node)) } : {}),
            ownerName: ctx.owner ?? undefined,
            ownerKind: ctx.ownerKind ?? undefined,
            metadata: { isMessage: true, ...(ctx.viaExtension ? { viaExtension: true } : {}) },
          })
          if (ctx.owner) addRel(ctx.owner, id, RelationshipTypeContains, lineOf(node), { member: "nestedType", ...(ctx.viaExtension ? { viaExtension: true } : {}) })
          const body = firstOfType(node, "message_body")
          if (body) {
            const inner: Ctx = { ...ctx, owner: id, scope: id, ownerKind: SymbolKind.Class, oneof: null }
            pushAll(kids(body), inner)
          }
          return
        }
        case "enum": {
          const nameNode = firstOfType(node, "enum_name")
          if (!nameNode) return
          const name = nameNode.text
          const id = addSymbol(qualify(ctx.owner, name), {
            name,
            kind: SymbolKind.Enum,
            range: nodeToRange(node),
            ...(docComments.has(idOf(node)) ? { comments: docComments.get(idOf(node)) } : {}),
            ownerName: ctx.owner ?? undefined,
            ownerKind: ctx.ownerKind ?? undefined,
            metadata: { isEnum: true, ...(ctx.viaExtension ? { viaExtension: true } : {}) },
          })
          if (ctx.owner) addRel(ctx.owner, id, RelationshipTypeContains, lineOf(node), { member: "nestedType", ...(ctx.viaExtension ? { viaExtension: true } : {}) })
          const body = firstOfType(node, "enum_body")
          if (body) {
            const inner: Ctx = { ...ctx, owner: id, scope: id, ownerKind: SymbolKind.Enum, oneof: null }
            pushAll(kids(body), inner)
          }
          return
        }
        case "service": {
          const nameNode = firstOfType(node, "service_name")
          if (!nameNode) return
          const name = nameNode.text
          const id = addSymbol(qualify(ctx.owner, name), {
            name,
            kind: SymbolKind.Interface,
            range: nodeToRange(node),
            ...(docComments.has(idOf(node)) ? { comments: docComments.get(idOf(node)) } : {}),
            ownerName: ctx.owner ?? undefined,
            ownerKind: ctx.ownerKind ?? undefined,
            metadata: { isService: true, ...(ctx.viaExtension ? { viaExtension: true } : {}) },
          })
          if (ctx.owner) addRel(ctx.owner, id, RelationshipTypeContains, lineOf(node), { member: "nestedType", ...(ctx.viaExtension ? { viaExtension: true } : {}) })
          const inner: Ctx = { ...ctx, owner: id, scope: id, ownerKind: SymbolKind.Interface, oneof: null }
          pushAll(
            kids(node).filter((c) => typeOf(c) !== "service_name"),
            inner,
          )
          return
        }
        case "extend": {
          // `extend Foo { … }` adds the block's members to Foo. No symbol for
          // the block: the type already has a declaration in its own file, and
          // a second one here would be a phantom.
          const target = firstOfType(node, "full_ident")?.text ?? firstOfType(node, "message_or_enum_type")?.text
          const body = firstOfType(node, "message_body")
          if (!target || !body) return
          const resolved = resolveRef(target, ctx.scope)
          const inner: Ctx = {
            ...ctx,
            owner: resolved,
            // `scope` is DELIBERATELY NOT `resolved`. The block's members belong
            // to the extended type, but a type written inside the block is
            // looked up from where the block is WRITTEN, because `extend` does
            // not open a scope. Inheriting `ctx.scope` unchanged is what makes a
            // nested `extend` resolve against the enclosing messages; setting it
            // to `resolved` would resolve against a type the language never made
            // a scope of, and the walk would find nothing.
            scope: ctx.scope,
            ownerKind: SymbolKind.Class,
            oneof: null,
            viaExtension: true,
          }
          pushAll(kids(body), inner)
          return
        }
        case "oneof": {
          // The grammar gives a oneof's name as a BARE `identifier` child, with
          // no wrapper node, so it is read positionally among the named kids.
          const kn = kids(node)
          const nameNode = kn.find((c) => typeOf(c) === "identifier")
          if (!nameNode) return
          const name = nameNode.text
          const id = addSymbol(qualify(ctx.owner, name), {
            name,
            kind: SymbolKind.Union,
            range: nodeToRange(node),
            ...(docComments.has(idOf(node)) ? { comments: docComments.get(idOf(node)) } : {}),
            ownerName: ctx.owner ?? undefined,
            ownerKind: ctx.ownerKind ?? undefined,
            metadata: { isOneof: true },
          })
          if (ctx.owner) addRel(ctx.owner, id, RelationshipTypeContains, lineOf(node), { member: "oneof", ...(ctx.viaExtension ? { viaExtension: true } : {}) })
          // Fields inside a oneof are members of the MESSAGE, not of the oneof:
          // the field number lives in the message's own space and
          // `msg.field` is how every protobuf tool refers to them, so
          // reassigning ownership to the oneof would be wrong.
          //
          // The oneof therefore emits exactly ONE edge — the message contains
          // the oneof — and there is deliberately NO edge from the oneof to its
          // fields. An earlier version of this comment claimed one, and the
          // comment was wrong: the code never emitted it. That was caught by
          // writing the m14 fixture lane, which asserts the absence as a
          // `forbidRelationship` rather than leaving the claim to be believed.
          //
          // The reason it is right to leave it out: membership and grouping are
          // different relations, and a second `contains` edge would make one
          // edge type mean both. The grouping is carried as `metadata.oneof` on
          // each field, which is queryable and cannot be confused with
          // ownership.
          //
          // `metadata.oneof` is the oneof's RESOLVED ID, not its bare name. It
          // was the bare `name`, and a bare name cannot address a oneof: two
          // messages in one file may each declare `oneof attrs`, and a consumer
          // grouping fields by that string merges them. Measured over the corpus
          // before this change: 423 of 1,121 oneof fields (37.73%) sat under a
          // bare name declared by more than one owner — `oneof attrs` in 7
          // different messages of boundary's session_recording.proto alone. The
          // resolved id is unique within the file, which is the scope a consumer
          // can actually group in, and it is what the `contains` edge into the
          // oneof already uses.
          const inner: Ctx = { ...ctx, oneof: id }
          pushAll(kids(node), inner)
          return
        }
        case "reserved":
        case "extensions": {
          // The number ranges a message reserves, and the extension ranges it
          // opens. Both are facts about the SCHEMA, not about any declaration:
          // a reserved number records a deleted field (which is what makes a
          // migration audit possible) and an extension range records where other
          // files may add members. They are attached to the owning message's
          // metadata, because that is the scope the specification gives them —
          // they belong to the message, and `reserved` also appears at file
          // scope, where there is no owner and they go to the file.
          const what = typeOf(node) === "reserved" ? "reserved" : "extensions"
          const ranges = kids(node)
            .filter((c) => typeOf(c) === "ranges")
            .flatMap((r) => kids(r).filter((c) => typeOf(c) === "range").map((c) => c.text))
          const names = kids(node)
            .filter((c) => typeOf(c) === "field_names")
            .flatMap((f) => kids(f).map((c) => unquote(c.text)))
          if (ctx.owner) ownerMeta(ctx.owner, (m) => {
            const list = (m[what] as any[]) ?? []
            list.push(...(ranges.length ? ranges.map((t) => ({ range: t })) : names.map((t) => ({ name: t }))))
            m[what] = list
          })
          else
            fileRanges.push(
              ...(ranges.length ? ranges.map((t) => ({ kind: what, range: t })) : names.map((t) => ({ kind: what, name: t }))),
            )
          return
        }
        case "field":
          emitField(node, ctx)
          return
        case "map_field":
          emitMapField(node, ctx)
          return
        case "oneof_field":
          emitOneofField(node, ctx)
          return
        case "enum_field":
          emitEnumField(node, ctx)
          return
        case "rpc":
          emitRpc(node, ctx)
          return
        default:
          return
      }
    }
    const root: Ctx = { pkg, owner: pkg || null, scope: pkg || null, ownerKind: null, oneof: null, viaExtension: false }
    // Seed the worklist with the file's own declarations, then DRAIN it. The
    // import/package handling below is folded into the same loop so there is one
    // driver and one dispatch path.
    const drain = (): void => {
      while (stack.length) {
      const item = stack.pop()!
      const d = item.node
      const t = typeOf(d)
      if (t === "import") {
        const raw = d.childForFieldName("path")?.text ?? firstOfType(d, "string")?.text ?? ""
        const path = unquote(raw)
        // The modifier is read off the ANONYMOUS TOKEN child, not by matching
        // the node's text for an "import public" prefix. The prefix form was a
        // parser in disguise: it decided a structural fact (is this a public
        // re-export?) by string-matching a whole declaration, which is the exact
        // thing the no-text-scan gate exists to catch, and it would misfire on
        // any future grammar change to the import rule.
        let modifier: "public" | "weak" | "option" | null = null
        for (const c of d.children) {
          if (!c || c.isNamed) continue
          if (c.text === "public" || c.text === "weak" || c.text === "option") {
            modifier = c.text
            break
          }
        }
        if (!collectOnly) {
          imports.push({
            module: path,
            path,
            items: [],
            isDefaultImport: false,
            isNamespaceImport: false,
            range: nodeToRange(d),
            metadata: { ...(modifier ? { modifier } : {}) },
          })
          // `imports` and `exports` — the two relationship types this lane was
          // missing, and both were missing while the CONSTRUCT was everywhere.
          //
          // Measured on 606 corpus files before this change: 1,117 `import`
          // nodes in 392 files, recorded into `result.imports` and emitted as NO
          // edge at all; and 4 `import public` nodes in 4 files. A dependency
          // graph for a schema language that cannot answer "which file does this
          // type come from" is missing the one edge a consumer needs most, and
          // its absence is invisible to a differential because the oracle was
          // written after the same ruling.
          //
          // The ENDPOINTS are module paths, not local symbols, and that is the
          // family's convention rather than a protobuf invention: the CSS
          // analyzer imports from `importerName` onto the imported stylesheet's
          // name, Dart from the library name, and the store records an edge whose
          // endpoint is not a symbol of the file as `source_external` / an
          // external target. protoc resolves `import "a/b.proto"` against -I
          // include roots the analyzer is never told, so the path AS WRITTEN is
          // the most faithful name available; the file's own module name is its
          // basename for the same reason CSS uses one, with the full path kept in
          // metadata so a consumer that knows the include root can do better.
          if (path) {
            // The SOURCE is the importing file's own identity, and until this pass
            // it was the file's BASENAME. Two measurements killed that, both from
            // `script/m14/protobuf-module-edge-sources.mts` over 821 `.proto` files:
            //
            //   1. THE SOURCE RESOLVED AT 0%. 0 of 1,561 `imports` and 0 of 4
            //      `exports` edges had a source that is a published symbol id. Every
            //      one asserted a node the index does not hold, so `bb_graph` could
            //      not walk outward from any of them.
            //   2. THE SOURCE WAS AMBIGUOUS FOR THE MAJORITY. 112 basenames are
            //      shared across the corpus, 424 files sit on one, and 967 of the
            //      1,565 module edges (61.8%) hang off a basename another file also
            //      uses — so two unrelated files named `types.proto` produced
            //      indistinguishable edges.
            //
            // The file's own `package` is the substitute, and it is not a new idea:
            // this analyzer ALREADY publishes it as a `Namespace` symbol and already
            // hangs the file's top-level declarations off it (7,166 `contains`
            // edges). Measured, that substitution resolves 1,556 of 1,561 `imports`
            // and 4 of 4 `exports` — 1,560 of 1,565, 99.68% — and the 5 that do
            // not are the edges of the 11 files that declare no package at all,
            // which keep the basename spelling.
            //
            // WHAT IT COSTS, counted rather than assumed: 90 packages are declared
            // by more than one file, 66 of them by more than one IMPORTING file, so
            // 810 of the 1,560 edges would land on a namespace another file's edges
            // also land on (widest: `controller.api.services.v1`, 24 files). That is
            // aggregation — but it is aggregation that replaces ANONYMOUS
            // aggregation: today those same edges are already merged onto one
            // unresolvable basename node, keyed on a spelling two unrelated
            // packages share. The change makes the merge key published and
            // semantically the owner, and it is still the node `contains` hangs the
            // same file's declarations from. A per-FILE node would be the only way
            // to keep the granularity, and a file is not a protobuf declaration, so
            // minting one would be inventing a symbol the language does not have.
            //
            // The basename is still carried, in `metadata.filePath`, so a consumer
            // that wants the old spelling takes the last segment of it. The TARGET
            // is unchanged and still unresolved by design: `protoc` resolves an
            // import against `-I` include roots this analyzer is never told.
            //
            // Taking the basename of the IMPORTED path for the source instead —
            // which a first draft did — makes a file appear to import ITSELF:
            // `import public "common/v1/types.proto"` became
            // `types.proto -> common/v1/types.proto`, an edge whose two endpoints
            // name the same module and which `bb_graph` would read as a
            // self-dependency. CSS's `importerName` is the importing file for the
            // same reason, and CSS is also where the divergence is earned: a
            // stylesheet has no package declaration, so it has no file-level symbol
            // to hang the edge on and a basename is the only name it has.
            const selfMod = pkg.length > 0 ? pkg : filePath.split("/").pop() || filePath
            const moduleMeta = { modulePath: path, filePath, ...(pkg.length > 0 ? { moduleOwner: "package" } : { moduleOwner: "basename" }) }
            if (modifier === "public") {
              // `import public` is BOTH, and this was wrong in pass 1.
              //
              // Pass 1 emitted `exports` alone and pinned the absence of `imports`
              // with a `forbidRelationships` row whose stated reason was that
              // emitting both "would double the module's inbound dependency and lose
              // the re-export fact entirely". Neither half survives measurement:
              // nothing is doubled, because the pair went from ZERO `imports` edges
              // to one, and the re-export fact is not lost, it is what `exports`
              // carries. What IS lost by emitting `exports` alone is the dependency
              // itself: a consumer asking "which files must I read to compile this"
              // gets an incomplete answer, and `bb_impact` on the imported file
              // cannot see a file that depends on it through a public import.
              //
              // Measured on the corpus: 4 `import public` sites in 4 files, all in
              // pb-reference (cpp_options.proto:15, json_options.proto:14,
              // unittest_import.proto, unittest_import_lite.proto). Every other
              // language in this family that has a re-export emits both edges —
              // ES modules' `export … from`, and TypeScript's, which the
              // typescript-oracle file in script/m14/oracles/ checks as a pair.
              // protoc agrees: a `public` import is a `FileDescriptorProto`
              // dependency like any other, with `public_dependency` naming its
              // index. The dependency is a fact; republication is a second fact.
              addRel(selfMod, path, RelationshipTypeExports, lineOf(d), {
                ...moduleMeta,
                viaPublicImport: true,
              })
              addRel(selfMod, path, RelationshipTypeImports, lineOf(d), {
                ...moduleMeta,
                ...(modifier ? { modifier } : {}),
                viaPublicImport: true,
              })
            } else {
              addRel(selfMod, path, RelationshipTypeImports, lineOf(d), {
                ...moduleMeta,
                ...(modifier ? { modifier } : {}),
                // The editions FEATURE import resolves an option's definition
                // rather than a message, which is why it is not a re-export even
                // though it names a file this one depends on.
                //
                // The editions FEATURE import — the flag stays, the EXTERNAL CLAIM does not.
                //
                // PB-FEATURE, FIRST ATTEMPT (reverted): this site stamped `isExternalTarget` on every
                // `option`-modified import. The protoc-free oracle caught it at once — of the option
                // imports it examined, `cpp_options.proto`, `cpp_features.proto` and
                // `unittest_custom_options.proto` ARE IN THE CORPUS and were being declared external
                // while binding correctly. 9 rows mis-flagged.
                //
                // The reason is structural: this analyzer sees ONE FILE and cannot know what the corpus
                // contains, so no claim about absence belongs here. The disposition moves to the
                // RESOLVER, which reads the file table and can say "this specifier names no admitted
                // file" as a fact rather than a guess. The emission site keeps only the shape flag.
                ...(modifier === "option" ? { isFeatureImport: true } : {}),
              })
            }
          }
        }
        continue
      }
      if (t === "package") {
        addSymbol(pkg, {
          name: pkg,
          kind: SymbolKind.Namespace,
          range: nodeToRange(d),
          metadata: { isProtoPackage: true },
        })
        continue
      }
      visit(d, item.ctx)
      }
    }

    /**
     * Two passes over the same walk, and the second is the one that publishes.
     *
     * Name resolution consults `declaredIds`, so in a single pass a field could
     * only resolve a type the walk had already reached. Protobuf permits a
     * forward reference — a field may name a message declared further down the
     * file — and a LIFO worklist makes the order neither document order nor
     * anything else a reader could reason about. The regression is measured, not
     * imagined: converting the recursive walk to an explicit stack turned
     * `n.Outer.i -> n.Outer.Inner` into `n.Outer.i -> n.Inner`, because `Inner`
     * was popped after `i`.
     *
     * So the declarations are collected first, over the identical traversal, and
     * only then are the facts emitted. Resolution is then independent of visit
     * order, which is the property the language actually has.
     */
    collectOnly = true
    pushAll(fileDecls, root)
    drain()
    collectOnly = false
    // `uniqueId` must start from a clean slate, or phase 2 would find phase 1's
    // ids already taken and disambiguate every symbol a second time. But
    // `declaredIds` is exactly what phase 1 was FOR: clearing it before phase 2
    // threw away the pre-pass and left resolution dependent on visit order all
    // over again.
    usedIds.clear()
    metaOf.clear()
    slotClaims.clear()
    fileRanges.length = 0
    stack.length = 0
    pushAll(fileDecls, root)
    drain()

    // ------------------------------------------------------------- THE FILE CLAIM
    //
    // AN `import "..."` TARGET IS A PATH, and the key space answers a path only when it happens to
    // name a declared module — which is why this lane's whole import column reads unresolved. The
    // claim says the one thing about it the PROJECT can check: that the path names a file the
    // admitted population carries.
    //
    // MEASURED BEFORE EMITTING (validation/m14/fixtures/toml/tools/imports-claim-pricing.mts,
    // whole population 847/847, no sampling): of the lane's 1,574 import edges, **304 name a file
    // the population carries** and the cross-tab is EXACT in both directions — 0 would be refuted.
    // A claim that misses is REFUTED and `extFAIL` must stay 0, which is why the guard checks the
    // extension, the project boundary and the filesystem rather than assuming a path is a file.
    //
    // `exports` CARRIES THE SAME PATH SPELLING AND NOW GOES THROUGH THE SAME GUARDED ARM (task-31).
    // It was left out because that column was "not priced"; it is priced now, and the price is the
    // only thing that kept it out. MEASURED whole population
    // (`validation/m14/fixtures/protobuf/measurements/claim-pricing.mts` §B): 4 `exports` edges,
    // all 4 resolve to an admitted file through the ancestor-directory candidates this arm already
    // builds, 0 refuted. A public re-export is a republication FACT, and "the project carries the
    // file this re-export names" is exactly the evidence the file claim records — the source-path
    // fallback below would have been the weaker claim (it says "no admitted path resolves the
    // written string" about a file the project demonstrably has), so exports runs the same arm and
    // not a special case.
    //
    // IT RUNS AFTER THE **SECOND** `drain()` AND BOTH HALVES OF THAT ARE NOT COSMETIC. The walk is an
    // explicit stack, so statements are visited — and their edges pushed — inside `drain()`; the
    // method drains twice, and the import declarations belong to the second pass. Placed before the
    // first, and then between the two, this pass measured ZERO claims and the lane's row did not move
    // by a single edge: the before/after refusing to differ is what located the ordering.
    const claimRoot = typeof context?.projectRoot === "string" && context.projectRoot.length > 0 ? context.projectRoot : null
    if (claimRoot !== null) {
      for (const r of relationships) {
        // `exports` (an `import public`) carries THE SAME path spelling as an import, so it runs
        // through THE SAME guarded arm rather than a weaker special case. MEASURED whole
        // population before allowing it in (`measurements/claim-pricing.mts` §B): 4 `exports`
        // edges, and every one resolves to an admitted file — the written path is include-root
        // relative (`google/protobuf/cpp_file_options.proto`) while the project carries it under
        // `src/google/protobuf/cpp_file_options.proto`, which the ancestor-directory candidates
        // this arm already builds reach exactly (candidate `src/…`, `statSync` confirmed). A
        // file claim is the STRONGER evidence and it is the one this arm was built to produce;
        // the source-path fallback below would also have verified, but it states the weaker fact
        // ("no admitted path resolves the written string") about a file the project demonstrably
        // has. 4/4 claimed · 0 refuted before wiring.
        if (
          r.type !== ASTEngine.RelationshipType.Imports &&
          r.type !== ASTEngine.RelationshipType.Exports
        ) continue
        const md = r.metadata as Record<string, unknown> | undefined
        if (!md || typeof md.importProjectFile === "string") continue
        const written = String(r.target ?? "")
        // THE IMPORT ROOT IS SOMEWHERE ABOVE, AND THIS IS THE ARM THAT REACHES IT.
        //
        // MEASURED, and it is a refutation of this lane's own earlier ceiling: r-lane's
        // `probe-imports-split` prices the claimable subset at **1,061 edges (67.4%)** — its three
        // arms being ROOT-RELATIVE, FILE-RELATIVE and SUFFIX ("any admitted file whose path ends with
        // `/<import>`") — while the first version of this pass closed **304** and called it the
        // ceiling. The gap is exactly the SUFFIX arm: a protobuf import path is written relative to an
        // IMPORT ROOT that may be any directory above the file, so a vendored
        // `google/protobuf/timestamp.proto` lives under `vendor/` and neither the file's own directory
        // nor the project root names it.
        //
        // A per-file analyzer cannot ENUMERATE the project to reproduce a suffix match, and it should
        // not: the safe, checkable form of the same idea is to try each ANCESTOR DIRECTORY of this file
        // as the import root, which is a bounded walk (the file's depth) and yields an EXACT admitted
        // path rather than a guessed one. Every candidate still passes the guard's admitting (admitted
        // extension, project boundary, `statSync`), so a wrong guess is refused rather than claimed.
        // THE CANDIDATES MUST BE PROJECT-RELATIVE, and the first version of this arm was not: it
        // walked the ABSOLUTE file path upward, and the guard takes `extraCandidates` as already
        // project-relative (it stats `path.join(root, candidate)`), so every candidate was tested
        // against a path that does not exist and the arm changed NOTHING — 304 before, 304 after.
        // The walk is over the file's PROJECT-RELATIVE directory chain, which is the spelling the
        // guard's own `dirOf` produces.
        const extraCandidates: string[] = []
        const target = written.trim()
        if (target.length > 0 && !target.includes("://") && !target.startsWith("/")) {
          const fileRel = path.relative(path.resolve(claimRoot), filePath).split(path.sep).join("/")
          let rel = stripOneTrailingSlash(dirOf(fileRel))
          while (rel.length > 0) {
            extraCandidates.push(`${rel}/${target}`)
            rel = stripOneTrailingSlash(dirOf(rel))
          }
        }
        const claim = fileClaimForTarget({
          projectRoot: claimRoot,
          filePath,
          written,
          admittedExtensions: ["proto"],
          extraCandidates,
        })
        if (claim === null) {
          // THE SOURCE-PATH CLAIM (task-29) — attached AT THE POINT THE FILE CLAIM FAILED, which is the
          // only place the distinction exists.
          //
          // WHY IT IS SAFE, AND WHY IT IS HERE RATHER THAN SOMEWHERE ELSE: this loop's own guard skips
          // every edge that already carries `importProjectFile` (`:1700`), so the 981 imports the analyzer
          // DOES resolve are STRUCTURALLY UNREACHABLE by this line — their claim is stronger, it names an
          // admitted file, and nothing here can weaken it. MEASURED BEFORE WIRING, on the unclaimed 574:
          // 569 are path-shaped and 569 of 569 verify against the project's admitted list, 0 refuted.
          // (The task-27 figure that refused this adoption, 286 refutations, was an instrument artifact: a
          // probe that classified EVERY import with `claim = null` and so attached this claim to edges the
          // analyzer had already resolved. See FOUR-CLAUSE-protobuf.md §10.)
          //
          // PATH-SHAPED TARGETS ONLY. A bare name has no shape to check — `planfile.proto`,
          // `any.proto` — and certifying one is the laundering four lanes have now refused.
          const src = String(r.target ?? "")
          if (hasPathSeparator(src) || hasUriSchemePrefix(src)) md.sourcePathClaim = [src]
          continue
        }
        md.importProjectFile = claim
      }
    }

    // ----------------------------------------------------------------- done
    return {
      symbols,
      relationships,
      imports,
      metadata: {
        ...(syntax ? { syntax } : {}),
        ...(edition ? { edition } : {}),
        ...(pkg ? { protoPackage: pkg } : {}),
        ...(fileOptions.length ? { fileOptions } : {}),
        ...(fileRanges.length ? { fileRanges } : {}),
        // A COUNTED work measure, not a duration. `typeCache.size` is the number
        // of distinct nodes the walk actually read, which is what a linearity
        // claim needs: it is deterministic and load-independent, where a wall
        // clock on a shared machine moved this lane's own ratio between 0.94 and
        // 2.05 across runs of identical code, and exceeded its bound only when
        // other lanes were running. A gate whose verdict depends on what else the
        // machine is doing is not a gate.
        visitedNodes: typeCache.size,
        filePath,
        symbolCount: symbols.length,
        relationshipCount: relationships.length,
      },
    }
  }
}
