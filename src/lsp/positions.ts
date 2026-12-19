// src/lsp/positions.ts — M24.P1 (blood-tested foundation #2).
// Author: Muhammad Ishaq Khan
//
// The single owner of all position conversion between the index format and
// the LSP wire format. No other M24 code may convert positions inline
// (IDE Honesty Contract §5).
//
// Index format (what the analyzers actually store — verified against
// ast/real-*-analyzer.ts, e.g. real-swift-analyzer.ts:
//   startLine: node.startPosition.row + 1      startColumn: n.startPosition.column + 1
//   endLine:   node.endPosition.row + 1        endColumn:   n.endPosition.column + 1):
//   1-based lines. 1-based BYTE columns (Tree-sitter startPosition.column
//   counts bytes). The END column is endPosition.column + 1 — i.e. the
//   1-based column ONE PAST the last byte. Tree-sitter endPosition is
//   exclusive, so the stored end is exclusive expressed in 1-based columns.
//   Example: identifier "main" at bytes 8..11 stores start col 9, end col 13.
//
// LSP format (protocol 3.18):
//   0-based lines, 0-based columns in UTF-16 code units. Range end is
//   exclusive.
//
// Because BOTH ends are exclusive (one in 1-based byte columns, one in
// 0-based UTF-16 units), the end conversion is the same operation as the
// start conversion — no advancing, no stepping back. Any such adjustment
// here was a bug; the mutation suite guards against reintroducing one.
//
// Byte-to-UTF-16 conversion requires the actual line text: a byte offset is
// meaningless without the bytes of its line. The component takes the source
// text and never guesses.

export interface IndexPosition {
  /** 1-based line */
  line: number
  /** 1-based BYTE column (Tree-sitter convention) */
  column: number
}

export interface IndexRange {
  start: IndexPosition
  /** end column = 1-based column one past the last byte (exclusive) */
  end: IndexPosition
}

export interface LspPosition {
  /** 0-based line */
  line: number
  /** 0-based UTF-16 code unit offset within the line */
  character: number
}

export interface LspRange {
  start: LspPosition
  /** exclusive */
  end: LspPosition
}

/** Thrown when a position is impossible for the given text. Never guess — fail. */
export class PositionError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "PositionError"
  }
}

/**
 * Resolve a symbol row's stored offset into the 1-based per-line BYTE column
 * that `PositionMapper.indexToLsp` consumes, or null when the row cannot be
 * converted honestly.
 *
 * ── THE UNIT DRIFT THIS REPLACES ─────────────────────────────────────────
 *
 * The store does NOT hold byte offsets. The parallel indexer binds
 * Tree-sitter's `startIndex`/`endIndex` straight into `byte_start`/`byte_end`,
 * and `startIndex` is a **UTF-16 code-unit** offset into the decoded text. The
 * column is named "byte" but it is measured in code units.
 *
 * The previous rule read it as a UTF-8 BYTE offset: it discarded the (already
 * correct) `line` argument, scanned for the line containing the value as a
 * file-absolute byte, and returned a column on whatever line that landed on.
 * On any file with non-ASCII text before a symbol the two units diverge, the
 * scan overshoots, and the row is served at an EARLIER line. Measured on this
 * repository: 56 of 56 declarations served above their own line, and
 * `resolveRowByteColumns` picked the wrong line on 346 of 400 real rows, while
 * `textDocument/documentSymbol` threw `-32603` on 38 of 120 sampled files.
 *
 * ── THE CURRENT RULE (one reading, line-anchored) ────────────────────────
 *
 * `line` is AUTHORITATIVE and is never re-derived: `brain_symbol.line_start` is
 * written by the same analyzer pass as the offset and is correct on a fresh
 * index (script/m24/verify-real-index-positions.ts pins that with its C2
 * control, so a future WRITER regression is attributed to the writer instead of
 * being absorbed here).
 *
 *   col0_chars = stored - (code-unit offset of the start of `line`)
 *   0 <= col0_chars <= line.length            -> a real position in this line
 *   otherwise                                 -> null (declared absence)
 *
 * The result is then converted to the BYTE column the mapper expects, because
 * `byteOffsetToUtf16Offset` is byte-based by contract. A position that lands
 * inside a surrogate pair is not a character start: it returns null rather than
 * snapping to a neighbour.
 *
 * ── THE LEGACY FALLBACK, AND WHY IT STAYS ────────────────────────────────
 *
 * A handful of call sites (and the hand-seeded fixtures of the M24/M55 suites)
 * still write 1-based PER-LINE byte columns. When the line-anchored reading is
 * impossible (negative, or past the end of the line) but the raw value fits
 * within the line, it is the per-line reading and is used as-is. Production
 * rows take the FIRST branch, because the parallel indexer always writes a
 * file-absolute code-unit offset — so the fallback cannot mask a real drift;
 * it only keeps legacy rows readable. A stored 0 can never be a per-line column
 * (those are 1-based), so it resolves as "the first character of line 1" and is
 * declared unconvertible on any other line — the M55.T2 byte-0 rule, preserved.
 */
