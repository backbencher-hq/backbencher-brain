// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the handler for bb_search — the adapter that parses arguments, calls the owning engine, and shapes the tool result.
// WHICH TOOL IT SERVES — bb_search (see src/mcp/tools/bb_search/descriptor.ts for mutability, modes and schema).
// WHERE ITS EVIDENCE LIVES — docs/tools/bb_search.md, docs/BB_*.md for its guide page, validation/tools/bb_search/**, and the gate scripts named in its task.
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/mcp/tools/bb_search/descriptor.ts (schema/defaults), the owning engine modules it calls, docs/tools/bb_search.md, and its gate scripts.
// CONTRACTS IT MUST NOT BREAK — declared bounds, declared absence, freshness flags,
//   read/write boundary, and the no-regex policy (validation/tools/regex-allowlist.json).
// ─────────────────────────────────────────────────────────────────────────────

import type { ToolHandler } from "../shared"
import { textResult, resolveSafeReadPath, readIndexedFile, describeUnknownFilters } from "../shared"
import { BrainDatabase } from "../../../brain/database"
import { BrainTools } from "../../../ast/tools"
import { ASTEngine } from "../../../ast/engine"
import { resolveRowsFreshnessDetailed, buildStalenessEnvelope } from "../../../brain/freshness"
import { collectStaleFiles, maybeAutoRefresh, autoRefreshLine } from "../../../ast/auto-refresh"
import { relative, resolve, sep, isAbsolute } from "node:path"
import { readFileSync } from "node:fs"

/**
 * P2-2: the exact-symbol mode returns a BOUNDED source slice, not only metadata.
 *
 * The descriptor promises "exact symbol source", the record already carries the
 * indexed `byteStart`/`byteEnd`, and the whole file is on disk: a caller that
 * asked for the exact symbol should not have to make a second call (and file
 * mode returns the WHOLE file, up to 100k characters). Two bounds apply and both
 * are declared: the slice is capped at SYMBOL_SOURCE_MAX_CHARS, and an indexed
 * span past the current file end is truncated to the file (the file changed
 * after indexing). Byte offsets are the analyzer's unit; the engine's repair path
 * computed them in UTF-16 code units when the analyzer stored none, so a byte
 * slice that does not decode cleanly is retried as a character slice.
 */
const SYMBOL_SOURCE_MAX_CHARS = 2000

/**
 * SRCH-008 — the `symbol` mode page size.
 *
 * The mode treated an omitted `limit` as "the complete match set", which is a
 * promise it cannot keep within a caller's budget: a common name has thousands of
 * copies (measured: 7,839 for `title`, a 4.44 MiB / 15.4 s answer carrying
 * `truncated:false`). That flag was TRUE and the answer was still unusable —
 * completeness is not the same promise as usefulness. The fix is a BOUND, never a
 * cap lie: the default becomes a declared page, `totalMatches` keeps reporting
 * the true set size, and `truncated` tells the truth about that default.
 *
 * A caller who wants more passes an explicit `limit` (bounded at the door by
 * LIMIT_CEILING = 2000, which is still a page, not a corpus dump).
 */
const SYMBOL_DEFAULT_PAGE = 15

/**
 * SRCH-008 — the `symbol` mode payload ceiling, in characters of serialized rows.
 *
 * A page size alone does not bound the answer: every match carries a source slice
 * of up to SYMBOL_SOURCE_MAX_CHARS, so even a 2,000-row page is multi-megabyte.
 * The ceiling is generous (a caller asking for a large page gets one when it
 * fits) and the cut it causes is declared as `payload-byte-cap`, distinct from a
 * page cut, so a short answer never silently means two different things.
 */
const SYMBOL_PAYLOAD_MAX_CHARS = 512_000

/**
 * SRCH-005: stripping the root from an indexed relative path is a lexical
 * operation, not a pattern match — the `.replace(/^\/+/, "")` that used to sit
 * in symbol mode was a NEW regex in tool code, which the standing policy
 * (charter §7, validation/tools/regex-allowlist.json) forbids: a regex in tool
 * source is defect debt to be paid down, never extended. `startsWith`/`slice`
 * is exact for every input the pattern handled — "" , "/", "//a/b" and "a/b"
 * all produce the same result, and there is no backtracking to bound.
 */
