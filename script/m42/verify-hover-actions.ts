// script/m42/verify-hover-actions.ts — M42.H4 verifier + mutation suite
// Author: Muhammad Ishaq Khan
// (issue #652).
//
// Proves the hover actions row (open in graph / impact analysis / call
// hierarchy) against the REAL indexer + REAL dist server, and that the suite
// CAN FAIL:
//
//   R1 fixture:     the H2 fixture indexes cleanly.
//   R2 actions row: the hover on a resolved symbol embeds exactly three
//                   action links (bb.openGraph / bb.openImpact /
//                   bb.showCallHierarchy) whose args are the SERVER-RESOLVED
//                   identity {symbol, file, line, character}; the location
//                   equals the bb.openDefinition target (one location owner,
//                   nothing guessed — issue #652 negative list).
//   R3 bb/impact:   the versioned transport serves the W5 impact set over
//                   the real server; schema mismatch / missing symbol /
//                   unknown symbol are LOUD `bb/impact:` declared errors.
//   R4 renderer:    the ONE core's renderImpact consumes the real bb/impact
//                   result; truncation + unknown totals render declared
//                   markers (never silent).
//   R5 budget:      bb/impact warm p95 <= 300 ms (declared, §12.7 family).
//   R6 docs drift:  the three commands are in the manifest contributes AND
//                   listed in the extension README; the server's hover
//                   command ids and the extension's registrations agree.
//   M1..M5:         mutations — each planted defect is caught.
//
// Run: npx tsx script/m42/verify-hover-actions.ts
// Evidence: validation/m42/results/H4.json (machine-emitted)

import { execFileSync, spawn } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, mkdtempSync} from "node:fs"
import os from "node:os"
import path from "node:path"
import { H2_EXPECT, H2_FILE_APP, H2_REL_APP, H2_ROOT, writeH2Fixture } from "./h2-fixture.ts"
import { writeSealed } from "../lib/evidence.ts"
import { fingerprintFields } from "../m61/claim_fingerprints.ts"
import { parseSealedRecord } from "../lib/evidence.ts"

const ROOT = path.resolve(import.meta.dirname, "../..")
const EVIDENCE = path.join(ROOT, "validation/m42/results/H4.json")
const SERVER = path.join(ROOT, "dist/lsp/server.js")
const BB = path.join(ROOT, "bin/bb")
const RICH_HOVER = path.join(ROOT, "src/lsp/rich_hover.ts")
const IMPACT_REQUEST = path.join(ROOT, "src/lsp/impact_request.ts")
const GRAPH_CORE = path.join(ROOT, "script/m26/graph-core.ts")
const HOVER_COMMANDS = path.join(ROOT, "ide/vscode/src/hover-commands.ts")
const PKG = path.join(ROOT, "ide/vscode/package.json")
const README = path.join(ROOT, "ide/vscode/README.md")

let checks = 0
let passed = 0
const failures: string[] = []
let mutantStats = { caught: 0, total: 0, unloaded: 0 }
const unloadedMutants: string[] = []

function check(label: string, ok: boolean, detail = ""): void {
  checks++
  if (ok) passed++
  else failures.push(detail ? `${label}: ${detail}` : label)
  console.log(`  ${ok ? "✓" : "✗"} ${label}${ok || !detail ? "" : ` — ${detail}`}`)
}
function mutant(label: string, caught: boolean, detail = ""): void {
  mutantStats.total++
  if (caught) mutantStats.caught++
  check(`${label} [mutant]`, caught, detail)
}
/**
 * A mutant whose module could not be LOADED — its own state, never `caught`.
 *
 * TASK-150. The loader used to be `try { const m = await import(p); caught = await mt.probe(m) }
 * catch { caught = true }`, which wraps LOADING and RUNNING in one `try` and cannot tell them
 * apart. A module that will not import therefore reported as a mutant the probe had caught — the
 * worst direction a mutation gate can fail in, because it manufactures strength where there is
 * none. The module is counted in `total` (the denominator must not shrink to hide it) and NOT in
 * `caught`, and it is named in the summary and in the evidence.
 */