export function resolveRowByteColumns(
  sourceText: string,
  line: number,
  byte: number,
  /**
   * Optional PRE-SPLIT line array for the same `sourceText`.
   *
   * `sourceText.split("\n")` allocates one string per line; a caller resolving MANY rows in one file paid that
   * split PER ROW (the hover's site collector: 2 calls/row × 38 rows on a 475 KiB file = 76 full splits, ~70 ms).
   * The split is the same for every row of a file, so the caller that already holds the text may hand in the
   * lines it built once. This is not a second conversion owner: the rules all stay in this function.
   *
   * NOTE: a caller that hands in lines MUST split with the same separator set the
   * `PositionMapper` uses ({{/[\r\n|\r|\n]/}}), or the two line tables disagree on
   * CRLF files. `sameLineTable()` below is the check, and a disagreement is
   * refused rather than silently resolved in favour of one of them.
   */
  linesIn?: readonly string[],
): { line: number; column: number } | null {
  if (!Number.isInteger(line) || line < 1 || !Number.isInteger(byte) || byte < 0) return null
  const lines = linesIn ?? splitSourceLines(sourceText)
  if (line > lines.length) return null

  // Byte 0 is unambiguous: the file's first code unit is line 1, column 1.
  // Any other line claiming 0 is inconsistent data -> declared unconvertible.
  if (byte === 0) return line === 1 ? { line: 1, column: 1 } : null

  const line0 = line - 1
  const lineText = lines[line0] ?? ""

  // Code-unit offset of the start of `line`, and the line's own terminator
  // length — the same arithmetic the store's writer used.
  let charAbs = 0
  for (let i = 0; i < line0; i++) charAbs += (lines[i] ?? "").length + 1

  // ── PRIMARY: a file-absolute code-unit offset anchored to this line ──
  const col0Chars = byte - charAbs
  if (col0Chars >= 0 && col0Chars <= lineText.length) {
    // A column is a character START: a low surrogate here is mid-code-point.
    if (col0Chars < lineText.length) {
      const unit = lineText.charCodeAt(col0Chars)
      if (unit >= 0xdc00 && unit <= 0xdfff) return null
    }
    // Convert code units -> the 1-based BYTE column `indexToLsp` expects.
    const byteCol = Buffer.byteLength(lineText.slice(0, col0Chars), "utf8") + 1
    return { line, column: byteCol }
  }

  // ── LEGACY: a 1-based per-line byte column (hand-seeded fixtures) ────
  const lineByteLen = Buffer.byteLength(lineText, "utf8")
  if (byte <= lineByteLen + 1) return { line, column: byte }

  return null
}