/**
 * What to do next when a SYMBOL search finds nothing.
 *
 * SRCH-010 — the owner's second law is that a tool must be HELPFUL, not forced,
 * and its most concrete case is exactly this one: a symbol-index miss is where a
 * TEXT search is the right next move. The name may live in a string, a comment, a
 * config value or a file the indexer skipped, and "no results" alone tells the
 * caller nothing about that.
 *
 * DELIBERATELY APPENDED ONLY TO THE ZERO-RESULT BRANCH. A tool that suggests grep
 * on a SUCCESSFUL answer is the "forced" failure the same rule names, so this can
 * only ever be reached when the match set is genuinely empty.
 *
 * It states the CAUSE as a possibility, never as a diagnosis: the index cannot tell
 * a name that does not exist from one that exists only in unparsed text, and saying
 * "it is probably in a comment" would be a guess dressed as a finding.
 */
function emptyIndexMissPointer(query: string): string {
  return (
    `` +
    `\n  The symbol index matches NAMES from parsed source. If this is a string, a comment, a config value, ` +
    `or a file the indexer skipped, a text search will find it: rg -n ${JSON.stringify(query)} .` +
    `\n  If the file is expected to be indexed but is not, run: bb index --changed (or the bb_index tool with the project path).`
  )
}

function stripLeadingSlashes(path: string): string {
  let trimmed = path
  while (trimmed.startsWith("/")) trimmed = trimmed.slice(1)
  return trimmed
}
function symbolSourceSlice(
  projectPath: string,
  absolutePath: string,
  relativePath: string,
  byteStart: number | null,
  byteEnd: number | null,
): { source: string | null; sourceTruncated: boolean; sourceUnavailable?: string } {
  const candidate = absolutePath || (relativePath ? resolve(projectPath, relativePath) : "")
  if (!candidate) return { source: null, sourceTruncated: false, sourceUnavailable: "no file path on the indexed record" }
  try {
    // The slice is read from a path the index handed us; refuse one that escapes
    // the project root instead of turning a stale index row into a file read.
    const inside = relative(projectPath, candidate)
    if (!inside || inside.startsWith("..") || isAbsolute(inside)) return { source: null, sourceTruncated: false, sourceUnavailable: "recorded path escapes the project root" }
    const buffer = readFileSync(candidate)
    const start = byteStart != null && Number.isFinite(byteStart) && byteStart > 0 ? byteStart : 0
    if (start > buffer.length) return { source: null, sourceTruncated: false, sourceUnavailable: "indexed byte bounds are past the end of the file" }
    let end = byteEnd != null && Number.isFinite(byteEnd) && byteEnd > start ? byteEnd : buffer.length
    let truncated = false
    if (end > buffer.length) { end = buffer.length; truncated = true }
    let text = buffer.subarray(start, end).toString("utf8")
    if (text.includes("\uFFFD")) {
      const characters = buffer.toString("utf8")
      text = characters.slice(Math.min(start, characters.length), Math.min(end, characters.length))
    }
    if (text.length > SYMBOL_SOURCE_MAX_CHARS) { text = text.slice(0, SYMBOL_SOURCE_MAX_CHARS); truncated = true }
    return { source: text, sourceTruncated: truncated }
  } catch (error: any) {
    return { source: null, sourceTruncated: false, sourceUnavailable: `file could not be read: ${error?.message ?? "unknown error"}` }
  }
}

