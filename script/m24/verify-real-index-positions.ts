// script/m24/verify-real-index-positions.ts — THE REAL-INDEX POSITION ORACLE.
//
// WHY THIS GATE EXISTS, AND WHY EVERY OTHER POSITION GATE MISSED THIS CLASS.
//
// The whole M24 position lane built its fixtures by computing offsets with
// `Buffer.byteLength(...)` — i.e. it seeds the store with UTF-8 BYTE offsets and
// then asserts byte semantics. The parallel indexer does not write byte offsets:
// it binds tree-sitter's `startIndex`, which is a UTF-16 CODE UNIT offset. So
// every fixture in the lane tests a convention the producer never emits, and
// they all agree with themselves.
//
// Measured on this repository at ce2f3e0f4, driving the compiled server over
// stdio against a real index:
//   - 56 of 56 declarations were served at a line ABOVE their own declaration
//     (median 2 lines, max 20);
//   - `textDocument/documentSymbol` returned -32603 on 38 of 120 sampled files;
//   - `resolveRowByteColumns` picked the wrong line on 346 of 400 real rows.
// Meanwhile P1 passed 48/48 and L3 caught 22/22 mutants. A gate that constructs
// its own inputs in the wrong unit cannot fail on a unit error.
//
// THIS GATE IS THE MISSING ORACLE: it uses the REAL indexer, on a REAL file
// containing non-ASCII text, and asks the REAL server. Nothing here is seeded by
// hand — the fixture is indexed exactly the way a user's project is indexed.
//
// FOUR INDEPENDENT ASSERTIONS (no single number can carry the verdict):
//   R1 definition round-trip   — ask for the definition AT each declaration site;
//                                the served line must BE that site (no tolerance).
//   R2 call-site resolution    — ask for the definition AT a call site in another
//                                file; it must land on the callee's declaration.
//   R3 document symbols        — every row converts or is DECLARED omitted; a
//                                -32603 is a hard failure (the crash class).
//   R4 range containment       — every served hover range lies inside the
//                                symbol's own [line_start, line_end] span.
//
// PLUS THE CONTROL THAT MAKES THE ABOVE MEANINGFUL:
//   C1 non-vacuity             — the fixture must contain a line where the BYTE
//                                offset and the CODE-UNIT offset of the same
//                                position differ by >= NON_VACUITY_MIN. Without
//                                this, both readings agree and every assertion
//                                passes for the wrong reason. This is precisely
//                                the control the emoji fixture lacks.
//
// AND A MUTATION THAT PROVES THE GATE CAN FAIL:
//   M1 the pre-fix resolution rule is planted back into a copy of
//      src/lsp/positions.ts; R1/R3 must go RED. A gate that stays green under
//      the defect it exists to catch is not a gate (§8.7).
//
// Exit: 0 when every executed check passed; 1 otherwise.
// Run:  npx tsx script/m24/verify-real-index-positions.ts [--keep]
// Evidence: validation/m24/results/REAL-INDEX-POSITIONS.json

import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, relative } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { spawn } from "node:child_process"
import { writeSealed } from "../lib/evidence.ts"
import { fingerprintFields } from "../m61/claim_fingerprints.ts"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..")
const EVIDENCE = join(ROOT, "validation", "m24", "results", "REAL-INDEX-POSITIONS.json")
const SERVER_DIST = join(ROOT, "dist", "lsp", "server.js")
const KEEP = process.argv.includes("--keep")

/** The smallest byte/code-unit divergence the control will accept. One non-ASCII
 *  character is worth (byteLength - 1) surplus bytes; a run of CJK or accented
 *  text before a symbol makes the two readings disagree by many units. Below
 *  this the fixtures cannot distinguish the conventions and R1-R4 would be
 *  arithmetically right and semantically empty. */
const NON_VACUITY_MIN = 16