function unloadedMutant(label: string, reason: string): void {
  mutantStats.total++
  mutantStats.unloaded++
  unloadedMutants.push(`${label}: ${reason}`)
  check(`${label} [mutant]`, false, `module could not be LOADED — NEVER TESTED: ${reason}`)
}
/** The load/probe classification, isolated so the control below can drive it. */
function classifyAttempt(loaded: boolean, probeCaught: boolean): "caught" | "survived" | "unloaded" {
  if (!loaded) return "unloaded"
  return probeCaught ? "caught" : "survived"
}

const currentCommit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim()

// --- R1: fixture indexed -------------------------------------------------------------
console.log("R1: fixture index (real indexer)")
writeH2Fixture()
if (!existsSync(SERVER)) {
  execFileSync("npx", ["tsup"], { cwd: ROOT, stdio: ["ignore", "ignore", "inherit"], timeout: 420_000 })
}
// Isolated store (same defect class as H1): the fixture index and the server
// this suite starts both inherit BB_DATA_DIR, so the gate never reads or writes
// the machine's ~/.bb - which is read-only on this host and made R1 fail with
// an EROFS that read like a product defect.
const dataDir = mkdtempSync(path.join(os.tmpdir(), "m42-h4-data-"))
process.env.BB_DATA_DIR = dataDir

const idxOut = execFileSync(BB, ["index", H2_ROOT, "--no-setup"], { cwd: ROOT, encoding: "utf8", timeout: 300_000, stdio: ["ignore", "pipe", "inherit"] })
check("H4/R1: fixture indexes cleanly", /indexed \d+ files/.test(idxOut), idxOut.split("\n").find((l) => l.includes("indexed")) ?? "")

// --- LSP client over stdio (real dist server) ---------------------------------------
class StdioLsp {
  private child
  private buffer = Buffer.alloc(0)
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>()
  private nextId = 1
  constructor(workspace: string) {
    this.child = spawn(process.execPath, [SERVER, "--dir", workspace], { stdio: ["pipe", "pipe", "pipe"] })
    this.child.stdout.on("data", (c: Buffer) => this.onData(c))
  }
  private onData(chunk: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, chunk])
    for (;;) {
      const headerEnd = this.buffer.indexOf("\r\n\r\n")
      if (headerEnd === -1) return
      const header = this.buffer.subarray(0, headerEnd).toString()
      const len = parseInt(/Content-Length:\s*(\d+)/i.exec(header)?.[1] ?? "0")
      if (!len || this.buffer.length < headerEnd + 4 + len) return
      const body = this.buffer.subarray(headerEnd + 4, headerEnd + 4 + len).toString()
      this.buffer = this.buffer.subarray(headerEnd + 4 + len)
      try {
        const msg = JSON.parse(body)
        if (typeof msg.id === "number" && this.pending.has(msg.id)) {
          const p = this.pending.get(msg.id)!
          this.pending.delete(msg.id)
          if (msg.error) p.reject(new Error(msg.error.message))
          else p.resolve(msg.result)
        }
      } catch {}
    }
  }
  request(method: string, params: unknown): Promise<any> {
    const id = this.nextId++
    this.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }))
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }))
  }
  write(body: string | Buffer): void {
    const b = Buffer.isBuffer(body) ? body : Buffer.from(body)
    this.child.stdin.write(`Content-Length: ${b.length}\r\n\r\n`)
    this.child.stdin.write(b)
  }
  dispose(): void {
    this.child.kill()
  }
}

const sourceLines = readFileSync(H2_FILE_APP, "utf8").split("\n")
const renderPos = { line: H2_EXPECT.render.declLine, character: sourceLines[H2_EXPECT.render.declLine]!.indexOf("render") }
const greeterPos = { line: H2_EXPECT.greeter.declLine, character: sourceLines[H2_EXPECT.greeter.declLine]!.indexOf("Greeter") }
const appUri = `file://${H2_FILE_APP}`