export const handler: ToolHandler = async (args, { projectId, projectPath }) => {
    const mode = args.mode === "content" ? "content" : args.mode === "symbol" || args.mode === "file" ? args.mode : "symbols"
    // Invalid input must return an MCP error
    // envelope, not throw out of the handler — a thrown error crashes the
    // whole tool call on hosts that do not wrap handlers in try/catch.
    // The registry advertises mode enum
    // [symbols, content, symbol, file] (and the docs example calls
    // mode:"symbols"), the validation layer accepts it — but this guard
    // rejected it. Surface truth: the advertised enum value must work.
    if (args.mode !== undefined && !"symbols content symbol file".split(" ").includes(String(args.mode))) {
      return textResult(`bb_search: unknown mode "${args.mode}" (known: symbols, content, symbol, file)`, true)
    }
    // `limit` is a page size AND a work budget. It has a floor (0 returns no
    // rows) and now a declared ceiling: above this the answer stops being a page
    // and becomes a corpus dump. Refused, not clamped — a clamped page would
    // look like the caller's request was honoured, which is the failure the
    // parameter exists to prevent.
    const LIMIT_CEILING = 2000
    if (args.limit !== undefined && Number(args.limit) > LIMIT_CEILING) {
      return textResult(
        `bb_search: limit must be between 0 and ${LIMIT_CEILING} — refused rather than clamped, so a returned page always means the page asked for`,
        true,
      )
    }
    // `exact` asks for whole-name matches; a regex is a pattern over names. The
    // combination was accepted and `exact` was silently ignored, so a caller who
    // asked for `^handle.*` "exactly" got a prefix match. An option a mode cannot
    // honour is refused, never dropped.
    if (args.regex === true && args.exact === true) {
      return textResult("bb_search symbols mode: exact and regex cannot be combined — exact asks for a whole-name match, regex asks for a pattern; pass one", true)
    }
    // A language / symbolKind value the index does not contain is reported as
    // an error, because a filter that excludes everything is indistinguishable
    // from a symbol that does not exist. Checked before any search work so the
    // correction arrives in the same round trip.
    if (mode === "symbols" || mode === "content") {
      const unknown = await describeUnknownFilters(projectId as string, args)
      if (unknown) return textResult(unknown, true)
    }
    if (mode === "file") {
      // The door refuses mode-irrelevant options; the handler keeps its own
      // guard for direct/library callers. `refresh` is the one option a caller
      // is most likely to pass here by mistake, because the schema describes it
      // without a mode scope — this mode never auto-refreshes.
      if (args.refresh !== undefined) {
        return textResult("bb_search file mode does not accept: refresh — accepted for file: mode, filePath (file mode never auto-refreshes; its stale remediation names the manual reindex command)", true)
      }
      let target: { absolute: string; relative: string }
      try {
        target = resolveSafeReadPath(projectPath, String(args.filePath))
      } catch (e: any) {
        return textResult(`bb_search mode=file: ${e?.message ?? "invalid path"}`, true)
      }
      const raw = await BrainDatabase.getRawInstance(projectId as any, { readonly: true })
      // Looked up by the INDEXED relative path first, not by the realpath'd
      // absolute one. resolveSafeReadPath returns realpathSync(candidate) while
      // brain_file.path holds the path the indexer was given, so a project
      // reached through a symlink (/tmp, /var on macOS, a symlinked checkout)
      // reported "file is not indexed" for a file that IS indexed. The relative
      // path is symlink-independent; the absolute path stays as a fallback for
      // an index built from realpaths.
      const byRelative = raw
        .prepare("SELECT id, language, file_hash FROM brain_file WHERE project_id=? AND relative_path=?")
        .get(projectId, target.relative) as { id: string; language: string; file_hash: string } | undefined
      const row = byRelative ?? (raw
        .prepare("SELECT id, language, file_hash FROM brain_file WHERE project_id=? AND path=?")
        .get(projectId, target.absolute) as { id: string; language: string; file_hash: string } | undefined)
      // An error envelope, not a throw: this handler's own contract,
      // stated above) is that invalid input returns isError, and the sibling
      // branches here already do.
      if (!row) return textResult(`bb_search mode=file: file is not indexed: ${target.relative}`, true)
      const read = readIndexedFile(target.absolute, projectPath, target.relative)
      if ("error" in read) return textResult(`bb_search mode=file: ${read.error}`, true)
      const content = read.content
      const maxChars = 100_000
      const truncated = content.length > maxChars
      // Freshness from the shared resolver — per-item flag + envelope
      // block (file-scope remediation names this exact file).
      const detail = resolveRowsFreshnessDetailed(raw, projectId as any, [{ fileId: row.id }])
      const fileStatus = detail.statuses.get(row.id) ?? "missing"
      return textResult(JSON.stringify({
        searchMode: "file",
        file: target.relative,
        fileId: row.id,
        language: row.language || "unknown",
        content: truncated ? content.slice(0, maxChars) : content,
        contentLength: content.length,
        truncated,
        // Declared so every mode's response names its match set, even the one
        // that can only ever match a single file.
        totalMatches: 1,
        stale: fileStatus !== "fresh",
        // This mode never auto-refreshes: it reads current source and measures
        // it against the index hash. The envelope must not claim a repair path
        // that does not exist here (nor name `refresh=false`, which this mode
        // rejects).
        freshness: buildStalenessEnvelope(detail.summary, { kind: "file", path: target.relative, autoRefresh: false }),
      }, null, 2))
    }
    if (mode === "content") {
      const { searchContent } = await import("../../../intelligence/search/content-search")
      // searchContent returns a typed array with meta attached (searchMode/staleCount/…).
      // JSON.stringify of an array drops those properties, so the wire response must
      // wrap the results in an explicit envelope — otherwise the mode and freshness
      // metadata silently vanish for every MCP/CLI consumer.
      const raw = await BrainDatabase.getRawInstance(projectId as any, { readonly: true })
      // The pass is rerunnable — when the first pass finds stale
      // files within budget we repair them inline and run AGAIN so the answer
      // reflects the repair, with the decision declared on the answer.
      const runPass = async () => {
        // offset was never forwarded, although searchContent fully supports it —
        // so offset:100 returned page 1 byte-identically and an agent paging
        // until the page came back empty never terminated.
        const results = await searchContent(projectId as any, String(args.query ?? ""), {
          maxResults: Number(args.limit ?? 15),
          offset: Number(args.offset ?? 0),
          languages: args.language ? [String(args.language)] : undefined,
          symbolKind: args.symbolKind ? String(args.symbolKind) : undefined,
        })
        // Freshness block from the shared resolver (rows carry fileId;
        // per-row stale flags are set by searchContent itself).
        const detail = resolveRowsFreshnessDetailed(raw, projectId as any, results.map((r: any) => ({ fileId: r.fileId })))
        // SRCH-009: this mode now declares a PAGE cut as well as a SCAN cut. The
        // engine's `truncated` means "the scan or the candidate set was bounded",
        // which is the honest answer to a different question than "is there more
        // of this match set I have not seen". Measured at the door before this
        // fix: `{query:"handle", limit:1}` answered `total:4, returned:1,
        // truncated:false` — a caller paging that answer reads the flag as "this
        // is all of it", which is the exact failure the flag exists to prevent.
        // The engine keeps its own meaning (bb_ask reads that field and has its
        // own owner); the PAGE bound is declared here, where the page is cut.
        const pageOffset = Number(args.offset ?? 0)
        const contentTotal = results.totalMatches ?? results.length
        const pageCut = pageOffset + results.length < contentTotal
        return {
          answer: {
            searchMode: "content",
            query: String(args.query ?? ""),
            // `total` is the MATCH SET and `returned` is the page. Reporting the
            // page length as `total` meant a caller could not tell one match
            // from fifteen, and a truncated page read as a complete one.
            total: contentTotal,
            returned: results.length,
            staleCount: results.staleCount ?? 0,
            freshCount: results.freshCount ?? 0,
            // staleCount/freshCount describe the RETURNED PAGE, while total
            // describes the whole match set; the names sat next to each other and
            // read as one set. Both remain for compatibility, and the page-local
            // meaning is now stated in a field name too.
            pageStaleCount: results.staleCount ?? 0,
            // True when EITHER bound fired — a scan cap or the page — because a
            // reader asking "is this the whole answer" needs both. The reason
            // names which; `pageCut` below separates them for a caller that
            // needs the distinction.
            truncated: (results.truncated ?? false) || pageCut,
            ...(results.truncationReason || pageCut
              ? {
                  truncationReason: [results.truncationReason, pageCut ? "page-limit" : null]
                    .filter((reason): reason is string => !!reason)
                    .join(","),
                }
              : {}),
            // Declared positively as well, so a caller can page without parsing
            // a reason string: the next offset to pass, or null at the end.
            pageCut,
            nextOffset: pageCut ? pageOffset + results.length : null,
            // Which route matched, and how much of the corpus has a searchable
            // body. Without these a caller cannot tell a phrase hit (the text
            // says this verbatim) from a keyword coincidence (it discusses the
            // same words), nor "nothing matched" from "nothing could match" on a
            // database indexed before bodies were stored. Declared in
            // SearchResults and populated by searchContent; carried here because a
            // disclosure that stops at the search layer is not a disclosure.
            ...(results.matchMode ? { matchMode: results.matchMode } : {}),
            // Which words carried the match, when the answer is a keyword
            // coincidence rather than the phrase that was asked for. This was
            // computed, declared in SearchResults, and then dropped here — so
            // the comment above ("a disclosure that stops at the search layer
            // is not a disclosure") was true of every OTHER field on this
            // object and false of this one.
            ...(results.termMatch ? { termMatch: results.termMatch } : {}),
            ...(results.bodyCoverage ? { bodyCoverage: results.bodyCoverage } : {}),
            freshness: buildStalenessEnvelope(detail.summary, { kind: "dir" }),
            results,
          },
          rows: results.map((r: any) => ({ fileId: r.fileId })),
          statuses: detail.statuses,
        }
      }
      const pass1 = await runPass()
      const staleFiles = collectStaleFiles(raw, pass1.rows, pass1.statuses)
      if (staleFiles.length > 0) {
        const decision = await maybeAutoRefresh(projectId, projectPath, staleFiles, { perCallOptOut: args.refresh === false })
        if (decision.action === "refreshed") {
          const pass2 = await runPass()
          return textResult(JSON.stringify({ ...pass2.answer, autoRefresh: autoRefreshLine(decision) }, null, 2))
        }
        if (decision.action === "declined") {
          // Honest decline: answer from existing data with the envelope, and
          // declare why the automatic repair did not run.
          return textResult(JSON.stringify({ ...pass1.answer, autoRefresh: autoRefreshLine(decision) }, null, 2))
        }
      }
      return textResult(JSON.stringify(pass1.answer, null, 2))
    }
    if (mode === "symbol") {
      // SRCH-004: `filePath` names the file a symbol lookup is scoped to, so a
      // path the index has never seen is a request the tool cannot honour — not
      // an empty match set. It used to answer `found:false, totalMatches:0` with
      // a file-scoped freshness block, which reads as "no such symbol in that
      // file" when the file itself is unknown, while `mode=file` refuses the
      // same path. Refused here, before any engine work, with a named reason.
      //
      // SRCH-003 — SETTLED BY HONOURING, NOT REFUSING. `offset` without `limit`
      // used to return the complete match set from position 0, because the page
      // expression was `pageLimit === null ? matches : matches.slice(...)`. Now
      // that SRCH-008 gives this mode a default page size, `offset` alone walks
      // real pages, so the option is APPLIED. (An interim patch refused it, which
      // would have been a second wrong answer: the option is meaningful — it
      // simply had no page to move.)
      const raw = await BrainDatabase.getRawInstance(projectId as any, { readonly: true })
      const filePath = typeof args.filePath === "string" ? args.filePath.split("\\").join("/") : undefined
      const scopedPath = filePath?.includes("/") ? resolve(projectPath, filePath) : undefined
      const relativeScope = scopedPath ? relative(projectPath, scopedPath).split(sep).join("/") : undefined
      // Refuse a scope the index has not indexed. Looked up ONCE here rather than
      // inside the rerunnable pass: whether the file is indexed does not change
      // between passes, and an unindexed scope must never be reported as a
      // symbol-shaped empty answer with a fabricated `missing: 1` freshness row.
      if (scopedPath) {
        const scopedFile = raw.prepare(
          "SELECT path FROM brain_file WHERE project_id = ? AND (relative_path = ? OR path = ?) LIMIT 1",
        ).get(projectId, relativeScope, scopedPath) as { path: string } | undefined
        if (!scopedFile) {
          return textResult(
            `bb_search mode=symbol: filePath is not indexed: ${relativeScope} — a symbol lookup cannot be scoped to a file the index does not contain. Check the path (project-relative), or index it with bb_index, or call mode=file for the on-disk file`,
            true,
          )
        }
      }
      // Rerunnable pass — repair stale files inline within
      // budget, then answer from the SECOND pass so the answer reflects the
      // repair (declared).
      // Both branches produce either an answer or an error envelope, so the
      // call sites must narrow the type before reading answer/rows/statuses.
      type SymbolPass = { answer: Record<string, unknown>; rows: Array<{ filePath: string }>; statuses: Map<string, string> } | { envelope: string }
      const runPass = async (): Promise<SymbolPass> => {
        let found: { matches: any[] }
        const scopeRows: Array<{ filePath: string }> = []
        try {
          const scopedFile = scopedPath ? raw.prepare(
            "SELECT path FROM brain_file WHERE project_id = ? AND (relative_path = ? OR path = ?) LIMIT 1",
          ).get(projectId, relativeScope, scopedPath) as { path: string } | undefined : undefined
          found = scopedPath && !scopedFile ? { matches: [] } : await ASTEngine.findSymbol(
            projectId, String(args.symbolName ?? args.query ?? "").trim(), scopedFile?.path ?? filePath,
          )
          // R1: the engine row's identity is `<projectId>:<relativePath>` and its
          // filesystem path is `absolutePath`; a filePath-scoped lookup compares
          // the path, never the id.
          if (scopedFile) found.matches = found.matches.filter(match => String(match.absolutePath ?? match.fileId) === scopedFile.path)
          if (scopedFile) scopeRows.push({ filePath: scopedFile.path })
          else if (scopedPath) scopeRows.push({ filePath: scopedPath })
        } catch (error: any) {
          // findSymbol's internals (dynamic import, DB handle) threw. The
          // handler returns an error envelope rather than letting a raw driver
          // or loader message reach the caller as a "successful" answer.
          return { envelope: `bb_search mode=symbol: ${error?.message ?? String(error)}` }
        }
        // Per-match stale flag + envelope block. The engine row carries the
        // filesystem path as `absolutePath` (R1); the resolver is given that.
        //
        // Paging (D12): a symbol name can legitimately be declared in many files
        // (a common method name), and the complete set can be enormous. With no
        // `limit` the mode keeps its original contract — the COMPLETE match set —
        // and a declared `truncated:false`. With `limit` it is a page over the
        // same complete set: `totalMatches` is the set size, `returned` the page,
        // `truncated` says whether the page is the whole set, and `offset` walks
        // it. 0 rows past the end and a declared total, never an empty answer that
        // reads as "no such symbol".
        const matches = (found as { matches: any[] }).matches ?? []
        const totalMatches = matches.length
        // SRCH-008: an omitted `limit` is a DEFAULT page, not "everything". This
        // mode used to return the complete match set when `limit` was absent, and
        // for a common name that is megabytes (7,839 copies of `title` on a real
        // index measured 4.44 MiB / 15.4 s with `truncated:false`). An explicit
        // `limit` is still honoured exactly; the door bounds it at LIMIT_CEILING.
        const explicitLimit = args.limit === undefined ? null : Number(args.limit)
        const pageLimit = explicitLimit ?? SYMBOL_DEFAULT_PAGE
        const pageOffset = Number(args.offset ?? 0)
        const page = matches.slice(pageOffset, pageOffset + pageLimit)
        // ORDER MATTERS — enrich, THEN measure, THEN cut, THEN resolve freshness.
        //
        // The row that is finally emitted is not the row `findSymbol` returned: it
        // gains `fileId`, a normalised `absolutePath`, a `source` slice (up to
        // SYMBOL_SOURCE_MAX_CHARS) and a `stale` flag. Measuring before that
        // enrichment understated the payload badly enough to make a declared
        // 512,000-character ceiling ship 613,422 bytes — the bound described the
        // engine's row, not the answer. So enrichment happens FIRST and the cut is
        // decided on what will actually be sent.
        for (const m of page) {
          const absolute = String(m.absolutePath ?? m.fileId ?? "")
          const relativeSymbolPath = stripLeadingSlashes(String(m.relativePath ?? "").split("\\").join("/"))
          // P2-2 identity gate: every mode reports a file the same way, as the
          // indexed file row id `<projectId>:<relativePath>` (content and file
          // modes already did; symbol mode used to leak the machine path here).
          // The machine path stays in `absolutePath` so a caller that needs to
          // open the file keeps it, but no mode's `fileId` carries a root.
          m.fileId = relativeSymbolPath ? `${String(projectId)}:${relativeSymbolPath}` : absolute
          m.absolutePath = absolute
          const sliced = symbolSourceSlice(
            projectPath as string,
            absolute,
            relativeSymbolPath,
            m.byteStart == null ? null : Number(m.byteStart),
            m.byteEnd == null ? null : Number(m.byteEnd),
          )
          m.source = sliced.source
          m.sourceTruncated = sliced.sourceTruncated
          if (sliced.sourceUnavailable) m.sourceUnavailable = sliced.sourceUnavailable
          // Placeholder so the measured shape matches the emitted shape; the real
          // value is resolved below for the delivered rows only.
          if (m.stale === undefined) m.stale = false
        }
        // Rows are kept in ranked order and the first row is ALWAYS delivered even
        // if it alone exceeds the ceiling: an empty page beside a non-zero match
        // set is exactly the "no results" confusion SRCH-006 fixed.
        //
        // A row contributes `pretty.length + 4*lines + 2` bytes to the emitted
        // document — its own indent-2 text, the four spaces the array nesting adds
        // to every line, and the separator — plus a fixed 2 for the document.
        let payloadChars = 2
        let take = 0
        for (const m of page) {
          const pretty = JSON.stringify(m, null, 2)
          const size = pretty.length + 4 * (pretty.split("\n").length + 1) + 2
          if (take > 0 && payloadChars + size > SYMBOL_PAYLOAD_MAX_CHARS) break
          payloadChars += size
          take++
        }
        const byteCut = take < page.length
        const delivered = page.slice(0, take)
        // Freshness is resolved for the DELIVERED rows only: rows that were cut
        // never reach the caller, so resolving them would be wasted I/O and would
        // make the freshness block describe a set nobody received.
        const rows = [...scopeRows, ...delivered.map((m: any) => ({ filePath: String(m.absolutePath ?? m.fileId ?? "") }))]
        const detail = resolveRowsFreshnessDetailed(raw, projectId as any, rows)
        for (const m of delivered) {
          m.stale = detail.statuses.get(String(m.absolutePath ?? m.fileId ?? "")) !== "fresh"
        }
        // Two INDEPENDENT cut reasons, each declared with its own name so a short
        // answer never silently means two different things: the page ran out of
        // `limit`, or the byte ceiling stopped it early.
        const pageCut = pageOffset + delivered.length < totalMatches
        const returned = delivered.length
        return {
          answer: {
            ...found,
            matches: delivered,
            // `found` spells out absence, because an empty `matches` array is
            // otherwise the same shape as a symbol with no output.
            found: totalMatches > 0,
            totalMatches,
            returned,
            // SRCH-008: `truncated` now tells the truth about the DEFAULT page.
            // It used to read `false` whenever the caller omitted `limit`, because
            // the page was the whole set — a true flag on an unusable answer. Any
            // cut of any kind is truncated, and the reason names WHICH cut.
            truncated: pageCut || byteCut,
            ...(pageCut ? { truncationReason: "page-limit", nextOffset: pageOffset + returned } : {}),
            ...(byteCut ? { truncationReason: pageCut ? "page-limit,payload-byte-cap" : "payload-byte-cap" } : {}),
            // The bound the caller must be able to read back: the page size that
            // applied, and whether it was the tool's default or their request.
            pageLimit,
            pageLimitIsDefault: explicitLimit === null,
            ...(byteCut ? { payloadChars, payloadMaxChars: SYMBOL_PAYLOAD_MAX_CHARS } : {}),
            freshness: buildStalenessEnvelope(detail.summary, relativeScope === undefined ? { kind: "dir" } : { kind: "file", path: relativeScope }),
          },
          rows,
          statuses: detail.statuses,
        }
      }
      const pass1 = await runPass()
      if ("envelope" in pass1) return textResult(pass1.envelope, true)
      const staleFiles = collectStaleFiles(raw, pass1.rows, pass1.statuses)
      if (staleFiles.length > 0) {
        const decision = await maybeAutoRefresh(projectId, projectPath, staleFiles, { perCallOptOut: args.refresh === false })
        if (decision.action === "refreshed") {
          const pass2 = await runPass()
          if ("envelope" in pass2) return textResult(pass2.envelope, true)
          return textResult(JSON.stringify({ ...pass2.answer, autoRefresh: autoRefreshLine(decision) }, null, 2))
        }
        if (decision.action === "declined") {
          return textResult(JSON.stringify({ ...pass1.answer, autoRefresh: autoRefreshLine(decision) }, null, 2))
        }
      }
      return textResult(JSON.stringify(pass1.answer, null, 2))
    }
    // Trimmed once, here, so the value echoed back in "no results for …" is the
    // value that was actually searched.
    const query = String(args.query ?? "").trim()
    if (!query) return textResult("bb_search: query must not be empty", true)
    // Rerunnable pass — the pass answers from the SECOND run
    // after an inline repair, with the decision declared on a trailing line.
    // No staleness (searchCode's own resolution found none) ⇒ one pass, zero
    // added cost, byte-identical output with the pre-A1 behavior.
    const runPass = async () => {
      const results: any = await BrainTools.searchCode(projectId, query, {
        maxResults: Number(args.limit ?? 15),
        languages: args.language ? [String(args.language)] : undefined,
        symbolKind: args.symbolKind ? String(args.symbolKind) : undefined,
        includeContent: args.includeContent === true,
        exact: args.exact === true,
        caseSensitive: args.caseSensitive === true,
        regex: args.regex === true,
        offset: Number(args.offset ?? 0),
      })
      // A stale row's snippet is read from CURRENT disk while its line numbers
      // come from the index, so the two describe different revisions of the
      // file. The [STALE] marker qualifies the record; the snippet line is
      // marked separately, because the bytes are on the NEXT line.
      const lines = results.map((result: any) => {
        const stale = result.stale ? " [STALE]" : ""
        const snippet = result.snippet && result.snippet !== result.symbolName
          ? `\n    ${String(result.snippet).split("\n").slice(0, 8).join("\n    ")}${result.stale ? "\n    [snippet read from the current file; the line numbers above are from the index]" : ""}`
          : ""
        return `${result.symbolName} [${result.symbolType}] ${result.file}:${result.line} (${result.language})${stale}${snippet}`
      })
      // The engine already computed totalMatches / truncated / staleCount, and
      // this response is a rendered STRING — so those fields were structurally
      // dropped and a truncated page read as a complete one. The footer is what
      // makes the page legible: how many matches exist, whether the page is all
      // of them, and how many rows are stale.
      const total = results.totalMatches ?? results.length
      // SRCH-002: a candidate cap means the scan stopped before the corpus was
      // exhausted, so `total` is a FLOOR. Reporting it as an exact-looking
      // `totalMatches=` was the defect: the same query moved 29,667 → 80,937 as
      // `offset` grew, because the candidate budget scales with the page. The
      // match-set line now says `totalMatchesAtLeast` instead of `totalMatches`
      // in that case, so no consumer can quote a floor as a total.
      const totalIsFloor = results.totalMatchesAtLeast === true
      const totalLabel = totalIsFloor ? "totalMatchesAtLeast" : "totalMatches"
      const footer: string[] = []
      if (total > lines.length) {
        footer.push(
          (totalIsFloor
            ? `showing ${lines.length} of at least ${total} matches`
            : `showing ${lines.length} of ${total} match${total === 1 ? "" : "es"}`) +
            (results.truncated ? ` — TRUNCATED: ${
              results.truncationReason === "page-limit"
                ? "this is a page of a larger match set — pass offset to continue"
                : "a candidate cap, the noise filter or the time budget kept matches out of this page"
            }` : ""),
        )
      }
      if ((results.staleCount ?? 0) > 0) footer.push(`${results.staleCount} of ${lines.length} results are STALE — the file changed after indexing`)
      if (results.freshnessError) footer.push("freshness could not be resolved for these results (staleCount is not a freshness claim)")
      // A BOUNDED SCAN is not the same fact as a PAGE. They shared one sentence
      // before, so "the cap fired" and "this is page 1" both read as "truncated",
      // and the noise filter was blamed for hiding matches whenever it had merely
      // held rows back from a set that was still complete.
      const scanCut = results.truncated === true && results.truncationReason !== "page-limit"
      if (scanCut && lines.length === 0) {
        // An EMPTY page is not automatically a complete answer. When the engine
        // declared it was cut short, "no results" is a statement the caller
        // cannot check — a bounded scan and a scan that genuinely found nothing
        // were byte-identical. Measured case: `(a+)+b` on this repo's own index
        // returns "no results" in 0.3s when the scan completes and in 2s when
        // the time budget kills it; the two answers must not look the same.
        footer.push(
          `scan was cut short (${results.truncationReason ?? "unknown"}) over ${results.scannedRows ?? "some"} candidate rows — this is NOT a complete answer`,
        )
      } else if (scanCut) {
        footer.push(`TRUNCATED (${results.truncationReason ?? "unknown"}) — this page is not the whole match set`)
      }
      // The MATCH-SET declaration. This mode answers as text, so the counts the
      // engine computed were structurally dropped and a short page could only be
      // read as a complete one. One trailing machine-readable line states how
      // many matched, how many were returned, whether the scan was cut, and how
      // many rows are stale — the same facts the JSON modes carry as fields.
      footer.push(
        `[match-set] searchMode=symbols ${totalLabel}=${total} returned=${lines.length} truncated=${results.truncated === true} staleCount=${results.staleCount ?? 0}` +
          (results.truncationReason ? ` truncationReason=${results.truncationReason}` : "") +
          (totalIsFloor ? " totalMatchesComplete=false" : "") +
          (results.freshnessError ? " freshnessError=true" : ""),
      )
      return {
        text: lines.length
          ? lines.join("\n") + (footer.length ? `\n${footer.join("\n")}` : "")
          : // SRCH-006: `limit:0` (and any page past the end) answered `no results
            // for "…"` while the very next line reported a non-zero match set —
            // prose that reads as absence beside a count that says otherwise. An
            // empty PAGE over a non-empty match set is now stated as such.
            (total > 0
              ? `no rows on this page for "${query}" — ${totalIsFloor ? "at least " : ""}${total} match${total === 1 ? "" : "es"} exist; pass a smaller offset or a non-zero limit to see them`
              : `no results for "${query}"${emptyIndexMissPointer(query)}`) + (footer.length ? `\n${footer.join("\n")}` : ""),
        results,
        lines,
        rows: results.map((r: any) => ({ fileId: r.fileId })),
      }
    }
    const pass1 = await runPass()
    // searchSymbols already resolved staleness internally (result.stale +
    // staleCount) — only when it found staleness do we resolve the row map
    // ourselves (no added stat cost on the fresh path) to build the repair set.
    if ((pass1.results.staleCount ?? 0) > 0) {
      const raw = await BrainDatabase.getRawInstance(projectId as any, { readonly: true })
      const detail = resolveRowsFreshnessDetailed(raw, projectId as any, pass1.rows)
      const staleFiles = collectStaleFiles(raw, pass1.rows, detail.statuses)
      if (staleFiles.length > 0) {
        const decision = await maybeAutoRefresh(projectId, projectPath, staleFiles, { perCallOptOut: args.refresh === false })
        if (decision.action === "refreshed") {
          const pass2 = await runPass()
          // pass2.text already carries the honest "no results for …" when the
          // edit removed every match — always keep it, then declare.
          return textResult(`${pass2.text}\n${autoRefreshLine(decision)}`)
        }
        if (decision.action === "declined") {
          // Honest decline appended to the stale answer — never silently stale.
          return textResult(`${pass1.text}\n${autoRefreshLine(decision)}`)
        }
      }
    }
    return textResult(pass1.text)
}