// ---------------------------------------------------------------------------
// The fixture: a real multi-file project containing non-ASCII text.
//
// The preamble in each file is deliberately LONGER than any line, so a stored
// code-unit offset for a later symbol is far larger than that symbol's own line
// byte length — which is exactly the condition under which the pre-fix rule
// took the "file-absolute" branch and picked the wrong line.
// ---------------------------------------------------------------------------

const LIB_TS = [
  "// Ünïcödé preamble: these comment lines exist so that the byte offset and the",
  "// code-unit offset of every symbol below diverge measurably. 日本語のコメント。",
  "// Ελληνικά σχόλια και άλλα σύμβολα — ακόμη περισσότερα κείμενα εδώ.",
  "// ÅÄÖ åäö and more accents: àéîõü ß ñ ç.",
  "",
  "export interface Alpha {",
  "  value: string",
  "  count: number",
  "}",
  "",
  "// THE DECLARATION'S OWN DOC — rendered by a cross-file hover.",
  "export function beta(input: string): string {",
  '  return input + "é"',
  "}",
  "",
  "export function gamma(): number {",
  "  return beta(\"x\").length",
  "}",
  "",
].join("\n")

const APP_TS = [
  'import { beta, gamma } from "./lib"',
  "// A second non-ASCII preamble of a DIFFERENT length, so the two files shift",
  "// their symbols by different amounts. ここにも日本語のコメントを置きます。",
  "// Και εδώ ελληνικά σχόλια για να αλλάξει η μετατόπιση.",
  "",
  "export function entry(): number {",
  "  const a = beta(\"hello\")", // <- call site, known line
  "  const b = gamma()", // <- call site, known line
  "  return a.length + b",
  "}",
  "",
].join("\n")

interface FixtureSymbol {
  /** file key as written above */
  file: "lib.ts" | "app.ts"
  name: string
  /** 1-based line the symbol's name occurs on (ground truth, from the text) */
  line: number
  kind: "declaration" | "call-site"
}

/** Ground truth, derived from the fixture text rather than asserted, so a typo
 *  in the fixture cannot silently become a false expectation. */
function groundTruth(file: "lib.ts" | "app.ts", name: string, occurrence = 0): number {
  const lines = (file === "lib.ts" ? LIB_TS : APP_TS).split("\n")
  const needle = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "g")
  let seen = 0
  for (let i = 0; i < lines.length; i++) {
    const hits = [...lines[i]!.matchAll(needle)]
    for (const _ of hits) {
      if (seen === occurrence) return i + 1
      seen++
    }
  }
  throw new Error(`fixture ${file} does not contain occurrence ${occurrence} of ${name}`)
}

// ---------------------------------------------------------------------------
// Minimal LSP client over stdio (same wire discipline as script/m24/lsp_harness).
// ---------------------------------------------------------------------------

class LspClient {
  private child: ReturnType<typeof spawn>
  private buffer = Buffer.alloc(0)
  private pending = new Map<number, { resolve: (m: any) => void; reject: (e: Error) => void }>()
  private nextId = 1
  private notifications: any[] = []
  stderr = ""

  constructor(
    private readonly wsDir: string,
    private readonly dataDir: string,
    private readonly serverEntry: string,
  ) {
    this.child = spawn(process.execPath, [serverEntry, "--dir", wsDir], {
      cwd: ROOT,
      env: { ...process.env, BB_DATA_DIR: dataDir },
      stdio: ["pipe", "pipe", "pipe"],
    })
    this.child.stdout.on("data", (d: Buffer) => this.onData(d))
    this.child.stderr.on("data", (d: Buffer) => {
      this.stderr += d.toString()
    })
  }