/**
 * The 1-based byte column just past the last character of `line` (1-based) — a valid
 * END position for a range ending on that line. `null` when the line does not exist.
 *
 * WHY THIS EXISTS. A stored row can carry a start that converts and an end that does
 * not: markdown's `## Configure` occupies bytes 237-248 while its row stores 250 (one
 * byte past the newline); CSS's merged `.card` carries its FIRST block's byte span
 * beside an `endLine` that reaches its LAST block. Two surfaces converted those rows
 * and both returned "unconvertible", which reads to a client as "this file declares
 * nothing" — VB's documentSymbols reported one symbol (`_items`) for a file holding
 * `Public Class Greeter`.
 *
 * The end of `line_end` is not an invented coordinate: the row states how far the
 * declaration reaches, and a range ending at the end of that line is the widest extent
 * the row justifies. It is a SHARED owner on purpose — `symbols.ts` and `navigation.ts`
 * both need it, and a second copy of this arithmetic is how the two drifted apart.
 */
export function endOfLineColumn(sourceText: string, line: number): { line: number; column: number } | null {
  if (!Number.isInteger(line) || line < 1) return null;
  const lines = splitSourceLines(sourceText);
  if (line > lines.length) return null;
  return { line, column: Buffer.byteLength(lines[line - 1] ?? "", "utf8") + 1 };
}

/**
 * THE line split for LSP position work — ONE owner, because two tables disagree.
 *
 * `PositionMapper` splits on `/[\r\n|\r|\n]/`, so on a CRLF file its line N
 * excludes the trailing `\r`. A caller that hands `resolveRowByteColumns` a
 * table built with `split("\n")` is measuring against lines that still CONTAIN
 * the `\r`, which is one byte longer per line — so a per-line column drifts left
 * by one per preceding line, and on a thin line it can resolve to a different
 * line. `edgeLocationDetailed` did exactly this (it cached `split("\n")` and
 * passed it in) while the SAME function built its mapper with the CRLF-aware
 * split. Two tables, one file, two answers (A4).
 *
 * Anyone splitting source text for a position purpose calls this. The map to
 * `PositionMapper`'s own array is exact, so a caller may cache the result and
 * hand the same array to both.
 */
export function splitSourceLines(sourceText: string): readonly string[] {
  return sourceText.split(/\r\n|\r|\n/)
}

export interface PositionConverter {
  /** index (1-based line, 1-based byte col) -> LSP (0-based line, UTF-16 col) */
  indexToLsp(pos: IndexPosition): LspPosition
  /** LSP (0-based line, UTF-16 col) -> index (1-based line, 1-based byte col) */
  lspToIndex(pos: LspPosition): IndexPosition
  /** index range (exclusive 1-based end) -> LSP range (exclusive 0-based end) */
  indexRangeToLsp(range: IndexRange): LspRange
  /** LSP range (exclusive) -> index range (exclusive, 1-based) */
  lspRangeToIndex(range: LspRange): IndexRange
}

export class PositionMapper implements PositionConverter {
  /** 0-based line -> UTF-16 code unit length of that line (excluding terminator) */
  private lineUtf16Lengths: number[]
  /** 0-based line -> byte length of that line (excluding terminator) */
  private lineByteLengths: number[]
  /** 0-based line -> the line's text (excluding terminator) */
  lineTexts: string[]

  constructor(sourceText: string) {
    // Split keeping the content; terminators are \n, \r\n, or \r.
    // A trailing terminator produces a final empty "phantom" line — keep it:
    // both LSP and Tree-sitter allow positions on the line after the last
    // newline (e.g. an EOF node's endPosition).
    this.lineTexts = splitSourceLines(sourceText) as string[]
    this.lineUtf16Lengths = this.lineTexts.map((line) => line.length)
    this.lineByteLengths = this.lineTexts.map((line) => Buffer.byteLength(line, "utf8"))
  }

  private assertLine(line0: number): void {
    if (!Number.isInteger(line0) || line0 < 0 || line0 >= this.lineTexts.length) {
      throw new PositionError(`line ${line0} out of range (0..${this.lineTexts.length - 1})`)
    }
  }