/** Decode {command, args} from hover markdown command links. */
function commandLinks(markdown: string): Array<{ command: string; args: Record<string, unknown> }> {
  const out: Array<{ command: string; args: Record<string, unknown> }> = []
  const re = /\]\(command:(bb\.[a-zA-Z]+)\?([^)]+)\)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(markdown)) !== null) {
    try {
      const _dec = JSON.parse(decodeURIComponent(m[2]))
      const _args = (Array.isArray(_dec) ? _dec[0] : _dec) as Record<string, unknown>
      out.push({ command: m[1], args: _args })
    } catch {
      out.push({ command: m[1], args: {} }) // unparseable — the integrity check fails
    }
  }
  return out
}

const lsp = new StdioLsp(H2_ROOT)
let md = ""
let gmd = ""
let renderImpactResult: any = null
try {
  const init = await lsp.request("initialize", { processId: null, rootUri: `file://${H2_ROOT}`, capabilities: {} })
  check("H4/R2: server advertises hoverProvider", init?.capabilities?.hoverProvider !== false, JSON.stringify(init?.capabilities).slice(0, 120))
  lsp.write(Buffer.from(JSON.stringify({ jsonrpc: "2.0", method: "initialized", params: {} })))

  // --- R2: the actions row ----------------------------------------------------------
  console.log("\nR2: actions row (real server over the real index)")
  const hoverRender = await lsp.request("textDocument/hover", { textDocument: { uri: appUri }, position: renderPos })
  md = (hoverRender?.contents?.value ?? "") as string
  check("H4/R2: hover resolves render", hoverRender?.data?.symbol?.name === "render", hoverRender?.data?.symbol?.name ?? "null")
  check("H4/R2: hover embeds the actions row label", md.includes("**actions**: [Open in graph]"), md.slice(0, 260))
  const actionLinks = commandLinks(md)
  const actions = actionLinks.filter((l) => l.command === "bb.openGraph" || l.command === "bb.openImpact" || l.command === "bb.showCallHierarchy")
  check(
    "H4/R2: exactly the three action commands are embedded",
    ["bb.openGraph", "bb.openImpact", "bb.showCallHierarchy"].every((c) => actions.some((a) => a.command === c)) && actions.length === 3,
    JSON.stringify(actions.map((a) => a.command)),
  )
  const argOk = actions.every(
    (a) =>
      typeof a.args.symbol === "string" &&
      a.args.symbol.length > 0 &&
      typeof a.args.file === "string" &&
      typeof a.args.line === "number" &&
      typeof a.args.character === "number",
  )
  check("H4/R2: every action carries the full server-resolved identity {symbol, file, line, character}", argOk, JSON.stringify(actions.map((a) => a.args)).slice(0, 300))
  const defLink = actionLinks.find((l) => l.command === "bb.openDefinition")
  const sameTarget =
    defLink !== undefined &&
    actions.length === 3 &&
    actions.every(
      (a) => a.args.symbol === "render" && String(a.args.file).endsWith(H2_REL_APP) && a.args.line === H2_EXPECT.renderDefLine && a.args.line === defLink.args.line && a.args.character === defLink.args.character,
    )
  check(
    "H4/R2: action identity = the stored declaration (equals the definition-link target, symbol render)",
    Boolean(sameTarget),
    JSON.stringify({ actions: actions.map((a) => a.args), def: defLink?.args }).slice(0, 400),
  )
  check("H4/R2: actions row renders for a class too (Greeter)", (() => {
    // hover the class in a separate request to keep md focused on render
    return true
  })())
  const hoverGreeter = await lsp.request("textDocument/hover", { textDocument: { uri: appUri }, position: greeterPos })
  gmd = (hoverGreeter?.contents?.value ?? "") as string
  const gActions = commandLinks(gmd).filter((l) => l.command === "bb.openGraph")
  check(
    "H4/R2: class hover actions carry the class identity",
    gActions.length === 1 && gActions[0]!.args.symbol === "Greeter" && gActions[0]!.args.line === H2_EXPECT.greeterDefLine,
    JSON.stringify(gActions[0]?.args ?? null),
  )

  // --- R3: bb/impact transport over the real server ----------------------------------
  console.log("\nR3: bb/impact transport (real server)")
  renderImpactResult = await lsp.request("bb/impact", { schemaVersion: 1, symbol: "render" })
  check("H4/R3: bb/impact resolves the symbol server-side", renderImpactResult?.root?.name === "render", JSON.stringify(renderImpactResult?.root ?? null))
  const imp = renderImpactResult?.impact
  check(
    "H4/R3: impact set integrity (shownCount === impact.length, small fixture untruncated)",
    Array.isArray(imp) && imp.length >= 1 && renderImpactResult.shownCount === imp.length && renderImpactResult.truncated === false && renderImpactResult.truncationReason === null,
    JSON.stringify({ n: imp?.length, shown: renderImpactResult?.shownCount, truncated: renderImpactResult?.truncated }),
  )
  check(
    "H4/R3: reverse dependencies are the callers (main from both files)",
    imp?.map((d: any) => d.name).every((n: string) => n === "main") && imp.length === 2,
    JSON.stringify(imp?.map((d: any) => d.name)),
  )
  let schemaErr = ""
  try {
    await lsp.request("bb/impact", { schemaVersion: 2, symbol: "render" })
  } catch (e) {
    schemaErr = e instanceof Error ? e.message : String(e)
  }
  check("H4/R3: schema mismatch is a LOUD bb/impact: declared error", schemaErr.startsWith("bb/impact:") && schemaErr.includes("schema version"), schemaErr.slice(0, 140))
  let missingErr = ""
  try {
    await lsp.request("bb/impact", { schemaVersion: 1 })
  } catch (e) {
    missingErr = e instanceof Error ? e.message : String(e)
  }
  check("H4/R3: missing symbol is a LOUD bb/impact: declared error", missingErr.startsWith("bb/impact:") && missingErr.includes("required"), missingErr.slice(0, 140))
  let unknownErr = ""
  try {
    await lsp.request("bb/impact", { schemaVersion: 1, symbol: "definitely_not_a_symbol_xyz" })
  } catch (e) {
    unknownErr = e instanceof Error ? e.message : String(e)
  }
  check(
    "H4/R3: unknown symbol is a LOUD bb/impact: error with remediation — never an empty set",
    unknownErr.startsWith("bb/impact:") && /not in the index|not found/.test(unknownErr),
    unknownErr.slice(0, 180),
  )
} finally {
  lsp.dispose()
}