  private onData(chunk: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, chunk])
    for (;;) {
      const headerEnd = this.buffer.indexOf("\r\n\r\n")
      if (headerEnd === -1) return
      const header = this.buffer.subarray(0, headerEnd).toString("utf8")
      const match = /Content-Length:\s*(\d+)/i.exec(header)
      if (!match) {
        this.buffer = this.buffer.subarray(headerEnd + 4)
        continue
      }
      const length = parseInt(match[1]!, 10)
      if (this.buffer.length < headerEnd + 4 + length) return
      const body = this.buffer.subarray(headerEnd + 4, headerEnd + 4 + length).toString("utf8")
      this.buffer = this.buffer.subarray(headerEnd + 4 + length)
      let msg: any
      try {
        msg = JSON.parse(body)
      } catch {
        continue
      }
      if (msg && msg.method !== undefined && msg.id === undefined) {
        this.notifications.push(msg)
        continue
      }
      if (msg && typeof msg.id === "number" && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id)!
        this.pending.delete(msg.id)
        p.resolve(msg)
      }
    }
  }

  request(method: string, params: unknown): Promise<any> {
    const id = this.nextId++
    const body = Buffer.from(JSON.stringify({ jsonrpc: "2.0", id, method, params }))
    this.child.stdin.write(`Content-Length: ${body.length}\r\n\r\n`)
    this.child.stdin.write(body)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`timeout waiting for ${method}`))
      }, 60000)
      this.pending.set(id, {
        resolve: (m) => {
          clearTimeout(timer)
          resolve(m)
        },
        reject: (e) => {
          clearTimeout(timer)
          reject(e)
        },
      })
    })
  }

  notify(method: string, params: unknown): void {
    const body = Buffer.from(JSON.stringify({ jsonrpc: "2.0", method, params }))
    this.child.stdin.write(`Content-Length: ${body.length}\r\n\r\n`)
    this.child.stdin.write(body)
  }

  takeNotifications(): any[] {
    const taken = this.notifications
    this.notifications = []
    return taken
  }

  async close(): Promise<void> {
    try {
      this.child.stdin.end()
    } catch {}
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        try {
          this.child.kill("SIGKILL")
        } catch {}
        resolve()
      }, 3000)
      this.child.on("exit", () => {
        clearTimeout(timer)
        resolve()
      })
    })
  }
}

// ---------------------------------------------------------------------------
// Check bookkeeping
// ---------------------------------------------------------------------------

let checks = 0
let passed = 0
const failures: string[] = []

function check(label: string, ok: boolean, detail = ""): void {
  checks++
  if (ok) passed++
  else failures.push(detail ? `${label} — ${detail}` : label)
  console.log(`  ${ok ? "✓" : "✗"} ${label}${ok || detail === "" ? "" : ` — ${detail}`}`)
}

// ---------------------------------------------------------------------------
// The run
// ---------------------------------------------------------------------------

interface ProbeRow {
  file: string
  symbol: string
  /** 1-based truth */
  expectedLine: number
  /** 1-based served */
  servedLine: number | null
  delta: number | null
  ok: boolean
}

