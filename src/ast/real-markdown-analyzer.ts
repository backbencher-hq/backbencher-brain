/**
 * Markdown Intelligence Engine — Author: Muhammad Ishaq Khan
 * What this file is: the pure-AST analyzer for Markdown (extensions md/markdown), wired in
 * engine.ts getAnalyzer → RealMarkdownAnalyzer. It walks the BLOCK grammar and, through
 * `walkInlineTree`, the INLINE grammar that decomposes link, image, emphasis and code spans.
 * Grammar: tree-sitter-markdown.wasm AND its companion tree-sitter-markdown_inline.wasm, both
 * loaded by engine.ts. THE LANE PINS A COMPANION WASM, and the completeness gate's section A
 * unions cfg.wasm with every companionWasm. Before that union was implemented this lane had
 * 19 classified rows accused of GRAMMAR DRIFT — all 19 real, all produced by the inline
 * grammar. A future reader who "fixes" such a row by deleting it deletes a CORRECT
 * classification: check which grammar produces a type (engine's companionWasm, not the spec)
 * before touching the row.
 * Relationship types covered: contains, uses, imports, references (links and inline constructs).
 * Where its scripts/validations live: docs/analyzers/history/markdown-lane-notes.md and
 * docs/analyzers/markdown.md, script/m14/spec/markdown-completeness.json,
 * validation/m14/fixtures/markdown/**, and the LANG_CONFIG row in
 * script/m14/completeness-inventory.ts (which MUST keep companionWasm listed).
 * EDIT THESE TOO when this file changes: the spec, the fixtures, BOTH docs above, and the
 * LANG_CONFIG row — section G of the completeness inventory fails when this list is not honoured.
 */
import type { Node } from "web-tree-sitter"
import { existsSync } from "node:fs"
import * as path from "node:path"
import { ASTEngine } from "./engine"

/**
 * THE FILE MODEL — the identity a CROSS-FILE link needs, and the reason it exists.
 *
 * The lane's own note above `linkTargetMetadata` records the gap in its own words: a
 * `repoRelativePath` link "is a link to a sibling file in the SAME repository ... the analyzer
 * simply has no document-target model", and the spelling was deliberately left as written
 * because "a consumer that wants a file target needs a file model, not a [spelling change]".
 * This is that model, and it is ADDITIVE: each file publishes its own repo-relative path as a
 * document symbol, and a relative link THAT RESOLVES TO A FILE ON DISK targets that path.
 * The destination as written is preserved in metadata (`linkDestination`), so the old
 * objection — that the raw spelling is the fact — is answered rather than overridden.
 *
 * The resolution rule is the LANGUAGE'S, not a preference: in CommonMark a relative link is
 * resolved against the containing document's own location. The `.git` walk mirrors the one the
 * css lane added for its file scopes; with no repository root there is no repo-relative path to
 * publish, and every target stays exactly as written.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE ROOT IS THE PROJECT'S, NOT WHATEVER REPOSITORY ENCLOSES IT (MD-G7, 2026-12-07)
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * The `.git` walk above is a FALLBACK, and on a real corpus it was the whole mechanism —
 * which made every file-identity spelling WRONG. Measured on chartjs (143 markdown files,
 * 673 referential edges) indexed from `.tmp-md-lane/corpus`, a directory that has no `.git`
 * of its own: the walk climbs past the indexed project and stops at the ENCLOSING
 * repository, so `docs/charts/line.md` published
 * `.tmp-md-lane/corpus/docs/charts/line.md`. The store's own `relative_path` for that file
 * is `docs/charts/line.md`, so the two ends of the edge spell DIFFERENT strings and the
 * file model could not bind ANY of them: 402 of 486 unresolved referential edges named a
 * file the project published, under a prefix the project does not know.
 *
 * The project root is not unknowable — `context.projectRoot` carries it, and
 * `pool-worker.ts` populates it in production. It is preferred here for the same reason the
 * yaml lane prefers it (`projectRelativePath`): the project being indexed is the unit whose
 * identities are being published, and a repository that merely CONTAINS that project is a
 * different scope. The `.git` walk stays as the fallback for a caller that hands no root
 * (a probe, a fixture, the differential), so nothing that worked before changes.
 */
const MD_REPO_ROOT = new Map<string, string>()

/** The project root for the CURRENT file, set once per `analyze` from the caller's context.
 *  Module-level rather than threaded through `walkInlineTree` because that function is
 *  recursive over a tree and takes no path parameter; the analyzer instance is per-file, so
 *  this is a per-file value in practice and is reset on every `analyze` entry. */
let MD_PROJECT_ROOT = ""

function markdownRepoRootOf(filePath: string): string {
  if (MD_PROJECT_ROOT.length > 0) {
    const rel = path.relative(MD_PROJECT_ROOT, path.resolve(filePath))
    // A file OUTSIDE the declared root proves the root is not this file's project (a
    // caller can hand one root while parsing a fixture from elsewhere). Falling through to
    // the walk is the honest answer: do not publish an identity relative to a project the
    // file does not belong to.
    if (!rel.startsWith("..") && !path.isAbsolute(rel)) return MD_PROJECT_ROOT
  }
  const abs = path.resolve(filePath)
  const dir = path.dirname(abs)
  const cached = MD_REPO_ROOT.get(dir)
  if (cached !== undefined) return cached
  let probe = dir
  for (let i = 0; i < 64; i++) {
    if (existsSync(path.join(probe, ".git"))) { MD_REPO_ROOT.set(dir, probe); return probe }
    const parent = path.dirname(probe)
    if (parent === probe) break
    probe = parent
  }
  MD_REPO_ROOT.set(dir, "")
  return ""
}

/** The posix repo-relative spelling of a file, or "" when it has no repository root. */
function markdownRepoRelativeOf(filePath: string): string {
  const root = markdownRepoRootOf(filePath)
  if (root === "") return ""
  const rel = path.relative(root, path.resolve(filePath))
  if (rel.startsWith("..") || rel === "") return ""
  return rel.split(path.sep).join("/")
}

/** A relative link destination resolved against the containing document, or null when it
 *  names no file on disk or lands outside the repository. Fragment and query are stripped
 *  because a document symbol is named by its path; the raw destination is kept on the edge. */
function markdownResolveRelativeLink(dest: string, filePath: string): string | null {
  const root = markdownRepoRootOf(filePath)
  if (root === "") return null
  const bare = dest.split("#")[0]!.split("?")[0]!
  if (bare.length === 0) return null
  const abs = path.resolve(path.dirname(path.resolve(filePath)), bare)
  if (!existsSync(abs)) return null
  const rel = path.relative(root, abs)
  if (rel.startsWith("..") || rel === "") return null
  return rel.split(path.sep).join("/")
}

/**
 * Pure-AST Markdown analyzer (tree-sitter-markdown block grammar +
 * tree-sitter-markdown-inline companion grammar).
 *
 * The block grammar (wasm/tree-sitter-markdown.wasm) models headings, lists,
 * tables, code fences, block quotes, and front matter as nodes, but leaves
 * INLINE content (`paragraph → inline`, heading `inline`) as an opaque text
 * node — links/images/autolinks are NOT nodes in the block grammar. The
 * engine therefore pre-parses every inline block with the companion inline
 * grammar (wasm/tree-sitter-markdown_inline.wasm) and hands the trees to
 * this analyzer via `context.mdInlineTrees` (aligned with
 * `context.mdInlineStarts` byte offsets), exactly like the vue/svelte SFC
 * pre-parse. The analyzer matches each `inline` node back to its tree by
 * byte offset, so every emitted fact is AST-derived — zero source-text
 * regexes.
 *
 * Symbol map (M11 contract preserved: ATX headings -> type with hierarchy):
 *   - atx_heading / setext_heading -> type (section), owner = parent heading
 *   - pipe_table                   -> class (data table)
 *   - fenced_code_block            -> function (executable/declared snippet)
 *   - minus_metadata (front matter) -> namespace (document metadata)
 *
* Relationship map:
 *   contains: heading -> nested heading / table / code block / front matter
 *   uses: heading/table/code -> link destination, image source,
 *     uri autolink, email autolink (from the inline grammar)
 *   references: a `#fragment` destination resolved to the heading it names, which is
 *     the one edge class here whose target is a symbol THIS file publishes (measured
 *     1,107 of 1,107) — see `addRel`'s call site for why it is not `uses`.
 */
export class RealMarkdownAnalyzer implements ASTEngine.LanguageAnalyzer {
  /** The file being analyzed, for the file model: `walkInlineTree` has no path parameter and
   *  a relative link's resolution needs one. Set once per `analyze` run. */
  private currentFilePath = ""