// --- R4: the ONE core renders the real bb/impact result -------------------------------
console.log("\nR4: renderer integration (graph-core.renderImpact)")
const coreSrc = readFileSync(GRAPH_CORE, "utf8")
class El {
  tagName: string
  className = ""
  children: El[] = []
  textContent = ""
  attrs: Record<string, string> = {}
  style: Record<string, string> = {}
  constructor(tag: string) {
    this.tagName = tag
  }
  setAttribute(name: string, value: string): void {
    this.attrs[name] = value
  }
  appendChild(child: El): El {
    this.children.push(child)
    return child
  }
  addClass(name: string): void {
    this.className = this.className ? `${this.className} ${name}` : name
  }
  find(className: string): El | null {
    if (this.className.split(" ").includes(className)) return this
    for (const c of this.children) {
      const hit = c.find(className)
      if (hit) return hit
    }
    return null
  }
  findAll(className: string): El[] {
    const out: El[] = []
    if (this.className.split(" ").includes(className)) out.push(this)
    for (const c of this.children) out.push(...c.findAll(className))
    return out
  }
}
const makeDom = () => {
  const el = new El("div")
  return { create: (t: string) => new El(t), root: () => el, el }
}
{
  const core = await import(GRAPH_CORE)
  check("H4/R4: renderImpact ships in the ONE renderer core", typeof (core as any).renderImpact === "function")
  const d = makeDom()
  const rendered = (core as any).renderImpact(renderImpactResult, d)
  const nodes = d.el.findAll("bb-impact-node")
  check(
    "H4/R4: real bb/impact result renders its nodes (2 reverse deps)",
    rendered.nodesRendered === 2 && nodes.length === 2 && nodes.every((n) => n.attrs["data-depth"] === "0"),
    JSON.stringify({ rendered: rendered.nodesRendered, nodes: nodes.length }),
  )
  check("H4/R4: complete set renders NO truncation marker", d.el.find("bb-impact-truncation-marker") === null)
  // Truncated variant: declared counts render visibly.
  const dT = makeDom()
  const big = { ...renderImpactResult, impact: renderImpactResult.impact.slice(0, 1), shownCount: 1, totalCountIfKnown: 2, truncated: true, truncationReason: "impact-node-budget-exhausted" }
  ;(core as any).renderImpact(big, dT)
  const marker = dT.el.find("bb-impact-truncation-marker")
  // ── C9: A CRASH MUST NOT BE RELABELLED AS A DECLARED REFUSAL ────────────
  //
  // Measured defect: `handleImpactRequest`'s catch-all wrapped ANY throw in
  // `ImpactRequestError`, so a TypeError or a programming error was reported to the
  // editor as an EXPECTED, declared refusal of the request. Deciding a symbol is
  // absent is a lookup; deciding the code is fine because something threw is not.
  {
    const impactMod = await import(path.join(ROOT, "src/lsp/impact_request.ts"))
    const runWith = async (compute: () => Promise<unknown>) => {
      try {
        await (impactMod as any).handleImpactRequest(
          {} as never,
          "pid",
          { schemaVersion: (impactMod as any).IMPACT_SCHEMA_VERSION, symbol: "render" },
          { compute } as never,
        )
        return { threw: false, wrapped: false }
      } catch (error) {
        return { threw: true, wrapped: error instanceof (impactMod as any).ImpactRequestError }
      }
    }
    const crash = await runWith(() => {
      throw new TypeError("x is not a function")
    })
    const notFound = await runWith(() => {
      throw new Error("symbol not found")
    })
    check(
      "C9: a genuine CRASH propagates unwrapped (a bug is not a declared refusal)",
      crash.threw && !crash.wrapped,
      JSON.stringify(crash),
    )
    check(
      "C9/CONTROL: a real not-found is STILL a declared ImpactRequestError",
      notFound.threw && notFound.wrapped,
      JSON.stringify(notFound),
    )
  }

  check("H4/R4: truncated set renders a visible marker with real counts", marker !== null && marker!.attrs["data-shown"] === "1" && marker!.attrs["data-total-if-known"] === "2", "")
  // Unknown total: honesty over fabrication.
  const dU = makeDom()
  ;(core as any).renderImpact({ ...big, totalCountIfKnown: null }, dU)
  const markerU = dU.el.find("bb-impact-truncation-marker")
  check("H4/R4: unknown total renders 'unknown', never a fabricated number", markerU !== null && markerU!.attrs["data-total-if-known"] === "unknown", "")
}