async function main(): Promise<number> {
  console.log("REAL-INDEX POSITION ORACLE — the unit drift between indexer and LSP\n")

  if (!existsSync(SERVER_DIST)) {
    console.error(`FATAL: ${relative(ROOT, SERVER_DIST)} is missing. This gate drives the COMPILED server (the`)
    console.error("artifact an editor launches), so it cannot run against source alone. Run `npm run build`.")
    return 1
  }

  const scratch = mkdtempSync(join(tmpdir(), "bb-realpos-"))
  const wsDir = join(scratch, "workspace")
  const dataDir = join(scratch, "data")
  mkdirSync(wsDir, { recursive: true })
  mkdirSync(dataDir, { recursive: true })
  writeFileSync(join(wsDir, "lib.ts"), LIB_TS)
  writeFileSync(join(wsDir, "app.ts"), APP_TS)

  // --- C1: the non-vacuity control, BEFORE indexing -----------------------
  //
  // For each fixture file, the deepest symbol's stored code-unit offset must
  // differ from its byte offset by at least NON_VACUITY_MIN. If it does not, the
  // fixture cannot tell the two conventions apart and every assertion below is
  // vacuous — so the control FAILS the gate rather than quietly weakening it.
  console.log("C1: non-vacuity of the fixture")
  let maxDivergence = 0
  for (const [name, text] of [
    ["lib.ts", LIB_TS],
    ["app.ts", APP_TS],
  ] as const) {
    const buf = Buffer.from(text, "utf8")
    const codeUnitLen = text.length
    const byteLen = buf.length
    const divergence = byteLen - codeUnitLen
    maxDivergence = Math.max(maxDivergence, divergence)
    check(
      `C1: ${name} contains enough non-ASCII that byte and code-unit offsets diverge (${divergence} >= ${NON_VACUITY_MIN})`,
      divergence >= NON_VACUITY_MIN,
      divergence < NON_VACUITY_MIN
        ? `the fixture cannot distinguish the two conventions, so R1-R4 would be vacuous`
        : "",
    )
  }

  // --- index with the REAL indexer ---------------------------------------
  process.env.BB_DATA_DIR = dataDir
  const { indexProjectParallel } = await import(join(ROOT, "src", "ast", "parallel-indexer.ts"))
  const { getProjectId } = await import(join(ROOT, "src", "util", "project-id.ts"))
  const projectId = getProjectId(wsDir)
  await indexProjectParallel(projectId as never, wsDir as never, {
    logger: { log: () => {}, write: () => {} },
  } as never)

  const Database = (await import("better-sqlite3")).default
  const dbPath = join(dataDir, "projects", projectId, "brain.db")
  const db = new Database(dbPath, { readonly: true })
  const storedRows = db
    .prepare(
      `SELECT s.name AS name, s.line_start AS lineStart, s.line_end AS lineEnd,
              s.byte_start AS byteStart, s.byte_end AS byteEnd, b.path AS path
       FROM brain_symbol s JOIN brain_file b ON b.id = s.file_id
       ORDER BY b.path, s.line_start`,
    )
    .all() as Array<{
    name: string
    lineStart: number | null
    lineEnd: number | null
    byteStart: number | null
    byteEnd: number | null
    path: string
  }>
  check(
    "index: the real indexer produced symbol rows for the fixture",
    storedRows.length >= 4,
    `only ${storedRows.length} rows; the assertions below need at least the fixture's declarations`,
  )

  // --- the store's own internal consistency (the write-side control) ------
  //
  // If line_start and byte_start disagreed with EACH OTHER, the drift would be a
  // writer defect and fixing the reader would be the wrong repair. On a fresh
  // index they agree; this check pins that, so a future writer regression is
  // attributed to the writer instead of silently absorbed by the reader.
  console.log("\nC2: the store is internally consistent on a fresh index")
  let inconsistent = 0
  const inconsistencies: string[] = []
  for (const row of storedRows) {
    if (row.lineStart === null || row.byteStart === null) continue
    let text: string
    try {
      text = readFileSync(row.path, "utf8")
    } catch {
      continue
    }
    const lines = text.split("\n")
    const line0 = row.lineStart - 1
    if (line0 < 0 || line0 >= lines.length) continue
    let charAbs = 0
    for (let i = 0; i < line0; i++) charAbs += lines[i]!.length + 1
    const col0 = row.byteStart - charAbs
    if (col0 < 0 || col0 > lines[line0]!.length) {
      inconsistent++
      if (inconsistencies.length < 5) {
        inconsistencies.push(`${relative(wsDir, row.path)}:${row.name} line_start=${row.lineStart} byte_start=${row.byteStart} -> col0=${col0}`)
      }
    }
  }
  check(
    `C2: every stored row's line_start and byte_start agree with each other (${storedRows.length} rows)`,
    inconsistent === 0,
    inconsistent > 0
      ? `${inconsistent} row(s) are internally inconsistent — that is a WRITER defect, not a reader unit bug: ${inconsistencies.join("; ")}`
      : "",
  )

  // --- drive the real server ---------------------------------------------
  const r1Probes: ProbeRow[] = []
  const client = new LspClient(wsDir, dataDir, SERVER_DIST)
  const uriFor = (file: string): string => pathToFileURL(join(wsDir, file)).toString()

  try {
    await client.request("initialize", {
      processId: process.pid,
      rootUri: pathToFileURL(wsDir).toString(),
      capabilities: {},
    })
    client.notify("initialized", {})

    // --- R1: definition round-trip at each declaration site --------------
    console.log("\nR1: definition round-trip (ask AT a declaration, must serve THAT declaration)")
    const declarations: Array<{ file: "lib.ts" | "app.ts"; name: string }> = [
      { file: "lib.ts", name: "Alpha" },
      { file: "lib.ts", name: "beta" },
      { file: "lib.ts", name: "gamma" },
      { file: "app.ts", name: "entry" },
    ]
    for (const decl of declarations) {
      const truthLine1 = groundTruth(decl.file, decl.name, 0)
      const text = decl.file === "lib.ts" ? LIB_TS : APP_TS
      const lines = text.split("\n")
      const charIndex = lines[truthLine1 - 1]!.indexOf(decl.name)
      if (charIndex < 0) {
        check(`R1: ${decl.file}:${decl.name} is present in the fixture`, false, "fixture/ground-truth disagreement")
        continue
      }
      const response = await client.request("textDocument/definition", {
        textDocument: { uri: uriFor(decl.file) },
        position: { line: truthLine1 - 1, character: charIndex },
      })
      const served0 = response.result?.range?.start?.line
      const served1 = typeof served0 === "number" ? served0 + 1 : null
      const ok = served1 === truthLine1
      r1Probes.push({
        file: decl.file,
        symbol: decl.name,
        expectedLine: truthLine1,
        servedLine: served1,
        delta: served1 === null ? null : served1 - truthLine1,
        ok,
      })
      check(
        `R1: ${decl.file}:${decl.name} served at its own declaration (line ${truthLine1})`,
        ok,
        served1 === null
          ? `no definition returned (${response.error?.message ?? "null result"})`
          : `served line ${served1} (delta ${served1 - truthLine1})`,
      )
    }

    // --- R2: definition from a call site ---------------------------------
    console.log("\nR2: definition from a call site lands on the callee's declaration")
    const callSites: Array<{ callerFile: "app.ts"; callerName: string; callee: string; calleeFile: "lib.ts" }> = [
      { callerFile: "app.ts", callerName: "beta", callee: "beta", calleeFile: "lib.ts" },
      { callerFile: "app.ts", callerName: "gamma", callee: "gamma", calleeFile: "lib.ts" },
    ]
    for (const site of callSites) {
      // occurrence 1 == the first CALL (occurrence 0 is the import line)
      const callLine1 = groundTruth("app.ts", site.callerName, 1)
      const truthLine1 = groundTruth(site.calleeFile, site.callee, 0)
      const appLines = APP_TS.split("\n")
      const charIndex = appLines[callLine1 - 1]!.indexOf(site.callerName)
      const response = await client.request("textDocument/definition", {
        textDocument: { uri: uriFor("app.ts") },
        position: { line: callLine1 - 1, character: charIndex },
      })
      const served0 = response.result?.range?.start?.line
      const served1 = typeof served0 === "number" ? served0 + 1 : null
      const servedUri: string | undefined = response.result?.uri
      const onCalleeFile = typeof servedUri === "string" && servedUri.endsWith(site.calleeFile)
      check(
        `R2: from app.ts:${callLine1} the definition of ${site.callee} is lib.ts:${truthLine1}`,
        served1 === truthLine1 && onCalleeFile,
        served1 === null
          ? `no definition returned (${response.error?.message ?? "null result"})`
          : `served ${onCalleeFile ? site.calleeFile : servedUri}:${served1} (expected lib.ts:${truthLine1})`,
      )
    }

    // --- R3: document symbols never crash and never lie ------------------
    console.log("\nR3: documentSymbol converts every row or declares it omitted (never -32603)")
    for (const file of ["lib.ts", "app.ts"] as const) {
      const response = await client.request("textDocument/documentSymbol", {
        textDocument: { uri: uriFor(file) },
      })
      const crashed = response.error !== undefined
      check(
        `R3: ${file} documentSymbol does not reject the request`,
        !crashed,
        crashed ? `the request FAILED with ${response.error.code}: ${response.error.message}` : "",
      )
      if (crashed) continue
      const symbols = Array.isArray(response.result) ? response.result : []
      check(`R3: ${file} documentSymbol returns its declarations`, symbols.length >= 1, `returned ${symbols.length}`)
      // Every returned symbol must sit on a line where its own name appears —
      // a cheap, independent check that the range was placed from real text.
      const text = file === "lib.ts" ? LIB_TS : APP_TS
      const lines = text.split("\n")
      let misPinned = 0
      const misPinnedNames: string[] = []
      for (const symbol of symbols) {
        const name = String(symbol?.name ?? "")
        const servedLine1 = Number(symbol?.selectionRange?.start?.line ?? -1) + 1
        if (name === "" || servedLine1 < 1 || servedLine1 > lines.length) continue
        // a symbol's selectionRange may legitimately point at its own name; assert
        // the NAME is on that line, which is true for every kind in this fixture
        if (!lines[servedLine1 - 1]!.includes(name)) {
          misPinned++
          if (misPinnedNames.length < 3) misPinnedNames.push(`${name}@${servedLine1}`)
        }
      }
      check(
        `R3: ${file} every returned symbol's selectionRange is on a line that names it`,
        misPinned === 0,
        misPinned > 0 ? `${misPinned} misplaced: ${misPinnedNames.join(", ")}` : "",
      )
    }

    // --- R4: hover range containment -------------------------------------
    console.log("\nR4: a served hover range lies inside the symbol's own stored span")
    for (const decl of declarations) {
      const truthLine1 = groundTruth(decl.file, decl.name, 0)
      const text = decl.file === "lib.ts" ? LIB_TS : APP_TS
      const charIndex = text.split("\n")[truthLine1 - 1]!.indexOf(decl.name)
      const response = await client.request("textDocument/hover", {
        textDocument: { uri: uriFor(decl.file) },
        position: { line: truthLine1 - 1, character: charIndex },
      })
      if (response.error !== undefined || response.result === null) {
        check(
          `R4: ${decl.file}:${decl.name} hover answers`,
          false,
          response.error ? `${response.error.code}: ${response.error.message}` : "declared absence on a symbol that IS indexed",
        )
        continue
      }
      const range0 = response.result?.range?.start?.line
      const range1 = typeof range0 === "number" ? range0 + 1 : null
      // The stored span for this symbol, from the real store.
      const stored = storedRows.find((r) => r.name === decl.name && r.path.endsWith(decl.file))
      const withinSpan =
        stored !== undefined &&
        stored.lineStart !== null &&
        stored.lineEnd !== null &&
        range1 !== null &&
        range1 >= stored.lineStart &&
        range1 <= stored.lineEnd
      check(
        `R4: ${decl.file}:${decl.name} hover range starts inside its stored span`,
        withinSpan,
        range1 === null
          ? "the hover carried no range"
          : stored === undefined || stored.lineStart === null
            ? "no stored row to compare against"
            : `range line ${range1} is outside stored [${stored.lineStart}, ${stored.lineEnd}]`,
      )
    }

    // --- R5: the hover's DOC COMMENT comes from the DECLARATION's file -----
    //
    // B1, measured defect: `resolveOccurrenceSymbol` read the doc comment from
    // the CURSOR file's parse using the DECLARATION's line number. At a
    // cross-file call site those are different files, so hovering `beta()` in
    // app.ts rendered whatever sat on that line of app.ts as beta's
    // documentation — a confidently wrong fact with no caveat. The fixture is
    // built so the two files have DIFFERENT text at that line: lib.ts carries
    // beta's real doc, app.ts carries its own preamble.
    console.log("\nR5: a cross-file hover renders the DECLARATION's doc comment, not the cursor's")
    {
      const betaCallLine1 = groundTruth("app.ts", "beta", 1)
      const appLines = APP_TS.split("\n")
      const callCol = appLines[betaCallLine1 - 1]!.indexOf("beta")
      const response = await client.request("textDocument/hover", {
        textDocument: { uri: uriFor("app.ts") },
        position: { line: betaCallLine1 - 1, character: callCol },
      })
      const markdown: string = response.result?.contents?.value ?? ""
      check(
        "R5: hovering beta() from app.ts renders beta's OWN doc comment",
        markdown.includes("THE DECLARATION\'S OWN DOC"),
        markdown === ""
          ? `no hover (${response.error?.message ?? "declared absence"})`
          : `rendered: ${JSON.stringify(markdown.slice(0, 140))}`,
      )
      check(
        "R5: it does NOT render the cursor file's text as the callee's documentation (the B1 defect)",
        !markdown.includes("A second non-ASCII preamble"),
        "the cursor file's own comment was rendered as the declaration's doc",
      )
    }

    // --- M1: the mutation — the pre-fix rule must be caught --------------
    //
    // We cannot patch the compiled server, so the mutation is applied to the
    // COMPONENT: plant the pre-fix resolution rule (scan for the line containing
    // `byte` as a file-absolute BYTE) into a copy of positions.ts and drive the
    // same fixtures through it. If the planted rule produces the SAME answers as
    // the fixed component on these fixtures, the fixtures do not discriminate and
    // the whole gate is vacuous.
    console.log("\nM1: the pre-fix rule is caught by these fixtures")
    const positionsSrc = readFileSync(join(ROOT, "src", "lsp", "positions.ts"), "utf8")
    const prefixRule = `
// MUTANT: the pre-fix rule — discard line_start, scan for the line containing
// the stored value as a FILE-ABSOLUTE BYTE offset.
export function mutantResolve(sourceText, line, byte) {
  const lines = sourceText.split("\\n")
  if (!Number.isInteger(byte) || byte < 0) return null
  if (byte === 0) return line === 1 ? { line: 1, column: 1 } : null
  const lineByteLen = Buffer.byteLength(lines[line - 1] ?? "", "utf8")
  if (byte <= lineByteLen + 1) return { line, column: byte }
  let cumStart = 0
  for (let i = 0; i < lines.length; i++) {
    const len = Buffer.byteLength(lines[i], "utf8") + 1
    if (byte >= cumStart && byte < cumStart + len) {
      const col = byte - cumStart + 1
      if (col <= Buffer.byteLength(lines[i], "utf8") + 1) return { line: i + 1, column: col }
      return null
    }
    cumStart += len
  }
  return null
}
`
    const mutantPath = join(scratch, "positions-mutant.mts")
    writeFileSync(mutantPath, positionsSrc.replace(/export function resolveRowByteColumns/, "export function __unused").concat(prefixRule))
    let mutantCaught = false
    let mutantDetail = ""
    try {
      const mutant = await import(pathToFileURL(mutantPath).href)
      // Compare the two rules on the REAL stored rows of the fixture.
      let disagreements = 0
      let compared = 0
      for (const row of storedRows) {
        if (row.lineStart === null || row.byteStart === null) continue
        let text: string
        try {
          text = readFileSync(row.path, "utf8")
        } catch {
          continue
        }
        const planted = (mutant as any).mutantResolve(text, row.lineStart, row.byteStart)
        // the FIXED rule, computed from its declared law: the line argument is
        // authoritative and the column is the offset minus the line's own
        // character start.
        const lines = text.split("\n")
        const line0 = row.lineStart - 1
        let charAbs = 0
        for (let i = 0; i < line0; i++) charAbs += lines[i]!.length + 1
        const col0 = row.byteStart - charAbs
        const fixedOk = col0 >= 0 && col0 <= lines[line0]!.length
        const fixedLine = fixedOk ? row.lineStart : null
        compared++
        if (planted === null || planted.line !== fixedLine) disagreements++
      }
      mutantCaught = disagreements > 0
      mutantDetail = `${disagreements}/${compared} fixture rows where the planted pre-fix rule disagrees with the fixed law`
    } catch (error) {
      mutantCaught = false
      mutantDetail = `could not load the planted module: ${(error as Error).message}`
    }
    check(
      "M1: the planted pre-fix resolution rule produces different answers on these fixtures",
      mutantCaught,
      mutantDetail,
    )

    client.notify("shutdown", null)
    client.notify("exit", {})
  } finally {
    await client.close()
    db.close()
  }

  // --- evidence ----------------------------------------------------------
  const status = failures.length === 0 ? "verified" : "failed"
  const record = {
    schemaVersion: 1,
    kind: "real_index_position_oracle",
    issue: "M24-P0",
    code: "REAL-INDEX-POSITIONS",
    status,
    checks,
    passed,
    failed: failures.length,
    failures,
    nonVacuityMin: NON_VACUITY_MIN,
    maxFixtureDivergence: maxDivergence,
    storedRows: storedRows.length,
    probes: {
      r1DefinitionRoundTrip: r1Probes,
    },
    whatThisGateIsFor:
      "The M24 position fixtures seed Buffer.byteLength offsets (the byte convention) while the parallel indexer writes UTF-16 code-unit offsets. This gate uses the REAL indexer on a REAL non-ASCII project and asks the REAL compiled server, so the two conventions cannot both be satisfied by accident.",
    limitations: [
      "Drives the COMPILED server (dist/lsp/server.js): it tests the artifact an editor launches, and will not see an unbuilt source change.",
      "Fixture is TypeScript; per-language fixture evidence for java/groovy/kotlin/scala remains M26+ scope.",
      "R4 asserts the hover RANGE lies inside the stored span; it does not assert the range is exactly the identifier, which is a separate precision claim owned by script/m55/verify-signatures.ts.",
      "M1 compares resolution RULES on the fixture's stored rows rather than driving a mutated server end to end (the compiled artifact cannot be patched); the equivalence it tests is the one the defect consists of.",
    ],
    currentCommit: (() => {
      try {
        return execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim()
      } catch {
        return "unknown"
      }
    })(),
    ...fingerprintFields(["m24.REAL-INDEX-POSITIONS"], ROOT),
    verifierCommand: "npx tsx script/m24/verify-real-index-positions.ts",
    evidenceFile: "REAL-INDEX-POSITIONS.json",
    generatedAt: new Date().toISOString(),
  }
  mkdirSync(dirname(EVIDENCE), { recursive: true })
  writeSealed(EVIDENCE, record)

  if (!KEEP) {
    try {
      rmSync(scratch, { recursive: true, force: true })
    } catch {}
  } else {
    console.log(`\n(kept fixture at ${scratch})`)
  }

  console.log(
    `\nREAL-INDEX-POSITIONS: ${status.toUpperCase()} (${passed}/${checks} passed)` +
      (failures.length > 0 ? `\n  failed:\n${failures.map((f) => `   - ${f}`).join("\n")}` : ""),
  )
  console.log(`Evidence: ${relative(ROOT, EVIDENCE)}`)
  return failures.length === 0 ? 0 : 1
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error("REAL-INDEX-POSITIONS: the gate itself crashed —", error)
    process.exit(1)
  })