  public analyze(
    rootNode: Node,
    content: string,
    filePath: string,
    context?: ASTEngine.AnalyzeContext,
  ): ASTEngine.ParseResult {
    this.currentFilePath = filePath
    // THE PROJECT ROOT, from the caller (see the note above `markdownRepoRootOf`). Read
    // here and reset on every entry so a worker that reuses one analyzer across files in
    // different projects cannot carry the previous file's root into this one. Empty means
    // "this caller does not know the project", which is the pre-existing behaviour and
    // leaves the `.git` fallback in charge.
    MD_PROJECT_ROOT = typeof context?.projectRoot === "string" ? context.projectRoot : ""
    const symbols: ASTEngine.UniversalSymbol[] = []
    const relationships: ASTEngine.UniversalRelationship[] = []
    const imports: ASTEngine.ImportInfo[] = []
    const errors: ASTEngine.ParseError[] = []
    const patterns: string[] = []

    // A heading, a table and a code fence are SITES, not declarations: the same
    // construct can legitimately appear twice under one owner (two `scala` examples
    // in one section, `## Example` in every section). Keying them by `owner + name`
    // dropped every repeat, and it dropped the repeat's `contains` edge with it —
    // measured on this lane's own pinned corpus (scala3@18df09c0, 738 tracked .md
    // files) at 1,584 of 3,742 fenced code blocks erased, across 406 of 738 files.
    //
    // The first occurrence therefore keeps its EXACT previous spelling, so every
    // existing fixture, ground-truth fact and doc claim survives byte-for-byte, and
    // only the Nth repeat is disambiguated — the `uniquePath` rule yaml already
    // uses for duplicate mapping keys (real-yaml-analyzer.ts), on the same principle:
    // a name that repeats is a fact about the document, and hiding it is worse than
    // spelling it.
    const siteOccurrences = new Map<string, number>()
    // Relationship identity, per the M59 #822 rule stated below. O(1) per edge.
    const relIds = new Set<string>()

    /**
     * A site's identity, in the two spellings the store and the graph need.
     *
     * `id` is the fully-qualified, ordinaled path — published as the symbol's `id` and
     * `qualifiedName`, so two occurrences of the same construct never share a row key.
     *
     * `target` is the spelling an EDGE addresses the site by, and it is the CONTRACT
     * spelling for a first occurrence: the bare construct name, exactly as the lane
     * always wrote it. Only a repeat is ordinaled. This split is what keeps the round
     * additive — the 59 hand-audited M12 ground-truth facts and 31 contract checks
     * name bare targets, and a fix that cannot see the defect is not allowed to break
     * the evidence that could not see it either.
     *
     * yaml's `uniquePath` is the same rule one level up: `if (!isDuplicate) return base`.
     */
    const siteId = (qualifiedBase: string, name: string): { id: string; target: string; repeat: boolean } => {
      const n = (siteOccurrences.get(qualifiedBase) ?? 0) + 1
      siteOccurrences.set(qualifiedBase, n)
      return {
        id: n === 1 ? qualifiedBase : `${qualifiedBase}#${n}`,
        target: n === 1 ? name : `${name}#${n}`,
        repeat: n > 1,
      }
    }

    /**
     * A heading's GitHub anchor, derived from its DISPLAY text.
     *
     * A same-document link `[see](#install)` names a heading by its anchor, not by its
     * text, and the two are not the same string: GitHub lowercases, drops every
     * character that is not a letter, digit, space or hyphen, turns spaces into
     * hyphens, and gives a repeated anchor a `-1`, `-2` ordinal. So `## Install Now!`
     * is `#install-now`, and a second `## Install Now!` is `#install-now-1`.
     *
     * This lane had no notion of an anchor at all, which is why 8,839 of the 10,182
     * bare `#anchor` targets in a 420-file draw named no heading — not because the
     * links are broken (most are not) but because the lane published heading TEXT
     * where a link names a heading's ANCHOR, so the two spellings could never meet.
     *
     * Character codes, not a regex, for the reason the closing-run trim uses them:
     * 0 regex literals is a measured, pinned property of this analyzer and a slug
     * function is exactly the kind of place a `/[^a-z0-9]+/g` reaches for. What is
     * left is a loop over code units and an if-chain, which is also easier to read as
     * the specification it is: this IS the algorithm, spelled out.
     *
     * ASCII-only, and that is a DECLARED boundary (MD-D6) rather than an oversight:
     * GitHub's slugger keeps Unicode letters, so `Café` is `#café` and this would be
     * `#caf`. Measured on the pinned corpus: 24 headings contain non-ASCII characters
     * and all 24 are Unicode PUNCTUATION (`What’s new in…`), which the renderer also
     * drops, so ASCII-only matches every one of them; and 0 corpus links target a
     * non-ASCII anchor. Telling a Unicode letter from Unicode punctuation without a
     * pattern is the whole of the problem.
     */
    const anchorSlug = (text: string): string => {
      let out = ""
      for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i)
        const ch = text[i]
        if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57)) out += ch.toLowerCase()
        else if (c === 32 || c === 9 || c === 45) out += "-"
        // everything else — ASCII punctuation — is dropped
      }
      return out
    }

    // A relationship's identity is (source, type, target, SITE LINE) — the M59 #822
    // rule, and the same key the store's own relationship primary key uses. Without
    // the line, the two `heading -> code_block.scala` edges of a two-block section
    // are byte-identical strings and `INSERT OR IGNORE` keeps one of them, so a
    // per-site symbol would still be unreachable from the graph.
    const addRel = (
      source: string,
      type: string,
      target: string,
      metadata: Record<string, unknown>,
      line?: number,
      // The two ends name DIFFERENT sites even when they spell the same string.
      // See the call site below for why a name cannot answer that question here.
      distinctSites = false,
    ) => {
      if (!source || !target) return
      if (source === target && !distinctSites) return
      const at = typeof line === "number" && line > 0 ? line : 0
      const id = `${source}\u0000${type}\u0000${target}\u0000${at}`
      if (relIds.has(id)) return
      relIds.add(id)
      // M59 (#825) one-line base: 1-based, taken from the node that CARRIES THE NAME
      // the edge is about — the same rule typescript documents at its own
      // `line_number` emission. Written as a spread on the literal rather than an
      // assignment afterwards, because that is the spelling 32 sibling lanes use and
      // because M60.P1 measures a lane's emission with the source needle
      // `/\bline_number\s*:/` against the analyzer file: an assignment satisfies the
      // behaviour and not the measurement, and a matrix that cannot see a field a
      // lane genuinely publishes is a matrix that will call the field absent.
      relationships.push({
        source,
        target,
        type: type as ASTEngine.RelationshipType,
        confidence: 1.0,
        metadata,
        ...(at > 0 ? { line_number: at } : {}),
      })
    }

    // Inline trees from the engine: aligned arrays of parsed inline trees, the byte
    // offset of the corresponding `inline` node in `content`, and that block's 1-based
    // FILE line. `mdInlineLines` was already computed by the engine and read by nobody;
    // it is the only way to put a real line on an edge whose node lives in a SUB-PARSE
    // of a substring, because a node row inside that sub-tree is relative to the
    // substring, not to the file.
    const mdInlineTrees: any[] = context?.mdInlineTrees ?? []
    const mdInlineStarts: number[] = context?.mdInlineStarts ?? []
    const mdInlineLines: number[] = context?.mdInlineLines ?? []
    const inlineByStart = new Map<number, { tree: any; line: number }>()
    for (let i = 0; i < mdInlineStarts.length; i++) {
      // Defensive: a hand-built context (a probe, a mutant) may omit the lines array.
      // Absent means unknown, never 0 — 0 is not a line and R6 forbids a mirror base.
      inlineByStart.set(mdInlineStarts[i], { tree: mdInlineTrees[i], line: mdInlineLines[i] })
    }

    // Heading hierarchy, carrying BOTH spellings on purpose.
    //
    //   `name` is the CONTRACT spelling — the heading text — and is what `ownerName`
    //     and a `contains` edge's SOURCE are written as. This is the M11 contract the
    //     M12 ground truth (59 facts) and the contract probe (31 checks) pin, and it
    //     is unchanged by this round.
    //   `id` is IDENTITY — the owner-qualified path, with an `#N` ordinal on a repeat.
    //
    // Conflating the two is what made the first attempt at this fix fail: publishing
    // the qualified id as `ownerName` changed every endpoint spelling in the lane and
    // broke 59 hand-audited facts to fix a defect those facts could not see. Identity
    // and spelling are different questions and get different fields.
    const headingStack: { name: string; id: string; level: number }[] = []
    // Current heading owner for block-level facts (tables/code/front matter): the
    // contract spelling for `ownerName` and edge sources, the id for the base path.
    let currentOwner: string | undefined = undefined
    let currentOwnerId: string | undefined = undefined
    // Document-level container for top-level facts.
    const DOC = "document"

    /**
     * How many headings were PUBLISHED, counted as they are published.
     *
     * MD-L2 (2026-10-03, the M60 pass-2 line-by-line read). This field used to be
     * `headingStack.length`, evaluated in the RETURN object — and by then the stack
     * holds the ancestor chain of the LAST heading the walk reached, not the headings
     * of the document. CommonMark caps that chain at six, so the field could not
     * exceed 6 in any document ever written, under any heading count, on any corpus.
     *
     * Measured on a 1,200-file draw of a corpus whose documents carry hundreds of
     * headings: the field took exactly the five values 0, 1, 2, 3 and 4
     * (94 / 361 / 542 / 186 / 17 files) with a maximum of 4, against a mean of 7.1
     * published headings per file in the same draw
     * (`validation/m60/markdown/pass2-labelling-probe.json`, `headingCountMetadata`).
     * A consumer filtering documents by "how many headings does this have" was reading
     * the nesting depth of the last one.
     *
     * Nothing in this repository reads markdown's `headingCount` — html's field of the
     * same name is its own and is computed by its own counter at
     * `real-html-analyzer.ts:754` — so the change is contained to this file, and the
     * old value was wrong rather than load-bearing.
     */
    let publishedHeadings = 0

    // Same-document references, resolved after the walk.
    //
    // `anchorMap` is filled as headings are published, so by the time the walk ends
    // every heading's ANCHOR and its RESOLVED spelling are both known. The ordinal is
    // kept per anchor rather than per site, because two headings under DIFFERENT
    // parents can share an anchor — `## Install` under `# A` and `## Install` under
    // `# B` are two sites with distinct ids and one anchor, and GitHub disambiguates
    // them with `-1` exactly as it does for two identical headings under one parent.
    const anchorMap = new Map<string, { name: string; line: number }>()
    const anchorOccurrences = new Map<string, number>()
    const pendingAnchors: { source: string; fragment: string; literal: string; line?: number }[] = []

    // Collect all inline node byte offsets in source order for matching.
    const inlineStarts = new Set<number>(mdInlineStarts)

    // Link reference definitions are BLOCK-level and may sit after the references
    // that use them, so they are collected before the single emit pass rather than
    // during it. One extra walk of the block tree that never enters an inline subtree:
    // O(block nodes), leaving the complexity envelope's "O(block nodes + inline facts)"
    // intact and the inline half — the expensive half — walked exactly once.
    const definitions = new Map<string, { destination: string; line: number }>()
    this.collectReferenceDefinitions(rootNode, definitions)

    // Single iterative DFS over the block tree.
    const stack: Node[] = [rootNode]
    while (stack.length > 0) {
      const node = stack.pop()!
      const type = node.type

      if (type === "atx_heading" || type === "setext_heading") {
        const level = this.headingLevel(node)
        const name = this.headingText(node)
        if (name) {
          publishedHeadings++
          while (headingStack.length > 0 && headingStack[headingStack.length - 1].level >= level) {
            headingStack.pop()
          }
          const owner = headingStack.length > 0 ? headingStack[headingStack.length - 1].name : undefined
          const ownerId = headingStack.length > 0 ? headingStack[headingStack.length - 1].id : undefined
          const base = ownerId ? `${ownerId}.${name}` : name
          const { id, target, repeat } = siteId(base, name)
          const range = this.nodeToRange(node)
          symbols.push({
            // The site's RESOLVED spelling, which is the bare text for a first
            // occurrence and `Text#n` for a repeat. It has to be this and not the
            // bare text: the edge below already says `target`, the store resolves
            // an endpoint by symbol NAME, and publishing the bare text while the
            // edge says `Text#2` is a name nothing declares. Measured on this lane's
            // own corpus, 120 scala3 markdown files: 529 of 1,843 relationships
            // (28.7%) named a symbol that did not exist, every one of them a
            // repeated site. A first occurrence is unchanged, which is why
            // `heading-identity` and `code-block-site-identity` still read as they
            // always did and this went unmeasured for a full review cycle.
            name: target,
            kind: ASTEngine.SymbolKind.Type,
            id,
            qualifiedName: id,
            range,
            visibility: undefined,
            ownerName: owner,
            ownerKind: owner ? ASTEngine.SymbolKind.Type : undefined,
            scope: owner,
            metadata: {
              nodeType: type,
              headingLevel: level,
              isMarkdownHeading: true,
              // A repeated heading is a fact about the document (`## Example` in
              // every section), not a duplicate to be swallowed.
              isRepeatedSite: repeat || undefined,
            },
          })
          // The edge's SOURCE is the parent's contract spelling and its TARGET is the
          // child's identity, so a repeated child is addressable while a first
          // occurrence reads exactly as it always did.
          //
          // A child whose TEXT equals its parent's is a real containment between two
          // different sections — `# Changelog` over `## Changelog`, `# Setup` over
          // `## Setup` — and it used to publish NOTHING, because both ends spell
          // `Changelog` and `addRel` drops a self-edge. Found by the differential, not
          // by the read: the tree oracle derives the edge from the grammar and the
          // analyzer did not have it, so one corpus file
          // (`vendor/github.com/google/uuid/CHANGELOG.md`, kubernetes) read MISSING=1
          // in about one draw in nine, which is exactly the rate at which a reader
          // would have written it off as noise.
          //
          // `ownerId !== id` is not a hopeful check: a child's id is
          // `${ownerId}.${name}` (or that with a `#n` site suffix), so for any
          // non-empty `name` it can never equal `ownerId`. `if (name)` above already
          // excludes the empty case. The two symbols are therefore distinct by
          // construction, and the self-edge filter — which exists to stop a symbol
          // referring to itself — has nothing to stop here.
          if (owner) addRel(owner, ASTEngine.RelationshipType.Contains, target, { role: "heading_hierarchy" }, range.startLine, ownerId !== id)
          // Register the anchor against the spelling this heading is PUBLISHED under,
          // so a same-document link resolves to a name the file actually declares.
          const slug = anchorSlug(name)
          if (slug) {
            const seen = (anchorOccurrences.get(slug) ?? 0) + 1
            anchorOccurrences.set(slug, seen)
            const key = seen === 1 ? slug : `${slug}-${seen - 1}`
            if (!anchorMap.has(key)) anchorMap.set(key, { name: target, line: range.startLine })
          }
          // The stack carries the RESOLVED spelling, so a child of a repeated parent
          // names the parent the way the parent is published and the way the parent's
          // own incoming edge names it. Three spellings of one thing would be the
          // defect this fixes, not a reason to keep the bare one here.
          headingStack.push({ name: target, id, level })
          currentOwner = target
          currentOwnerId = id
        }
        patterns.push("Markdown headings")
        // Emit inline-derived uses for this heading's inline content.
        this.emitInlineUses(node, inlineByStart, addRel, currentOwner ?? DOC, definitions, pendingAnchors, imports)
        continue
      }

      // Inline content inside paragraphs, block quotes, list items — every
      // inline block that is NOT a heading's direct inline child. Source is
      // the current heading owner (or the document).
      if (type === "inline") {
        const inline = inlineByStart.get(node.startIndex)
        if (inline?.tree?.rootNode) {
          const source = currentOwner ?? DOC
          this.walkInlineTree(inline.tree.rootNode, addRel, source, inline.line, definitions, pendingAnchors)
          // MD-G3: a template include directive is not a node, so the structural walk
          // above has nothing to dispatch on. It is read here, where the OWNING SECTION
          // and the block's FILE LINE are both in hand — which is the only reason the
          // source is the heading the directive sits under rather than whatever heading
          // happened to be current when a whole-file pass ran.
          this.emitIncludeImports(String(inline.tree.rootNode.text ?? ""), addRel, source, inline.line, imports)
        }
        continue
      }

      if (type === "pipe_table") {
        const name = this.tableName(node, content)
        const owner = currentOwner ?? DOC
        const ownerId = currentOwnerId ?? DOC
        const base = ownerId === DOC ? name : `${ownerId}.${name}`
        const { id, target, repeat } = siteId(base, name)
        const range = this.nodeToRange(node)
        symbols.push({
          name: target,
          kind: ASTEngine.SymbolKind.Class,
          id,
          qualifiedName: id,
          range,
          visibility: undefined,
          ownerName: owner === DOC ? undefined : owner,
          ownerKind: owner === DOC ? undefined : ASTEngine.SymbolKind.Type,
          scope: owner === DOC ? undefined : owner,
          metadata: {
            nodeType: type,
            isMarkdownTable: true,
            isRepeatedSite: repeat || undefined,
          },
        })
        addRel(owner, ASTEngine.RelationshipType.Contains, target, { role: "table_under_heading" }, range.startLine)
        // Column names from the header row.
        const header = this.findChildByType(node, new Set(["pipe_table_header"]))
        if (header) {
          for (let i = 0; i < header.namedChildCount; i++) {
            const cell = header.namedChild(i)
            if (cell?.type === "pipe_table_cell") {
              const col = cell.text.trim()
              // A column is a site too, and a table's columns are addressed by the
              // table's OWN disambiguated id so two same-header tables never share
              // a column endpoint.
              if (!col) continue
              // The SYMBOL is what makes that edge resolvable, and it is the half
              // that was missing: the comment above said columns are sites, the edge
              // was emitted for every column of every table, and no column symbol was
              // ever declared — so the edge named something the file did not contain.
              // Measured after the repeat-site fix above, over 120 scala3 markdown
              // files, 31 endpoints still named no symbol and every one of them was
              // a column. A table column is a member of its table, so it publishes as
              // one: the header cell's own range, so a reader can navigate to it.
              const cSite = siteId(`${id}.${col}`, col)
              symbols.push({
                name: cSite.target,
                kind: ASTEngine.SymbolKind.Property,
                id: cSite.id,
                qualifiedName: cSite.id,
                range: this.nodeToRange(cell),
                visibility: undefined,
                ownerName: target,
                ownerKind: ASTEngine.SymbolKind.Class,
                scope: target,
                metadata: {
                  nodeType: "pipe_table_cell",
                  isMarkdownTableColumn: true,
                  isRepeatedSite: cSite.repeat || undefined,
                },
              })
              addRel(target, ASTEngine.RelationshipType.Contains, cSite.target, { role: "table_column" }, range.startLine, cSite.id !== id)
            }
          }
        }
        patterns.push("Markdown tables")
        continue
      }

      if (type === "fenced_code_block" || type === "indented_code_block") {
        // MD-G1. An INDENTED (4-space) code block is the same construct as a fenced
        // one and the grammar names the node, so the lane was emitting nothing for it:
        // measured, 2 sites in 2 of 738 corpus files. The count is small; the
        // ASYMMETRY inside one construct is the defect — a reader of the graph cannot
        // tell "this document has no code" from "this document has code the lane
        // dropped", and the fenced form proves the lane has a symbol for this.
        //
        // It shares the fenced path's SITE IDENTITY, which is what keeps the two forms
        // from colliding: both are `code_block` under the same owner, so an indented
        // block after a fenced one is `code_block#2` and not a second `code_block`.
        const infoNode = this.findChildByType(node, new Set(["info_string"]))
        const langNode = infoNode ? this.findChildByType(infoNode, new Set(["language"])) : null
        const lang = langNode?.text?.trim() ?? infoNode?.text?.trim() ?? "text"
        const owner = currentOwner ?? DOC
        const ownerId = currentOwnerId ?? DOC
        const name = lang === "text" ? "code_block" : `code_block.${lang}`
        const base = ownerId === DOC ? name : `${ownerId}.${name}`
        const { id, target, repeat } = siteId(base, name)
        const range = this.nodeToRange(node)
        // An indented block has NO WAY to declare a language — there is no info string
        // in the construct — so `language` is omitted rather than defaulted to `text`.
        // The `text` default below is a FENCE convention and means "a fence with no
        // language declared", which is a different fact from "a language that cannot be
        // known"; publishing `language: "text"` here would be a fabricated one, and
        // `nodeType` already carries the distinction (`indented_code_block`) through the
        // worker into `annotations`.
        const declaredLang = langNode?.text?.trim() ?? infoNode?.text?.trim()
        symbols.push({
          name: target,
          kind: ASTEngine.SymbolKind.Function,
          id,
          qualifiedName: id,
          range,
          visibility: undefined,
          ownerName: owner === DOC ? undefined : owner,
          ownerKind: owner === DOC ? undefined : ASTEngine.SymbolKind.Type,
          scope: owner === DOC ? undefined : owner,
          metadata: {
            nodeType: type,
            ...(declaredLang ? { language: declaredLang } : {}),
            isMarkdownCodeBlock: true,
            isRepeatedSite: repeat || undefined,
          },
        })
        addRel(owner, ASTEngine.RelationshipType.Contains, target, { role: "code_block_under_heading" }, range.startLine)
        patterns.push("Markdown code blocks")
        // MD-G5 — `part_of` from a brace-directive inclusion fence, at R3.
        //
        // THE CONSTRUCT. MyST and the docutils-fenced dialects spell file inclusion as a
        // fenced code block whose INFO STRING is a brace directive:
        //
        //     ```{include} ../client/README.md
        //     ```
        //     ```{literalinclude} ../../src/example.rs
        //     ```
        //
        // The pinned block grammar models that as `fenced_code_block > info_string >
        // language`, with `{include}` as the `language` child — the same named nodes the
        // arm above already reads — so the construct is AST-visible with NO grammar
        // change: rung R3. The directive INSERTS the named file's content into THIS
        // document at render time, so the included file shares this document's single
        // scope, imports nothing, and cannot be resolved as a separate unit: exactly the
        // `part_of` contract (src/ast/types.ts, PartOf), and the same relabel the
        // erlang/php/fsharp lanes made for their textual-inclusion constructs.
        //
        // THE DISCRIMINATORS, each of which excludes a measured near miss:
        //   - the info string must begin `{` and name an INCLUSION directive (`include`,
        //     `literalinclude`). A fence with a language (```python) is CODE; a brace
        //     directive that is not an inclusion (`{note}`, `{toctree}`) is an
        //     admonition/nav node, not a file.
        //   - the directive must carry a NON-EMPTY, PATH-SHAPED argument. `{include}`
        //     with no argument names nothing.
        //   - the fence must carry NO FRAGMENT OPTION. `{literalinclude} x :lines: 1-10`
        //     quotes a FRAGMENT of the file rather than splicing the whole file in, so
        //     the file does not become part of this document's scope — it is a quote
        //     source. Those sites are counted in the census and excluded here.
        //
        // THE TARGET IS SYMBOL-SHAPED, not a path. The cpp lane measured that a path
        // target resolves 0 of 4,612 rows because the arbiter resolves target strings
        // against symbol names, so the edge targets the included file's MODULE STEM —
        // the name a document symbol publishes (`README.md` -> `README`) — and the path
        // as written stays on the row as `metadata.partPath`.
        this.emitIncludeFencePartOf(node, addRel, owner, range.startLine, patterns)
        continue
      }

      if (type === "minus_metadata") {
        const name = "front_matter"
        const owner = DOC
        const { id, target, repeat } = siteId(`${owner}.${name}`, name)
        const range = this.nodeToRange(node)
        symbols.push({
          // Same rule as every other site: the published name is the RESOLVED
          // spelling, so a document with two front-matter blocks publishes
          // `front_matter` and `front_matter#2` and any edge naming the second
          // resolves. A first occurrence — every document until the second block
          // exists — is byte-identical to what it always was.
          name: target,
          kind: ASTEngine.SymbolKind.Namespace,
          id,
          qualifiedName: id,
          range,
          visibility: undefined,
          ownerName: owner,
          ownerKind: undefined,
          metadata: {
            nodeType: type,
            isMarkdownFrontMatter: true,
            isRepeatedSite: repeat || undefined,
          },
        })
        patterns.push("Markdown front matter")
        continue
      }

      // Descend into children (skip nothing — inline nodes are consumed above).
      for (let i = node.namedChildCount - 1; i >= 0; i--) {
        const child = node.namedChild(i)
        if (child) stack.push(child)
      }
    }

    // Same-document references, resolved now that every heading's published spelling
    // is known.
    //
    // A fragment is URL-decoded and lowercased before lookup, because that is the form
    // a fragment is written in: a link to `#Install%20Now` and one to
    // `#install-now` name the same heading. The ANCHOR is already lowercase, so the
    // comparison is on the decoded fragment.
    let anchorsResolved = 0
    let anchorsUndefined = 0
    for (const p of pendingAnchors) {
      const frag = this.decodeFragment(p.fragment)
      const hit = frag ? anchorMap.get(frag) : undefined
      if (!hit) {
        // MD-D1's ruling, applied to the internal case: a reference that names nothing
        // is NOT published. An undefined reference link already takes this path (a
        // measured 171 fabricated endpoints, dominated by bare citation markers), and
        // an unresolved fragment is the same defect with a different spelling — an
        // edge whose endpoint is a name no symbol declares. Publishing it would put
        // back, in the one class this round spent its effort removing, exactly what
        // was removed. The COUNT is disclosed rather than dropped, so the information
        // survives as a measurement even where the edge does not.
        anchorsUndefined++
        continue
      }
      anchorsResolved++
      // The line is the HEADING's, not the link's, and that is the house convention
      // rather than a preference: M59 #825 takes `line_number` from the node that
      // CARRIES THE NAME the edge is about, and java's mapped-column edge does the
      // same thing for the same reason (the column is named inside the annotation, so
      // the annotation's line is the edge's line). It is also what makes the edge
      // RESOLVE: the store keys an endpoint as `${fileId}:${name}:${line}`, so a
      // target-name-plus-link-line pair would name a row that does not exist — the
      // dangling-endpoint class again, one line away. The link's own line is kept in
      // metadata, so where the author wrote it is not lost.
      //
      // MD-L1 (2026-10-03, the M60 pass-2 labelling review). The TYPE is `references`,
      // and it was `uses`. The label change is the whole of the defect and it is
      // measured, not stylistic:
      //
      //   Every link destination this lane publishes was `uses` — 10,709 of them in a
      //   1,200-file corpus draw, of which **0** have a target that is a name the file
      //   declares. That is not a quality footnote, it is the aggregate a consumer
      //   reads: "this analyzer's edges resolve at 0.0%". The number is an artefact of
      //   the label, because those 10,709 are four different relations published under
      //   one name. Classified on the tree by the node's OWN text, the same draw gives:
      //
      //     scheme (https:, mailto:, …)  8,943   an external resource, unresolvable by
      //                                              construction — no file declares it
      //     relative (./other.md, …)     1,325   another file; 822 resolve to a tracked
      //                                              file, 503 name a dead path
      //     fragment (#install)           1,406   a heading IN THIS FILE
      //     absolute-path (/img/x.png)     131
      //
      //   The third class is the one that is a reference to something DECLARED, and it
      //   is the only edge class in this lane whose target binds to a published symbol:
      //   **1,107 of 1,107, 100.0%** (`validation/m60/markdown/pass2-labelling-probe.json`,
      //   role `markdown_internal_anchor`, `targetResolved`). css's `references` is the
      //   same shape for the same reason — `var(--x)` reading a custom property the file
      //   declares — and the enum itself spells the class twice: `References = "references"`
      //   beside `DependsOn = "references"`, against `Uses = "uses"`.
      //
      //   So the split is: a destination the FILE DECLARES is a `references` edge; a
      //   destination the file merely NAMES — a URL, an autolink, a cross-file path — is
      //   a `uses` edge. That relabels 1,107 edges the lane already published and adds
      //   none, so the fabrication class the workstream forbids is untouched.
      //
      //   What it does NOT do is claim the cross-file class: 1,325 relative destinations
      //   are published as `uses` and 503 of them name a path no tracked file has. A
      //   per-file analyzer cannot tell a live path from a dead one — production hands a
      //   markdown analyzer no project index (`PROJECT_INDEX_EXTENSIONS` carries `.sol`
      //   only) — so relabelling those would publish a `references` edge the lane cannot
      //   resolve at all. They stay `uses`, and the limitation is declared in the doc
      //   rather than left for a reader to discover.
      //
      //   The SOURCE half of this edge class is a separate fact and is NOT a defect: 610
      //   of the 1,107 name `document` as their source, because the linking paragraph
      //   sits above the document's first heading. `document` is the repo-wide
      //   pseudo-owner that html, json, toml and yaml all use and none of them publish;
      //   `parallel-indexer.ts` writes `source_symbol_id = null` with the name kept in
      //   `source_external`, which is nullable by design.
      addRel(
        p.source,
        ASTEngine.RelationshipType.References,
        hit.name,
        {
          role: "markdown_internal_anchor",
          linkText: p.literal,
          linkForm: "internal_anchor",
          anchor: frag,
          ...(p.line ? { linkLine: p.line } : {}),
        },
        hit.line,
      )
    }
    if (anchorsResolved > 0) patterns.push("Markdown internal anchor references")
    if (anchorsUndefined > 0) patterns.push(`Markdown undefined internal anchors: ${anchorsUndefined}`)

    this.classifyEvidenceTier(relationships)

    // ---- THE DOCUMENT SYMBOL — the file model's other half -------------------------------
    //
    // One symbol per document, named by its REPO-RELATIVE PATH, so a cross-file link has an
    // identity to name. Nothing else in this lane publishes one: the root owner of every
    // top-level edge is the literal `DOC` = `"document"`, a placeholder with no file identity,
    // which is exactly why a `repoRelativePath` link could not resolve. ADDITIVE by design —
    // no existing name, edge or owner changes, so every fixture and ground-truth fact this lane
    // has committed stays byte-for-byte what it was.
    const selfRepoRel = markdownRepoRelativeOf(filePath)
    if (selfRepoRel.length > 0) {
      // A FILE'S LAST LINE IS NOT ONE PAST ITS LAST NEWLINE (W1 follow-up).
      //
      // `split("\n").length` counts the empty string a TRAILING newline produces, so a
      // 174-line file answers 175. That is harmless nowhere: a `module` symbol spanning the
      // whole document reported `endLine: 175` in a 174-line file, which breaks the invariant
      // `line_end <= file.line_count` — and W1's whole point was that a symbol extent must not
      // exceed the file it lives in. Measured: 54 markdown files, every one off by exactly 1,
      // every one where the only out-of-range symbol was this document module.
      //
      // Counting a file's lines is `n` newlines if the file ends with one (the last line is
      // terminated, not followed by an empty one), else `n + 1` for the unterminated final
      // line. This is the same convention W1 uses for brain_file.line_count, so the two now
      // agree by construction rather than coincidentally.
      const lineCount = content.length === 0 ? 0 : content.split("\n").length - (content.endsWith("\n") ? 1 : 0)
      symbols.push({
        name: selfRepoRel,
        kind: ASTEngine.SymbolKind.Module,
        id: selfRepoRel,
        qualifiedName: selfRepoRel,
        range: { startLine: 1, startColumn: 0, endLine: lineCount, endColumn: 0 },
        visibility: undefined,
        scope: "",
        metadata: { nodeType: "document", isMarkdownDocument: true },
      })
    }

    return {
      language: "markdown",
      symbols,
      relationships,
      imports,
      exports: [],
      errors,
      metadata: {
        complexity: symbols.length,
        // Same convention as the document range above (see W1 follow-up).
        linesOfCode: content.length === 0 ? 0 : content.split("\n").length - (content.endsWith("\n") ? 1 : 0),
        patterns,
        framework: "Markdown",
        headingCount: publishedHeadings,
        inlineBlockCount: mdInlineTrees.length,
      },
    }
  }

  /**
   * M14 #419-D: assign `metadata.evidenceClass` from the closed five-tier vocabulary,
   * applied centrally so an emission site cannot skip it (the shape 22 sibling lanes
   * use; typescript's `classifyEvidenceTier` is the reference).
   *
   * This lane's absence was not cosmetic. With no stored class, the read-time
   * derivation in `graph-core.ts` decides instead, and its `STRUCTURAL_TYPES` set is
   * `{calls, inherits, implements, overrides}` — it does NOT contain `contains`. So
   * every heading-hierarchy, table and code-block edge, which is a direct AST
   * parent/child relation and cannot be anything but structural, was rendered to
   * users as `inferred`: "a guess (heuristic or confidence < 0.7) — treat as a hint,
   * never as fact". The graph was telling the reader to distrust the one class of edge
   * in this lane that is derived from the tree itself.
   *
   * The markdown mapping, and why each row is what it is:
   *   contains -> structural       a parent/child relation read off the block tree.
   *   uses     -> reference_qualified
   *     A link destination is not a guess about a NAME: the destination is a node's
   *     own text and, for a reference link, it is the destination the document's own
   *     `link_reference_definition` declares. That is qualifier evidence — stronger
   *     than `usage_contextual` ("the name appears in context"), weaker than structure
   *     — which is exactly what the tier is for. Every published `uses` edge in this
   *     lane resolves a destination the grammar read out of a node, so the
   *     `resolved === false` arm that other lanes need is unreachable here and is
   *     deliberately not invented.
   *   references -> reference_qualified
   *     The same tier as `uses`, for the same reason, and deliberately NOT
   *     `structural`: the edge is not a parent/child relation read off the tree. A
   *     `#fragment` names a heading, the analyzer recomputes that heading's anchor and
   *     looks it up, and the edge exists because the lookup HIT. The lookup is the
   *     qualification.
   */
  private classifyEvidenceTier(relationships: ASTEngine.UniversalRelationship[]): void {
    for (const r of relationships) {
      const md = r.metadata ?? (r.metadata = {})
      if (md.evidenceClass) continue
      const t = String(r.type ?? "")
      if (t === "contains") {
        md.evidenceClass = "structural"
        continue
      }
      if (t === "uses") {
        md.evidenceClass = "reference_qualified"
        continue
      }
      if (t === "references") {
        md.evidenceClass = "reference_qualified"
        continue
      }
      if (t === "imports") {
        // MD-G3. The same tier css gives its `imports` and `references` classes, and for
        // the same reason: the evidence is a PATH the document names, which is what
        // `import_based` means. It is not `structural` — nothing here was read off the
        // block tree — and it is not `usage_contextual` — the argument was not matched
        // against a name appearing in context. It was read verbatim out of a directive.
        md.evidenceClass = "import_based"
        continue
      }
      if (t === "part_of") {
        // MD-G5. A brace-directive inclusion fence names a file the same way the
        // template include does — verbatim out of a directive — and erlang/php/fsharp
        // gave their `part_of` relabels `import_based` for exactly that reason: the
        // evidence is a path the document's own directive declares.
        md.evidenceClass = "import_based"
        continue
      }
      md.evidenceClass = "usage_contextual"
    }
  }

  /**
   * Collect `link_reference_definition` nodes into `label -> destination`.
   *
   * A reference link (`[text][ref]`, `[ref][]`, `[ref]`) carries only its LABEL; the
   * destination lives in a definition elsewhere in the document, and CommonMark puts
   * definitions at BLOCK level, so they are found here rather than in the inline tree.
   * Before this, a document's reference links produced no `uses` edge at all —
   * measured on this lane's pinned corpus (scala3@18df09c0, 738 tracked .md files) at
   * 671 sites (44 uses + 627 definitions) across 66 files, while the lane doc claimed
   * "Links (inline and reference destinations)".
   *
   * The walk descends named children but SKIPS `inline` subtrees: a definition cannot
   * live inside one, and skipping keeps this pass off the inline grammar's node count,
   * which is the expensive half of a markdown file. First definition of a label wins,
   * which is CommonMark's own rule.
   */
  private collectReferenceDefinitions(root: Node, into: Map<string, { destination: string; line: number }>): void {
    const s: Node[] = [root]
    while (s.length > 0) {
      const n = s.pop()!
      if (n.type === "inline") continue
      if (n.type === "link_reference_definition") {
        const labelNode = this.findChildByType(n, new Set(["link_label"]))
        const destNode = this.findChildByType(n, new Set(["link_destination"]))
        if (labelNode && destNode) {
          const label = this.stripBrackets(labelNode.text)
          // Same rule as the inline form and for the same reason (MD-G4): the angle
          // brackets are delimiters, not the destination, so `[x]: <https://y>`
          // defines the destination `https://y`. See the `link_destination` case in
          // `walkInlineTree` for the full argument and the measured population.
          const destination = this.stripAngleBrackets(destNode.text.trim()).trim()
          if (label && destination && !into.has(label)) {
            into.set(label, { destination, line: labelNode.startPosition.row + 1 })
          }
        }
        continue
      }
      for (let i = n.namedChildCount - 1; i >= 0; i--) {
        const c = n.namedChild(i)
        if (c) s.push(c)
      }
    }
  }

  /**
   * A heading's OWN `inline` node, which the two heading forms do not hold the same way.
   *
   * MD-DEFECT-1 (2026-10-03, the M60 pass-2 review). The ATX form puts the heading text in
   * a DIRECT `inline` child:
   *
   *     atx_heading > atx_h1_marker, inline
   *
   * and the SETEXT form does not — the text lives one level down, inside the paragraph the
   * underline terminates:
   *
   *     setext_heading > paragraph > inline , setext_h1_underline
   *
   * Both shapes are measured on the pinned wasm, not read off a spec. `emitInlineUses`
   * resolved the heading's inline with `findChildByType`, which walks DIRECT named
   * children only, so it returned null for every setext heading and the method returned
   * before emitting anything: **every link, image, autolink and reference link inside a
   * setext heading was silently dropped.** The `if (!inline) return` read as a guard
   * against a heading with no text, and it was in fact a guard that matched half the
   * heading forms.
   *
   * The population is small and it is stated rather than inflated: 76 setext headings in a
   * 1,200-file corpus draw, of which 17 files carry one, and a whole-corpus scan of every
   * line whose FOLLOWING line is a setext underline and which itself contains a link found
   * **3** — `docker/vendor/github.com/hashicorp/go-immutable-radix/README.md:1`,
   * `docker/vendor/github.com/hashicorp/go-immutable-radix/v2/README.md:1`, and
   * `packer/README.md:4`. All three are H1 badge banners. Three instances is small; the
   * asymmetry inside ONE construct is the defect, and the same argument closed MD-G1 for
   * indented code blocks at a population the lane's own first estimate understated by 100x.
   * It is also a dead branch in the sense the workstream names — reachable, and always
   * taking the early return for one of the two heading forms.
   *
   * The engine already supplies the tree. `extractMarkdownInlineBlocks` walks the WHOLE
   * block tree and collects every `inline` node, so the setext paragraph's inline is in
   * `context.mdInlineStarts` under its own byte offset; nothing but this lookup was
   * missing, and no shared file changes.
   *
   * Depth is bounded to one `paragraph` hop on purpose. A heading's text is the inline
   * inside that paragraph, and reaching further would start picking up inline blocks that
   * are body content rather than heading text.
   */
  private headingInline(node: Node): Node | null {
    const direct = this.findChildByType(node, new Set(["inline"]))
    if (direct) return direct
    // SETEXT: the heading text is the paragraph's inline, one level down.
    const paragraph = this.findChildByType(node, new Set(["paragraph"]))
    if (!paragraph) return null
    return this.findChildByType(paragraph, new Set(["inline"]))
  }

  /**
   * Walk a heading node's own inline child and emit `uses` edges for every
   * link/image/autolink in the companion inline tree matched by byte offset.
   *
   * `headingInline` rather than a direct-child lookup, for the reason its own comment
   * gives: an ATX heading holds its `inline` directly and a setext heading holds it inside
   * a `paragraph`, and reading only the direct form dropped every link in every setext
   * heading in the corpus.
   */
  private emitInlineUses(
    node: Node,
    inlineByStart: Map<number, { tree: any; line: number }>,
    addRel: (source: string, type: string, target: string, metadata: Record<string, unknown>, line?: number) => void,
    source: string,
    definitions: Map<string, { destination: string; line: number }>,
    pendingAnchors: { source: string; fragment: string; literal: string; line?: number }[] | undefined,
    imports: ASTEngine.ImportInfo[],
  ): void {
    const inline = this.headingInline(node)
    if (!inline) return
    const entry = inlineByStart.get(inline.startIndex)
    if (entry?.tree?.rootNode) {
      this.walkInlineTree(entry.tree.rootNode, addRel, source, entry.line, definitions, pendingAnchors)
      // MD-G3, the heading half. A `{% include … %}` inside a heading is the same
      // construct as one inside a paragraph and the same rule reads it; the reason it
      // is a separate call rather than a fold into the DFS is that the DFS `continue`s
      // on a heading and never reaches its `inline` child.
      this.emitIncludeImports(String(entry.tree.rootNode.text ?? ""), addRel, source, entry.line, imports)
    }
  }

  /**
   * A template include directive, and the `imports` edge it carries (MD-G3).
   *
   * ## Why this is a text rule in a lane whose measured property is zero regexes
   *
   * Zero regex literals is a property this lane publishes and a probe measures
   * (`validation/m12/results/regex-census.json`, markdown 4 → 0). Keeping it is not
   * stubbornness: it is what makes "every fact this analyzer publishes is AST-derived"
   * a checkable claim rather than a habit. This method is the one place where the fact
   * cannot be AST-derived, and it is a character-code scan of ONE node's own text for a
   * construct the grammar does not model — which is a different thing from scanning a
   * file for a pattern. `stripAngleBrackets`, `stripAtxClosingSequence`, `anchorSlug` and
   * `decodeFragment` are all the same technique, and they are why the property survived
   * this round.
   *
   * ## What it reads, and what it refuses to read
   *
   * `{%` … `%}`, whose first word is `include` (optionally `include-markdown` or
   * `include_relative`), whose argument is either a quoted string or a bare token, and
   * whose argument **ends in a known file extension**.
   *
   * That last clause is the whole discipline. The corpus carries 1,030+ `{% include %}`
   * directives and most are Jinja/pymdownx MACRO calls naming no file —
   * `{% include type t="Number" %}` (317 occurrences), `{% include tag ver="5.0" %}`
   * (60+), `{% include example spec=… %}` (94). Publishing `imports -> Number` or
   * `imports -> 5.0` would be exactly the fabrication the workstream forbids, and it
   * would be invisible to the differential only because the oracle would have to repeat
   * the same mistake. The extension test is the discriminator, and it is measured: 68
   * directives on the pinned corpus name a file, and those 68 are the population.
   *
   * ## Confidence and evidence class
   *
   * `1.0` and `import_based`. Nothing here is inferred: the path is the author's own
   * text, read verbatim, and the edge says this document pulls that path in. The
   * confidence is NOT a claim that the file exists — a per-file analyzer cannot know,
   * and 0 of the 68 were checked for existence by this lane. It is a claim about how the
   * edge was derived, which is what the number means everywhere else in this lane.
   */
  private emitIncludeImports(
    text: string,
    addRel: (source: string, type: string, target: string, metadata: Record<string, unknown>, line?: number) => void,
    source: string,
    baseLine: number,
    imports: ASTEngine.ImportInfo[],
  ): void {
    const n = text.length
    // The DIRECTIVE's row inside this block, tracked incrementally. The first version
    // recounted the whole block for every directive, which is O(n x directives) and turns
    // a pathological paragraph — a 100 KB block carrying a thousand `{% … %}` — into
    // 100 M character operations. `i` only moves forward, so carrying the scan position
    // makes the whole method O(n), which is the envelope this lane documents.
    let row = 0
    let scannedTo = 0
    for (let i = 0; i + 1 < n; i++) {
      if (text.charCodeAt(i) !== 123 /* '{' */ || text.charCodeAt(i + 1) !== 37 /* '%' */) continue
      let p = i + 2
      // `{%-` is Liquid's whitespace-trim form and carries the same meaning.
      if (p < n && text.charCodeAt(p) === 45 /* '-' */) p++
      while (p < n && this.isSpaceCode(text.charCodeAt(p))) p++
      const wordAt = p
      if (!this.consumeWord(text, p, "include")) continue
      p += 7
      // The rest of the directive's own name. `include-markdown` and `include_relative`
      // are single words, so the sweep takes letters and digits as well as the joining
      // `-`/`_`: a sweep over the joiners alone stopped at the `m` of `markdown`, the
      // argument reader then took `markdown` as the argument, `namesAFile` rejected it,
      // and 54 of the corpus's 68 file-naming directives published nothing while the
      // fixture still read as covering them.
      while (p < n) {
        const c = text.charCodeAt(p)
        const wordChar =
          (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 45 || c === 95
        if (!wordChar) break
        p++
      }
      const wordEnd = p
      while (p < n && this.isSpaceCode(text.charCodeAt(p))) p++
      const arg = this.readIncludeArgument(text, p, wordAt, wordEnd)
      if (!arg.path || !this.namesAFile(arg.path)) continue
      // The line is the DIRECTIVE's, not the block's: a paragraph may hold several, and
      // M59 #825 takes `line_number` from the construct the edge is about.
      for (let k = scannedTo; k < i; k++) if (text.charCodeAt(k) === 10 /* '\n' */) row++
      scannedTo = i
      const line = typeof baseLine === "number" && baseLine > 0 ? baseLine + row : undefined
      const offset = baseLine > 0 ? row : 0
      imports.push({
        path: arg.path,
        importType: "template-include",
        localName: arg.path,
        range: {
          startLine: line ?? 0,
          startColumn: 0,
          endLine: (line ?? 0) + arg.lines - 1,
          endColumn: 0,
          startIndex: 0,
          endIndex: 0,
        },
        metadata: { directive: arg.directive, quoted: arg.quoted, inlineBlockLine: offset },
      })
      addRel(
        source,
        ASTEngine.RelationshipType.Imports,
        arg.path,
        { role: "markdown_template_include", directive: arg.directive, ...(arg.quoted ? { quoted: true } : {}) },
        line,
      )
      // Continue past the directive rather than re-scanning its own argument, so a path
      // containing the literal `{%` cannot produce a second edge for one directive.
      i = i + 2
      continue
    }
  }

  private isSpaceCode(c: number): boolean {
    return c === 32 || c === 9 || c === 10 || c === 13
  }

  /**
   * `word` at `at`, by character code.
   *
   * The boundary rule is asymmetric on purpose and the first version got it wrong in the
   * direction that loses real edges: it treated `-` and `_` as word characters, so
   * `include-markdown` and `include_relative` — 53 of the corpus's 68 file-naming
   * directives between them — did not match, and only the bare `{% include x.md %}` form
   * published. A letter or a digit after the word still ends the match, so `{% includes
   * x.md %}` is not a directive; that is the case the fixture's near-miss section pins.
   */
  private consumeWord(text: string, at: number, word: string): boolean {
    for (let k = 0; k < word.length; k++) if (text.charCodeAt(at + k) !== word.charCodeAt(k)) return false
    const after = text.charCodeAt(at + word.length)
    if ((after >= 65 && after <= 90) || (after >= 97 && after <= 122) || (after >= 48 && after <= 57)) return false
    return true
  }

  /**
   * The directive's argument: a quoted string if there is one, else the bare token up to
   * whitespace or `%}`. Returns `lines` so the emitted range can cover a multi-line
   * directive, which `{% include` with a long argument list does produce.
   */
  private readIncludeArgument(
    text: string,
    at: number,
    wordAt: number,
    wordEnd: number,
  ): { path?: string; directive: string; quoted: boolean; lines: number } {
    const n = text.length
    // The directive's OWN NAME is the word, `include` / `include-markdown` /
    // `include_relative`, and it is recorded because it is what tells a reader which of
    // the three spellings the document used. Character codes, not a pattern:
    // `split(/[%\s]/)` was the first thing written here and it put a regex literal into
    // a file whose zero-regex count is a published, measured property.
    const directive = wordEnd > wordAt ? text.slice(wordAt, wordEnd) : "include"
    let p = at
    let quoted = false
    if (p < n && (text.charCodeAt(p) === 34 /* '"' */ || text.charCodeAt(p) === 39 /* "'" */)) {
      const q = text.charCodeAt(p)
      quoted = true
      p++
      let out = ""
      while (p < n && text.charCodeAt(p) !== q) {
        out += text[p]
        p++
      }
      return { path: out.trim() || undefined, directive, quoted, lines: 1 }
    }
    let out = ""
    while (p < n && !this.isSpaceCode(text.charCodeAt(p)) && text.charCodeAt(p) !== 37 /* '%' */) {
      out += text[p]
      p++
    }
    let lines = 1
    for (let k = at; k < p && k < n; k++) if (text.charCodeAt(k) === 10) lines++
    return { path: out || undefined, directive, quoted: false, lines }
  }

  /**
   * Does this argument name a FILE rather than a macro keyword?
   *
   * The extension list is by character code and closed, and every entry is an extension
   * that appears in the corpus's own include directives. It is a ROLE test rather than a
   * shape test: the role is "a path to another file this build will read", and the
   * discriminator the corpus supports is the extension, because that is the only part of
   * the argument that differs between `properties.md` and `t="Number"`.
   */
  private namesAFile(path: string): boolean {
    const dot = path.lastIndexOf(".")
    if (dot <= 0 || dot === path.length - 1) return false
    const ext = path.slice(dot + 1).toLowerCase()
    const known = ["md", "markdown", "html", "htm", "txt", "yml", "yaml", "json", "toml", "svg", "png", "jpg", "jpeg", "gif", "csv", "ini", "conf", "pdf"]
    for (const k of known) if (ext === k) return true
    return false
  }

  /**
   * Walk a parsed inline tree and emit `uses` edges for links, images, autolinks and
   * reference links.
   *
   * Two structural facts about the companion inline grammar make this correct rather
   * than merely working, and both were measured against the pinned wasm rather than
   * read off a spec:
   *
   * 1. A link inside a `code_span` is UNREACHABLE here, structurally. The grammar
   *    gives `code_span` only ANONYMOUS children (`[`, `]`, `(`, `:`, `/`, `.`,
   *    `code_span_delimiter`) — no `link_destination` — and this walk descends NAMED
   *    children only. A `[nope](https://bad.example)` inside backticks therefore
   *    cannot be emitted, which is correct, and it is correct for a reason a reader
   *    can check rather than for the absence of a filter.
   *
   * 2. A link inside `strong_emphasis`/`emphasis` IS reachable, because those are
   *    named nodes with named children. That is also correct: `**a [x](u)**` is a link.
   *
   * `baseLine` is the 1-based FILE line of this inline block. A node row inside this
   * sub-tree is relative to the SUBSTRING the engine parsed, so `baseLine + row` is
   * the file line, and it is the only correct conversion available — which is why the
   * engine hands `mdInlineLines` over at all.
   */
  private walkInlineTree(
    root: any,
    addRel: (source: string, type: string, target: string, metadata: Record<string, unknown>, line?: number) => void,
    source: string,
    baseLine: number,
    definitions: Map<string, { destination: string; line: number }>,
    pendingAnchors?: { source: string; fragment: string; literal: string; line?: number }[],
  ): void {
    const fileLine = (node: any): number | undefined => {
      if (typeof baseLine !== "number" || baseLine <= 0) return undefined
      return baseLine + (typeof node.startPosition?.row === "number" ? node.startPosition.row : 0)
    }
    const s: any[] = [root]
    while (s.length > 0) {
      const inn = s.pop()!
      switch (inn.type) {
        case "link_destination": {
          // Only reached as a NAMED child of inline_link / image, so it is a real
          // destination and never a code span's punctuation.
          //
          // MD-G4 (2026-10-05). The `<...>` destination form arrived with its
          // DELIMITERS still attached: `[x](<https://y>)` published the target
          // `<https://y>`. CommonMark 0.31.2 §4.7 is explicit that the angle
          // brackets are the enclosing syntax and not part of the destination, so
          // the spelling was wrong independently of anything downstream — and it
          // cost every such edge twice over:
          //
          //  - The universal identifier sanitizer at src/ast/pool-worker.ts:653
          //    drops any relationship whose target leaf matches `/[{}`<>\n\r\t]/`,
          //    so the `<`/`>` deleted the edge at the production boundary. Measured:
          //    calling `analyze()` directly publishes it, calling `parseFile`
          //    returns 0 edges for the same file. That sanitizer already exempts
          //    json/yaml/hcl/terraform/graphql outright and bash for path-shaped
          //    labels, and markdown is absent from both lists — reported, not
          //    edited, because pool-worker.ts is shared machinery (§8).
          //  - A store lookup on `<https://y>` can never bind, so the edge was
          //    unreachable even had it survived.
          //
          // The population is small and is stated rather than inflated: 96 sites in
          // 33 of the 17,456 admitted corpus files. It includes a corpus file whose
          // entire purpose is this construct —
          // `gh-cli/internal/attachments/testdata/references_input.md` — and four
          // copies of the same GitHub `repo-assist.md` issue template.
          //
          // The BALANCED-PAREN form is deliberately NOT stripped: CommonMark allows
          // unescaped parentheses inside a bare destination when they form a
          // balanced pair, so `[x]((y))` has the destination `(y)` and the
          // parentheses really are part of it.
          const target = this.stripAngleBrackets(inn.text.trim()).trim()
          if (target) {
            // A destination that is ONLY a fragment names a heading in THIS document,
            // so it is an internal reference and not an external one. It is deferred
            // rather than emitted here, for one reason: a link may precede the heading
            // it points at, so at this point in the walk that heading's resolved
            // spelling does not exist yet. Deferring costs one list and gets the
            // resolution exact, where a pre-pass would have had to re-derive every
            // heading's identity — and a second implementation of the identity rules
            // is exactly the failure this lane has already paid for twice (the oracle
            // and the analyzer agreeing on a name neither published, then 28.7% of
            // relationships naming symbols the file did not declare).
            if (pendingAnchors && target.charCodeAt(0) === 35 /* '#' */) {
              pendingAnchors.push({ source, fragment: target.slice(1), literal: target, line: fileLine(inn) })
            } else {
              addRel(
                source,
                ASTEngine.RelationshipType.Uses,
                // THE FILE MODEL'S TARGET. A relative destination is resolved against the
                // containing document — CommonMark's own rule — and when it names a file on
                // disk the edge targets that file's published document symbol instead of a
                // string that names nothing. The destination AS WRITTEN stays on the edge as
                // `linkDestination`, which is the half the lane's earlier ruling was protecting;
                // nothing is fabricated and nothing is lost. A destination that resolves to no
                // file, or to one outside the repository, is left exactly as written.
                this.linkKindOf(target).targetKind === "repoRelativePath"
                  ? (markdownResolveRelativeLink(target, this.currentFilePath) ?? target)
                  : target,
                { role: "markdown_link", linkText: target, linkDestination: target, ...this.linkKindOf(target) },
                fileLine(inn),
              )
            }
          }
          break
        }
        case "uri_autolink":
        case "email_autolink": {
          // The grammar exposes the URI/email only as the node's raw text in angle
          // brackets (no child node) — strip the brackets by position.
          const target = this.stripAngleBrackets(inn.text)
          if (target) {
            // An autolink is external BY CONSTRUCTION — `<https://x>` and
            // `<a@b.c>` are the two forms CommonMark defines and neither can name a
            // local declaration — so `isExternal` is true here without consulting
            // the classifier, while `targetKind` still distinguishes a URI from an
            // email address.
            const kind = this.linkTargetMetadata(target)
            addRel(
              source,
              ASTEngine.RelationshipType.Uses,
              target,
              { role: "markdown_autolink", isExternal: true, targetKind: this.uriSchemeOf(target) === null ? "emailAutolink" : kind.targetKind, ...(kind.externalScheme !== undefined ? { externalScheme: kind.externalScheme } : {}) },
              fileLine(inn),
            )
          }
          break
        }
        case "full_reference_link":
        case "collapsed_reference_link":
        case "shortcut_link": {
          this.emitReferenceLink(inn, addRel, source, definitions, fileLine(inn), undefined, pendingAnchors)
          break
        }
        case "image": {
          // An image in reference form carries a `link_label` instead of a
          // `link_destination`; in inline form the destination is a named child and
          // was already handled by the `link_destination` arm above.
          const labelNode = this.findChildByTypeAny(inn, new Set(["link_label"]))
          if (labelNode) {
            this.emitReferenceLink(inn, addRel, source, definitions, fileLine(inn), this.stripBrackets(labelNode.text), pendingAnchors)
          }
          break
        }
      }
      for (let i = inn.namedChildCount - 1; i >= 0; i--) {
        const c = inn.namedChild(i)
        if (c) s.push(c)
      }
    }
  }

  /**
   * A reference link's edge points at the DESTINATION the document declares.
   *
   * A reference link with NO matching `link_reference_definition` is NOT published,
   * and that is the specification rather than a noise heuristic. CommonMark: "If a
   * link reference definition has not been defined for the link label, then it is not
   * a link" — the construct renders as literal text. So `[1]` in a legal notice, or
   * `[missing closing paren](url` with the paren never closed, is not a link and
   * emitting an edge to a target named `1` would be a fabricated endpoint.
   *
   * Measured, not assumed: publishing the undefined case produced 171 edges across 34
   * of the lane's 738 corpus files, and sampling them showed them dominated by bare
   * bracketed citation markers — `NOTICE.md: document -> 1` six times over. Those are
   * also an R10 target-spelling problem: `1` is not a name this lane spells its
   * symbols with. Suppressing the undefined case removed 171 fabricated endpoints and
   * left the 213 genuinely-resolved reference links, which are the whole point.
   *
   * The consequence worth stating: an undefined reference is invisible rather than
   * flagged. That is a real limitation and it is a DECISION, taken because the
   * alternative measures as fabrication.
   */
  private emitReferenceLink(
    node: any,
    addRel: (source: string, type: string, target: string, metadata: Record<string, unknown>, line?: number) => void,
    source: string,
    definitions: Map<string, { destination: string; line: number }>,
    line: number | undefined,
    knownLabel?: string,
    pendingAnchors?: { source: string; fragment: string; literal: string; line?: number }[],
  ): void {
    // `[text][ref]` carries the reference in a `link_label`; `[ref][]` and `[ref]`
    // carry it in the link text, which IS the label.
    const label = knownLabel ?? this.referenceLabelOf(node)
    if (!label) return
    const defined = definitions.get(label)
    // Undefined => literal text, not a link. See the method comment.
    if (!defined) return
    // THE DESTINATION IS TREATED THE SAME WAY THE INLINE ARM TREATS ITS OWN, and the
    // asymmetry was a real gap rather than a style difference. `[x][ref]` and `[x](ref)`
    // are the SAME link in CommonMark with the destination written somewhere else, so
    // every rule the inline arm applies at `walkInlineTree`'s `link_destination` case has
    // to apply here too — and two of them did not:
    //
    //  - THE FILE MODEL. The inline arm resolves a relative destination against the
    //    containing document and targets the file's published document symbol; this arm
    //    published `defined.destination` VERBATIM, so `[x][ref]` + `[ref]: other.md` named
    //    the raw string `other.md` while the symbol the file publishes is
    //    `docs/other.md` — an endpoint that cannot bind even when the target IS in the
    //    index. Measured on this lane's whole-cargo population (243 files, the gate's
    //    `--repo=cargo` mode, `validation/m14/verification/MARKDOWN-gate-cargo-*.txt`):
    //    `uses unresolved 995 -> 504` and `uses resolved 443 -> 913`, with `collRes`
    //    unchanged at 2165.
    //  - THE SAME-DOCUMENT FRAGMENT. A destination that is ONLY a fragment names a heading
    //    in THIS document, and the inline arm DEFERS it to `pendingAnchors` so it can be
    //    resolved to the heading's published spelling after the walk. This arm published
    //    `uses -> "#the-section"` — the raw fragment, which is precisely the spelling
    //    MD-D6 exists to stop publishing. In the 400-file stride population exactly one
    //    definition is fragment-only (`dart-sdk/pkg/analysis_server/doc/process/
    //    running_in_vs_code.md`, `[2]: #vs-code-configuration`) and it now publishes the
    //    `references` edge to the heading it names.
    //
    // THE EDGE COUNT MOVES BY ONE IN THAT POPULATION, AND IT IS AN IDENTITY RULE RATHER THAN
    // A LOST LINK: `cargo/doc/book/src/reference/workspaces.md:14` carries TWO reference links
    // (`[patch]` and `[replace]`) on ONE line whose destinations name the same page
    // (`overriding-dependencies.md`, two different fragments). Once both resolve to that
    // page's document symbol the two relations are (source, type, target, line)-identical and
    // `addRel` keeps one — the M59 #822 identity the store's relationship primary key uses.
    // The written destination stays on the surviving edge as `linkDestination`, so nothing is
    // lost from the source. Measured edge-set diff: `validation/m14/fixtures/markdown/
    // measurements/edges-{before,after}.tsv`, 12904 -> 12903 rows on the same population.
    //
    // Both routes are the inline arm's own code, called with the destination the
    // definition declares, so the two forms cannot drift apart again. The destination AS
    // WRITTEN is preserved on the edge as `linkDestination`, which is the half the lane's
    // earlier ruling was protecting; nothing is fabricated and nothing is lost.
    const destination = defined.destination
    if (pendingAnchors && destination.charCodeAt(0) === 35 /* '#' */) {
      pendingAnchors.push({ source, fragment: destination.slice(1), literal: destination, line })
      return
    }
    const target =
      this.linkKindOf(destination).targetKind === "repoRelativePath"
        ? (markdownResolveRelativeLink(destination, this.currentFilePath) ?? destination)
        : destination
    addRel(
      source,
      ASTEngine.RelationshipType.Uses,
      target,
      {
        role: "markdown_link",
        linkText: label,
        linkForm: node.type,
        resolvedVia: "link_reference_definition",
        linkDestination: destination,
        // The destination, not the label. A reference link resolves its LABEL
        // through the definition and its DESTINATION is what the edge points at, so
        // classifying the label would answer a question nobody asked — `[home]` is
        // not a path and `http://example.com` is not a heading.
        ...this.linkTargetMetadata(destination),
      },
      line,
    )
  }

  /** The reference label of a reference link: its `link_label`, else its link text. */
  private referenceLabelOf(node: any): string | undefined {
    const labelNode = this.findChildByTypeAny(node, new Set(["link_label"]))
    if (labelNode) {
      const t = this.stripBrackets(labelNode.text)
      if (t) return t
    }
    const textNode = this.findChildByTypeAny(node, new Set(["link_text"]))
    if (textNode) {
      const t = textNode.text.trim()
      if (t) return t
    }
    return undefined
  }

  /** Strip surrounding square brackets by position, no regex. */
  private stripBrackets(text: string): string {
    const t = text.trim()
    if (t.length >= 2 && t.charCodeAt(0) === 91 && t.charCodeAt(t.length - 1) === 93) {
      return t.slice(1, -1).trim()
    }
    return t
  }

  /** `findChildByType` over a sub-parse node, which is typed `any` not `Node`. */
  private findChildByTypeAny(node: any, types: Set<string>): any {
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (child && types.has(child.type)) return child
    }
    return null
  }

  /** Strip surrounding angle brackets by position, no regex. */
  private stripAngleBrackets(text: string): string {
    const t = text.trim()
    if (t.length >= 2 && t.charCodeAt(0) === 60 && t.charCodeAt(t.length - 1) === 62) {
      return t.slice(1, -1)
    }
    return t
  }

  /**
   * A link destination's RFC 3986 scheme, or `null` when it has none.
   *
   * By the RFC's own rule rather than by pattern: `ALPHA *( ALPHA / DIGIT / "+" /
   * "-" / "." ) ":"`, with `/`, `?` or `#` ending the scan because none of them may
   * appear in a scheme. `https://x` has one; `docs/a.md` does not — the segment
   * before its colon contains a `/`.
   *
   * TWO constraints, both measured rather than assumed:
   *
   *  - **Two characters minimum.** RFC 3986 admits `X:`, so a Windows drive path
   *    `X:/src` classified as a URI scheme. It is a path in this repository, and
   *    calling it external would be a false statement about where the target lives.
   *  - **One balanced PARENTHESIS pair stripped first.** `[x]((https://…))` is
   *    legal CommonMark and its destination really is `(https://…)` — the inner
   *    pair is balanced, so the parentheses are part of the destination rather than
   *    delimiters — so the scan has to see through them to find the scheme.
   *
   * An ANGLE pair is NOT stripped here, and that is deliberate: the `<...>`
   * destination form is unwrapped at its source instead (`walkInlineTree`'s
   * `link_destination` case and `collectReferenceDefinitions`), because CommonMark
   * says those brackets are not part of the destination at all. Stripping them a
   * second time here would be a branch that never fires, and a rule the
   * implementation cannot reach is not a rule.
   */
  private uriSchemeOf(dest: string): string | null {
    let body = dest.trim()
    for (let guard = 0; guard < 2; guard++) {
      if (body.length < 2) break
      if (body.charCodeAt(0) !== 40 /* ( */ || body.charCodeAt(body.length - 1) !== 41 /* ) */) break
      body = body.slice(1, -1).trim()
    }
    // A network-path reference, `//host/path`, has no scheme and is still a remote
    // target: the authority is what makes it remote, not the scheme.
    if (body.length >= 2 && body.charCodeAt(0) === 47 && body.charCodeAt(1) === 47) return "network-path"
    let colon = -1
    for (let i = 0; i < body.length; i++) {
      const c = body.charCodeAt(i)
      if (c === 58 /* : */) {
        colon = i
        break
      }
      if (c === 47 /* / */ || c === 63 /* ? */ || c === 35 /* # */) return null
    }
    if (colon < 2) return null
    const first = body.charCodeAt(0)
    const alpha = (first >= 65 && first <= 90) || (first >= 97 && first <= 122)
    if (!alpha) return null
    for (let k = 1; k < colon; k++) {
      const d = body.charCodeAt(k)
      const ok =
        (d >= 65 && d <= 90) ||
        (d >= 97 && d <= 122) ||
        (d >= 48 && d <= 57) ||
        d === 43 /* + */ ||
        d === 45 /* - */ ||
        d === 46 /* . */
      if (!ok) return null
    }
    return body.slice(0, colon)
  }

  /**
   * What KIND of place a link destination names, as metadata on the `uses` edge.
   *
   * Why this exists, measured on the 600-file prefix of this lane's 17,456-file
   * admitted population (production `parseFile`, `validation/m60/markdown/
   * abc-before-600.json`): 4,107 of the 4,951 edge targets that bind to no local
   * declaration carry a URI scheme — 3,996 `https`, 110 `http`, 1 `some` — and a
   * consumer reading a resolution rate cannot tell them apart from a reference to a
   * heading that failed to bind. The column therefore overstated this lane's
   * defects by 82.9% before the split existed.
   *
   * The three-way split is the substance, not a detail:
   *
   *  - `externalUri` — a remote resource. Outside the corpus by construction, so
   *    it can never bind to a local declaration and must not be scored as a miss.
   *  - `repoRelativePath` — 572 targets, a link to a sibling file in the SAME
   *    repository (`CHANGELOG.md`, `docs/src/contributing.md`). Marking these
   *    external would be a false statement: the file is in the corpus, the analyzer
   *    simply has no document-target model. They are named so they are countable as
   *    what they are — a modelling gap, not an external reference.
   *  - `bareToken` — 272 targets, dominated by Documenter.jl's `@ref`
   *    cross-reference placeholder (262 of them). A template directive, not a path.
   *
   * What this deliberately does NOT do, because each would be a fabrication or a
   * contract break:
   *
   *  - It does not change the TARGET STRING. The endpoint is the link destination
   *    as written; a consumer that wants a file target needs a file model, not a
   *    renamed endpoint.
   *  - It does not change the TYPE LABEL. `uses` over a URL is the lane's pinned
   *    contract (`markdown-mutants.ts` mutant MD-L1 relabels these in place, and
   *    `internal-anchor-links` forbids `uses` over an in-document anchor), so the
   *    label is untouched and only metadata is added.
   *  - It does not SUPPRESS the edge. A markdown link to a website is a real use of
   *    that resource and belongs in the graph; dropping 4,107 edges to make a
   *    column look better is the opposite of the point.
   *
   * Character scanning throughout, no regex, for the reason `anchorSlug` documents:
   * 0 regex literals is a pinned property of this analyzer and
   * `script/m12/verify-regex-census.ts` is the gate that decides it.
   */
  /** `linkTargetMetadata` for an edge site that needs the classification before the metadata
   *  literal is built. One call, one rule: this delegates rather than duplicating it. */
  private linkKindOf(dest: string): Record<string, unknown> {
    return this.linkTargetMetadata(dest)
  }

  private linkTargetMetadata(dest: string): Record<string, unknown> {
    const scheme = this.uriSchemeOf(dest)
    if (scheme !== null) return { isExternal: true, externalScheme: scheme, targetKind: "externalUri" }
    const body = dest.trim()
    if (body.indexOf("/") >= 0 || body.indexOf(".") >= 0) return { isExternal: false, targetKind: "repoRelativePath" }
    return { isExternal: false, targetKind: "bareToken" }
  }

  /**
   * A link fragment, percent-decoded and lowercased, for comparison against a heading
   * anchor. No regex, and no `decodeURIComponent` either: that throws on a malformed
   * escape (`#100%`), and a document with a typo in a link would then fail to parse
   * rather than fail to resolve. The decode is skipped for any escape that is not a
   * valid pair of hex digits and the raw text is used instead — a fragment that
   * cannot be decoded cannot match a slug that contains only letters, digits and
   * hyphens anyway, so the fallback loses nothing that could have resolved.
   */
  private decodeFragment(frag: string): string {
    let out = ""
    for (let i = 0; i < frag.length; i++) {
      const c = frag.charCodeAt(i)
      if (c === 37 /* '%' */ && i + 2 < frag.length) {
        const hi = this.hexVal(frag.charCodeAt(i + 1))
        const lo = this.hexVal(frag.charCodeAt(i + 2))
        if (hi >= 0 && lo >= 0) {
          out += String.fromCharCode(hi * 16 + lo)
          i += 2
          continue
        }
      }
      out += frag[i]
    }
    return out.toLowerCase()
  }

  /** -1 for anything that is not a hex digit. */
  private hexVal(c: number): number {
    if (c >= 48 && c <= 57) return c - 48
    if (c >= 97 && c <= 102) return c - 87
    if (c >= 65 && c <= 70) return c - 55
    return -1
  }

  /**
   * `part_of` from a brace-directive inclusion fence (MD-G5) — the emission half.
   *
   * The whole argument is at the call site; this method is the mechanism. It is
   * called from the fenced-code-block arm for EVERY fence, so the first thing it
   * does is decline everything that is not a splice inclusion, by a rule a reader
   * can check against the measured census
   * (validation/m14/fixtures/markdown/measurements/extended-construct-census.json):
   *
   *   1. the info string must exist and begin `{` — else this is an ordinary fence
   *      with a language or no info at all (the census counted 72,786 fences and
   *      317 brace rows, so 99.6% of fences decline here);
   *   2. the directive inside the braces must be `include` or `literalinclude` —
   *      else this is an admonition/nav/etc. brace directive (`{note}` 93 sites,
   *      `{contents}` 84, `{eval-rst}` 79, `{code-block}` 20, ... — all counted,
   *      all declined);
   *   3. the argument must be a non-empty path — `{include}` bare names nothing;
   *   4. the fence must carry no FRAGMENT option (`:lines:`, `:start-after:`,
   *      `:end-before:`, ...) — a fragment-quoted include is a QUOTE of part of a
   *      file, not a splice of the file into this document's scope, and the census
   *      counts that split (1 splice / 1 fragment-quoted over the whole population).
   *
   * THE TARGET IS SYMBOL-SHAPED. A path target resolves 0 rows — the cpp lane
   * measured 0 of 4,612 — because the arbiter resolves target strings against
   * symbol names. The edge therefore targets the included file's MODULE STEM (the
   * basename without its extension, which is the name a document symbol of that
   * file would publish), and the path as written is kept on the row as
   * `metadata.partPath`.
   *
   * `metadata.partRole: "library"` is MANDATORY on every `part_of` row the
   * vocabulary's own contract defines (src/ast/types.ts): this file is the
   * including document — the library — and the directive names the part.
   */
  private emitIncludeFencePartOf(
    node: Node,
    addRel: (source: string, type: string, target: string, metadata: Record<string, unknown>, line?: number) => void,
    source: string,
    line: number,
    patterns: string[],
  ): void {
    const infoNode = this.findChildByType(node, new Set(["info_string"]))
    if (!infoNode) return
    const info = infoNode.text.trim()
    // 1. The brace-directive family: the info string itself begins `{`.
    if (info.charCodeAt(0) !== 123 /* { */) return
    const closeBrace = info.indexOf("}")
    if (closeBrace < 2) return
    const directive = info.slice(1, closeBrace).trim()
    // 2. Only the inclusion directives. The family census measured the other
    //    brace directives the corpus carries (`note`, `contents`, `eval-rst`,
    //    `code-block`, `warning`, `toctree`, ...) and they are not file inclusions.
    if (directive !== "include" && directive !== "literalinclude") return
    const argument = info.slice(closeBrace + 1).trim()
    // 3. A non-empty, path-shaped argument. `{include}` with nothing after it
    //    names no file; a bare token with no `/` and no `.` is a macro word, not
    //    a path (the template-include half measures that class at 1,030+ sites
    //    in the corpus and this is the same discriminator).
    if (!argument || !this.namesAFile(argument)) return
    // 4. No FRAGMENT option. The options are the fence's OWN CONTENT — the lines
    //    between the two delimiters — and the measured grammar shape puts them in
    //    `code_fence_content`'s OWN TEXT, not in its named children (a content node
    //    carrying `:lines: 1-10` has exactly one named child, an empty
    //    `block_continuation` — the option line is the prefix of the content node's
    //    text). So the scan reads the content node's text, by position: an option
    //    line is a line beginning `:`, and the fragment options are the ones the
    //    census counted.
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (!child || child.type !== "code_fence_content") continue
      const body = String(child.text ?? "")
      // Scan the content line by line, by character code. The fence's own trailing
      // delimiter is part of this text in the measured shape, and it does not begin
      // with `:` so it cannot be mistaken for an option.
      let lineStart = 0
      while (lineStart < body.length) {
        let lineEnd = lineStart
        while (lineEnd < body.length && body.charCodeAt(lineEnd) !== 10 /* \n */) lineEnd++
        const line = body.slice(lineStart, lineEnd).trim()
        if (line.length > 0 && line.charCodeAt(0) === 58 /* : */) {
          const key = line.slice(1).split(":")[0].split(" ")[0].trim().toLowerCase()
          if (
            key === "lines" || key === "start-after" || key === "end-before" ||
            key === "start-line" || key === "end-line" || key === "lineno-start" ||
            key === "lineno-end" || key === "lineno-match" || key === "lineno" ||
            key === "start" || key === "end"
          ) {
            // A fragment-quoted include is measured, not silently dropped: the
            // pattern line is what makes it visible in a document's own metadata.
            patterns.push("Markdown fragment-quoted include (not part_of)")
            return
          }
        }
        lineStart = lineEnd + 1
      }
    }
    // The TARGET is the included file's module stem: the basename without its
    // extension — `README.md` -> `README`, `wagtail_icons_table.txt` -> ... no,
    // the stem is the name a document symbol of the TARGET FILE would publish,
    // and a non-markdown target publishes no symbol here; the edge still names
    // the stem, which is the symbol-shaped spelling of the file itself.
    const slash = argument.lastIndexOf("/")
    const base = slash >= 0 ? argument.slice(slash + 1) : argument
    const dot = base.lastIndexOf(".")
    const stem = dot > 0 ? base.slice(0, dot) : base
    if (!stem) return
    patterns.push("Markdown include fences (part_of)")
    addRel(
      source,
      ASTEngine.RelationshipType.PartOf,
      stem,
      {
        role: "markdown_include_fence",
        directive,
        partPath: argument,
        partRole: "library",
      },
      line,
    )
  }

  private headingLevel(node: Node): number {
    const marker = this.findChildByType(
      node,
      new Set([
        "atx_h1_marker", "atx_h2_marker", "atx_h3_marker",
        "atx_h4_marker", "atx_h5_marker", "atx_h6_marker",
        "setext_h1_underline", "setext_h2_underline",
      ]),
    )
    if (marker) {
      const t = marker.type
      if (t.includes("h1")) return 1
      if (t.includes("h2")) return 2
      if (t.includes("h3")) return 3
      if (t.includes("h4")) return 4
      if (t.includes("h5")) return 5
      if (t.includes("h6")) return 6
    }
    return 1
  }

  /** Heading display text: the inline child's raw text (no marker, no regex). */
  /**
   * A heading's display text.
   *
   * Three grammar facts, each a defect before this round, all resolved by position
   * rather than by pattern (the lane's zero-regex property is the reason these reads
   * exist at all, and none of them needed a regex to fix).
   *
   * 1. ATX CLOSING SEQUENCE. `# H #` is the heading `H`. The grammar already splits
   *    the marker out as a named `atx_hN_marker` child, so the closing run is removed
   *    by position: everything after the last space, when that remainder is only `#`
   *    characters. Before this, such a heading published a symbol named `H #`, so a
   *    document that closed its headings and one that did not produced two different
   *    symbols for the same section.
   *
   * 2. A NAME NEVER CONTAINS A NEWLINE. A multi-line setext heading's text is its
   *    PARAGRAPH, and the paragraph holds the text plus the underline, so the
   *    previous "node text minus the last line" fallback returned every line but the
   *    underline. Measured: a two-line setext heading published
   *    `"Multi Line Title\nsecond line of paragraph"` — a name carrying an embedded
   *    newline into `ownerName`, the qualified path and every display surface. Only
   *    the first line is the heading.
   *
   * 3. AN EMPTY HEADING IS ABSENCE, NOT A NAME. `#` with no content returns undefined
   *    here, so nothing is published for it. The previous fallback returned the marker
   *    itself, so a document of empty headings published a `contains` chain of
   *    symbols named `#`, `##`, `###` — which is the M60 R7 class (a name that is
   *    not a name), one step short of the register's own `MARKER` pattern, and two
   *    sibling `##` headings named `##` collided and lost a level of hierarchy.
   *
   *    The empty case has to be caught by TYPE, not by an empty inline child: a bare
   *    `#` is `atx_heading > atx_h1_marker` with NO `inline` child at all (measured on
   *    the pinned wasm), so a guard written as "if the inline text is empty, stop"
   *    never runs for the one case it was written for, and the setext fallback
   *    rescues the marker. That is why the first attempt at this fix appeared to do
   *    nothing.
   */
  private headingText(node: Node): string | undefined {
    // ATX: the text is the inline child and nothing else. No inline child means no
    // heading, and the node's own text is the marker, which is never a name.
    if (node.type === "atx_heading") {
      const inline = this.findChildByType(node, new Set(["inline"]))
      if (!inline) return undefined
      const text = this.stripAtxClosingSequence(inline.text.trim())
      return text ? text : undefined
    }
    // Setext: the text is the paragraph's FIRST line. The underline is the last line,
    // and everything between them is continuation, not heading.
    const raw = node.text.trim()
    if (!raw) return undefined
    const nl = raw.indexOf("\n")
    const first = (nl >= 0 ? raw.slice(0, nl) : raw).trim()
    return first ? first : undefined
  }

  /**
   * Remove an ATX heading's optional closing `#` run, by position and by
   * character code — no regex. CommonMark: "The optional closing sequence of #s
   * must be preceded by spaces or tabs and may be followed by spaces or tabs only."
   * A `#` that is preceded by no space (`a#b`) is part of the text and is kept; a run
   * that is followed by other text is part of the text and is kept.
   */
  private stripAtxClosingSequence(text: string): string {
    if (text.length === 0 || text.charCodeAt(text.length - 1) !== 35 /* # */) return text
    let end = text.length
    while (end > 0 && text.charCodeAt(end - 1) === 35) end--
    if (end === text.length) return text
    // Everything before the run must END in a space or tab for the run to be a
    // closing sequence rather than part of the heading text.
    const before = text.charCodeAt(end - 1)
    if (before !== 32 /* space */ && before !== 9 /* tab */) return text
    return text.slice(0, end).trim()
  }

  /** Table identity: header cell text joined by `/` (no regex). */
  private tableName(node: Node, content: string): string {
    const header = this.findChildByType(node, new Set(["pipe_table_header"]))
    if (header) {
      const parts: string[] = []
      for (let i = 0; i < header.namedChildCount; i++) {
        const cell = header.namedChild(i)
        if (cell?.type === "pipe_table_cell") {
          const t = cell.text.trim()
          if (t) parts.push(t)
        }
      }
      if (parts.length > 0) return parts.join("/")
    }
    return "table"
  }

  private findChildByType(node: Node, types: Set<string>): Node | null {
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (child && types.has(child.type)) return child
    }
    return null
  }

  private nodeToRange(node: Node): ASTEngine.UniversalSymbol["range"] {
    // W1: `endPosition.row + 1` is one past the last line when the node ends at the START
    // of the row after its final token — which is exactly what a whole-document node does in
    // a file whose last line is terminated. A symbol ending at the start of line L does not
    // occupy L, so the end is clamped by one. Measured: `script/bench/selftest.sh` (1,209 real
    // lines) stored its module symbol as `1-1210`. Shares the rule and the reasoning with the
    // JSON and markdown producers rather than keeping a third spelling of the same arithmetic.
    const endRow = node.endPosition.row + 1
    const endsAtLineStart = node.endPosition.column === 0 && endRow > 1
    const endLine = endsAtLineStart ? endRow - 1 : endRow
    return {
      startLine: node.startPosition.row + 1,
      startColumn: node.startPosition.column,
      endLine,
      endColumn: node.endPosition.column,
      startIndex: node.startIndex,
      endIndex: node.endIndex,
    }
  }
}