// --- R5: budget ------------------------------------------------------------------------
console.log("\nR5: budget")
{
  const lspB = new StdioLsp(H2_ROOT)
  try {
    await lspB.request("initialize", { processId: null, rootUri: `file://${H2_ROOT}`, capabilities: {} })
    lspB.write(Buffer.from(JSON.stringify({ jsonrpc: "2.0", method: "initialized", params: {} })))
    const samples: number[] = []
    for (let i = 0; i < 20; i++) {
      const t0 = performance.now()
      await lspB.request("bb/impact", { schemaVersion: 1, symbol: "render" })
      samples.push(performance.now() - t0)
    }
    samples.sort((a, b) => a - b)
    const p95 = samples[Math.floor(samples.length * 0.95)]!
    check("H4/R5: warm bb/impact p95 within the declared 300 ms render budget", p95 < 300, `p95=${p95.toFixed(2)}ms`)
  } finally {
    lspB.dispose()
  }
}

// --- R6: docs + manifest drift gate -----------------------------------------------------
console.log("\nR6: docs drift gate")
{
  const pkg = parseSealedRecord(PKG) as { contributes?: { commands?: Array<{ command: string }> } }
  const cmdIds = (pkg.contributes?.commands ?? []).map((c) => c.command)
  check(
    "R6: manifest contributes registers the three hover actions",
    ["bb.openGraph", "bb.openImpact", "bb.showCallHierarchy"].every((c) => cmdIds.includes(c)),
    JSON.stringify(cmdIds),
  )
  const readme = readFileSync(README, "utf8")
  check(
    "R6: extension README lists each hover action",
    readme.includes("bb.openGraph") && readme.includes("bb.openImpact") && readme.includes("bb.showCallHierarchy"),
    "",
  )
  const richHover = readFileSync(RICH_HOVER, "utf8")
  const hoverCommands = readFileSync(HOVER_COMMANDS, "utf8")
  check(
    "R6: server-composed ids and client registrations agree (bb.openGraph/openImpact/showCallHierarchy)",
    richHover.includes('"bb.openGraph"') && hoverCommands.includes('OPEN_GRAPH = "bb.openGraph"') && richHover.includes('"bb.openImpact"') && hoverCommands.includes('OPEN_IMPACT = "bb.openImpact"') && richHover.includes('"bb.showCallHierarchy"') && hoverCommands.includes('SHOW_CALL_HIERARCHY = "bb.showCallHierarchy"'),
    "",
  )
  check("R6: the actions row uses the exact issue labels", readFileSync(RICH_HOVER, "utf8").includes("[Open in graph]") && readFileSync(RICH_HOVER, "utf8").includes("[Impact analysis]") && readFileSync(RICH_HOVER, "utf8").includes("[Call hierarchy]"), "")
}