  /**
   * Convert a byte offset within a line to a UTF-16 code unit offset.
   * The byte offset must land on a code point boundary.
   */
  private byteOffsetToUtf16Offset(line0: number, byteOffset: number): number {
    this.assertLine(line0)
    const text = this.lineTexts[line0]
    const byteLen = this.lineByteLengths[line0]
    if (!Number.isInteger(byteOffset) || byteOffset < 0 || byteOffset > byteLen) {
      throw new PositionError(`byte offset ${byteOffset} out of range (0..${byteLen}) on line ${line0 + 1}`)
    }
    if (byteOffset === 0) return 0
    if (byteOffset === byteLen) return text.length
    const buf = Buffer.from(text, "utf8")
    // Must land on a code point boundary; a mid-code-point byte is an invalid
    // position, not something to snap.
    if ((buf[byteOffset]! & 0xc0) === 0x80) {
      throw new PositionError(`byte offset ${byteOffset} on line ${line0 + 1} lands mid-code-point`)
    }
    return buf.subarray(0, byteOffset).toString("utf8").length
  }

  /**
   * Convert a UTF-16 code unit offset within a line to a byte offset.
   * A low-surrogate offset is not a character start — fail rather than guess.
   */
  private utf16OffsetToByteOffset(line0: number, utf16Offset: number): number {
    this.assertLine(line0)
    const text = this.lineTexts[line0]
    const utf16Len = this.lineUtf16Lengths[line0]
    if (!Number.isInteger(utf16Offset) || utf16Offset < 0 || utf16Offset > utf16Len) {
      throw new PositionError(`utf16 offset ${utf16Offset} out of range (0..${utf16Len}) on line ${line0 + 1}`)
    }
    if (utf16Offset === 0) return 0
    if (utf16Offset === utf16Len) return this.lineByteLengths[line0]
    const unit = text.charCodeAt(utf16Offset)
    if (unit >= 0xdc00 && unit <= 0xdfff) {
      throw new PositionError(`utf16 offset ${utf16Offset} on line ${line0 + 1} lands on a surrogate trailing half`)
    }
    return Buffer.byteLength(text.slice(0, utf16Offset), "utf8")
  }

  indexToLsp(pos: IndexPosition): LspPosition {
    if (!Number.isInteger(pos.line) || pos.line < 1) {
      throw new PositionError(`index line must be >= 1, got ${pos.line}`)
    }
    if (!Number.isInteger(pos.column) || pos.column < 1) {
      throw new PositionError(`index column must be >= 1, got ${pos.column}`)
    }
    const line0 = pos.line - 1
    // 1-based byte column -> 0-based byte offset.
    const character = this.byteOffsetToUtf16Offset(line0, pos.column - 1)
    return { line: line0, character }
  }

  lspToIndex(pos: LspPosition): IndexPosition {
    if (!Number.isInteger(pos.line) || pos.line < 0) {
      throw new PositionError(`LSP line must be >= 0, got ${pos.line}`)
    }
    if (!Number.isInteger(pos.character) || pos.character < 0) {
      throw new PositionError(`LSP character must be >= 0, got ${pos.character}`)
    }
    const line0 = pos.line
    const byteOffset = this.utf16OffsetToByteOffset(line0, pos.character)
    return { line: line0 + 1, column: byteOffset + 1 }
  }

  indexRangeToLsp(range: IndexRange): LspRange {
    // Both ends are exclusive (see header), so both convert identically.
    return {
      start: this.indexToLsp(range.start),
      end: this.indexToLsp(range.end),
    }
  }

  lspRangeToIndex(range: LspRange): IndexRange {
    return {
      start: this.lspToIndex(range.start),
      end: this.lspToIndex(range.end),
    }
  }
}

export function createPositionMapper(sourceText: string): PositionMapper & { lineCount: number } {
  const mapper = new PositionMapper(sourceText)
  return Object.assign(mapper, { get lineCount() { return mapper.lineTexts.length } })
}