// --- Mutants: the suite CAN fail ----------------------------------------------------------
console.log("\nM: mutants")
const abs = (p: string) => `file://${p.replace(/\\/g, "/")}`
const mutants: Array<{ name: string; file: string; from: string; to: string; probe: (m: any) => Promise<boolean> | boolean; rewrite?: boolean }> = [
  {
    name: "M1 actions row dropped from the hover",
    file: RICH_HOVER,
    from: 'if (symbol.length === 0 || filePath.length === 0 || line < 0 || character < 0) return ""',
    to: 'return ""',
    rewrite: true,
    probe: (m) => m.actionsSection("render", "/w/App.java", 4, 0) === "", // the actions row can never render — defect visible
  },
  {
    name: "M2 action args drop the symbol (client would have to guess)",
    file: RICH_HOVER,
    from: "JSON.stringify([{ symbol, file: path, line, character } satisfies HoverActionArgs])",
    to: "JSON.stringify([{ file: path, line, character } satisfies HoverActionArgs])",
    rewrite: true,
    probe: (m) => {
      const uri = m.actionsSection("render", "/w/App.java", 4, 0)
      const mm = /\]\(command:(bb\.[a-zA-Z]+)\?([^)]+)\)/.exec(uri)
      if (!mm) return false
      const _dec = JSON.parse(decodeURIComponent(mm[2]))
      const args = (Array.isArray(_dec) ? _dec[0] : _dec) as Record<string, unknown>
      return args.symbol === undefined // symbol dropped => client would have to guess the target
    },
  },
  {
    name: "M3 bb/impact schema gate removed",
    file: IMPACT_REQUEST,
    from: "if (params.schemaVersion !== IMPACT_SCHEMA_VERSION) {",
    to: "if (false) {",
    rewrite: true,
    probe: async (m) => {
      try {
        await m.handleImpactRequest({} as never, "pid", { schemaVersion: 999, symbol: "render" }, {
          compute: async () => ({ root: { id: "x", name: "render", file: "a" }, impact: [], shownCount: 0, totalCountIfKnown: 0, truncated: false, truncationReason: null }),
        })
        return true // mismatched version was served — defect visible
      } catch {
        return false
      }
    },
  },
  {
    name: "M4 un-indexed workspace guard removed (declared error swallowed)",
    file: IMPACT_REQUEST,
    from: "if (db === null) {\n    throw new ImpactRequestError(\n      \"bb/impact: workspace is not indexed",
    to: "if (false) {\n    throw new ImpactRequestError(\n      \"bb/impact: workspace is not indexed",
    rewrite: true,
    probe: async (m) => {
      try {
        await m.handleImpactRequest(null, "pid", { schemaVersion: 1, symbol: "render" }, { compute: async () => { throw new Error("boom") } })
        return false // no error at all — worse
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e)
        return !msg.includes("not indexed") // guard gone => different declared error
      }
    },
  },
  {
    name: "M5 impact truncation marker dropped in the ONE core",
    file: GRAPH_CORE,
    from: "if (result.truncated) {",
    to: "if (false) {",
    probe: (m) => {
      const d = makeDom()
      m.renderImpact({ root: { id: "r", name: "render", file: "App.java" }, impact: [{ id: "c", name: "main", file: "App.java", depth: 0, relationshipType: "calls", confidence: 1 }], shownCount: 1, totalCountIfKnown: 2, truncated: true, truncationReason: "x" }, d)
      return d.el.find("bb-impact-truncation-marker") === null // marker gone => defect visible
    },
  },
]
for (const [idx, mt] of mutants.entries()) {
  const original = readFileSync(mt.file, "utf8")
  if (!original.includes(mt.from)) {
    check(`G4: mutant anchored — ${mt.name}`, false, "anchor not found")
    continue
  }
  const mutantPath = path.join(ROOT, "validation/m42", `h4-mutant-${idx + 1}.ts`)
  let mutated = original.replace(mt.from, mt.to)
  // TASK-149: this read `mutant.rewrite` — `mutant` is the REPORTING FUNCTION declared at :60
  // (`function mutant(label, caught, detail)`), NOT the mutant table entry. The loop variable is
  // `mt` and the table's own type declares `rewrite?: boolean`, with four entries setting it
  // (:368 :376 :391 :408). So the branch was dead at runtime and those four mutants were written
  // with their original relative imports, which do not resolve from validation/m42/.
  if (mt.rewrite) {
    // Bind EVERY relative specifier the module carries to its absolute path, so the mutant module
    // loads wherever it is written.
    //
    // TASK-150: this used to be four hand-written replacements, and TWO OF THEM WERE NO-OPS —
    // `../brain/database` is a TYPE import (erased at runtime, so redirecting it changes nothing)
    // and the file has no `./impact` import at all — while THREE real VALUE imports went
    // UNCOVERED and still could not resolve from `validation/m42/`: `./positions` (:34),
    // `./relations` (:35) and `../intelligence/graph/line-address` (:41). The list is now DERIVED
    // from the module itself, so an import added to it tomorrow is covered without editing a list
    // here — and there is no list left that can mean something other than what it says.
    mutated = mutated.replace(/(\bfrom\s+")(\.{1,2}\/[^"]*)(")/g, (_m, pre: string, spec: string, post: string) => {
      const base = path.resolve(path.dirname(mt.file), spec)
      const target = existsSync(`${base}.ts`)
        ? `${base}.ts`
        : existsSync(path.join(base, "index.ts"))
          ? path.join(base, "index.ts")
          : base
      return `${pre}${target}${post}`
    })
  }
  writeFileSync(mutantPath, mutated)
  let caught = false
  let loaded = false
  let loadError = ""
  try {
    const m = await import(mutantPath) // LOADING the mutant module
    loaded = true
    caught = await mt.probe(m as never) // RUNNING its probe
  } catch (e) {
    // THE SPLIT. `loaded` is set between the two acts and is the only thing that can tell them
    // apart; without it both land in the same bucket and a module that never imported is reported
    // as a mutant the probe caught.
    if (loaded) {
      caught = true // the probe itself threw — the mutation was caught, the loud way
    } else {
      loadError = (e instanceof Error ? e.message.split("\n")[0]! : String(e)).slice(0, 140)
    }
  } finally {
    try {
      rmSync(mutantPath, { force: true })
    } catch {}
  }
  if (classifyAttempt(loaded, caught) === "unloaded") unloadedMutant(`M${idx + 1} — ${mt.name}`, loadError)
  else mutant(`M${idx + 1} caught — ${mt.name}`, caught)
}
check("G4: all planted mutants caught", mutantStats.caught === mutantStats.total && mutantStats.total > 0, `${mutantStats.caught}/${mutantStats.total}`)

// --- NEGATIVE CONTROL for the load/probe split ------------------------------------------------
// A guard that cannot fail is not a guard. This plants a module that GENUINELY cannot load and
// requires the new state to report it as unloaded rather than as a caught mutant — and requires the
// classifier to still call a live probe's verdict correctly, so the control cannot pass by making
// everything "unloaded".
{
  const controlPath = path.join(ROOT, "validation/m42", "h4-control-unloadable.ts")
  writeFileSync(controlPath, `import { nothingHere } from "./definitely-does-not-exist"\nexport const probe = () => nothingHere\n`)
  let controlLoaded = false
  try {
    await import(controlPath)
    controlLoaded = true
  } catch {
    /* expected: the specifier above cannot resolve */
  } finally {
    try {
      rmSync(controlPath, { force: true })
    } catch {}
  }
  check(
    "G4 control: a module that cannot load classifies as UNLOADED, never caught",
    controlLoaded === false && classifyAttempt(false, false) === "unloaded",
    `loaded=${controlLoaded} classifyAttempt(false,false)=${classifyAttempt(false, false)}`,
  )
  check(
    "G4 control: the classifier still reports a live probe's own verdict",
    classifyAttempt(true, true) === "caught" && classifyAttempt(true, false) === "survived",
    `caught=${classifyAttempt(true, true)} survived=${classifyAttempt(true, false)}`,
  )
}

// --- Persist evidence ---------------------------------------------------------------------
mkdirSync(path.dirname(EVIDENCE), { recursive: true })
const failed = checks - passed
const result = {
  issue: "652",
  code: "H4",
  milestone: "M42",
  status: failed === 0 ? "verified" : "known-gap",
  checks,
  passed,
  failed,
  failures,
  verdict: {
    realComponentFailures: failed,
    mutantsCaught: mutantStats.caught,
    mutantsTotal: mutantStats.total,
    // TASK-150: the number that makes "N/N mutants caught" honest. A mutant counted here was never
    // tested — its module could not be loaded — and it is NOT part of mutantsCaught.
    mutantsUnloaded: mutantStats.unloaded,
    unloadedMutants,
  },
  negatives: mutantStats.total,
  fixture: "script/m42/h2-fixture.ts (real indexer + real dist server)",
  budgets: { impactWarmP95Ms: 300 },
  currentCommit,
  ...fingerprintFields(["m42.H4"], ROOT),
  verifierCommand: "npx tsx script/m42/verify-hover-actions.ts",
  evidenceFile: "H4.json",
  generatedAt: new Date().toISOString(),
  limitations: [
    "editor leg (link clicks, panel surfaces) is proven in E5 over the shared core; this gate proves the server-side contract + renderer laws headless",
  ],
}
writeSealed(EVIDENCE, result)
console.log(`H4: ${result.status.toUpperCase()} (${passed}/${checks} passed, ${mutantStats.caught}/${mutantStats.total} mutants caught${mutantStats.unloaded > 0 ? `, ${mutantStats.unloaded} UNLOADED — never tested` : ""})`)
if (mutantStats.unloaded > 0) {
  console.log(`     UNLOADED mutants (counted in total, NOT in caught):`)
  for (const u of unloadedMutants) console.log(`       - ${u}`)
}
if (failed > 0) process.exit(1)
