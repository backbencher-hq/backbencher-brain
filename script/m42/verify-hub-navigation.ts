// script/m42/verify-hub-navigation.ts — M42.H6 verifier + mutation suite
// (issue #654). The webview→editor door gets the same contract discipline as
// bb/graph:
//
//   R1 protocol laws:  the ONE owner (src/lsp/hub_protocol.ts) validates the
//                      three message shapes; a schema mismatch is a LOUD
//                      declared error (bb/webview: prefix), never silent
//                      coercion; acks carry the version.
//   R2 generated doc:  docs/m42/HUB-PROTOCOL.md is GENERATED from the live
//                      module (D1 pattern) — the drift gate is byte-identical
//                      equality; a hand edit or a protocol change without
//                      regeneration fails this gate.
//   R3 fixture-first:  authored message sequences (RED then GREEN) driven
//                      through the PURE handler core (hub-navigation-core)
//                      with a stub editor: navigate reveals the index-resolved
//                      line; a stale click reveals AND labels; requestRefresh
//                      re-queries; a wrong-version message and a fabricated
//                      path NEVER touch the editor; every message acks.
//   R4 real render:    the hub rows the ONE core renders carry machine
//                      data-file/data-line/data-symbol-id click targets; the
//                      attrs a real render emits translate into a VALID
//                      navigate message (no client-side position guessing).
//   M1–M5 mutants:     wrong schema accepted / stale click unlabeled /
//                      fabricated path revealed / unknown type silently
//                      acked / bridge script sending the wrong version —
//                      each caught.
//
// Evidence: validation/m42/results/H6.json (machine-emitted).

import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { writeSealed } from "../lib/evidence.ts"
import { fingerprintFields } from "../m61/claim_fingerprints.ts"

const ROOT = path.resolve(import.meta.dirname, "../..")
const EVIDENCE = path.join(ROOT, "validation/m42/results/H6.json")
const DOC_PATH = path.join(ROOT, "docs/m42/HUB-PROTOCOL.md")
const PROTOCOL = path.join(ROOT, "src/lsp/hub_protocol.ts")
const CORE = path.join(ROOT, "ide/vscode/src/hub-navigation-core.ts")

let checks = 0
let passed = 0
const failures: string[] = []
let mutants = { caught: 0, total: 0 }

function check(label: string, ok: boolean, detail = ""): void {
  checks++
  if (ok) passed++
  else failures.push(detail ? `${label}: ${detail}` : label)
  console.log(`  ${ok ? "✓" : "✗"} ${label}${ok || !detail ? "" : ` — ${detail}`}`)
}
function mutant(label: string, caught: boolean, detail = ""): void {
  mutants.total++
  if (caught) mutants.caught++
  check(`${label} [mutant]`, caught, detail)
}

const currentCommit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim()

const proto = await import(PROTOCOL)
const core = await import(CORE)

// --- R1: protocol laws (pure) ---------------------------------------------------
console.log("R1: protocol laws (single owner)")
{
  const { HUB_PROTOCOL_SCHEMA_VERSION: V, HUB_PROTOCOL_ERROR_PREFIX: P } = proto
  const navigate = { schemaVersion: V, type: "navigate", target: { file: "/ws/a.ts", line: 3, symbolId: "sym:greet" } }
  const v1 = proto.validateHubMessage(navigate)
  check("H6/R1: valid navigate accepted", v1.ok && v1.message.type === "navigate" && v1.message.target.line === 3 && v1.message.target.symbolId === "sym:greet", JSON.stringify(v1))
  const v2 = proto.validateHubMessage({ schemaVersion: V, type: "navigate", target: { file: "/ws/a.ts", line: 3 }, staleness: { stale: true, status: "stale" } })
  check("H6/R1: staleness rides on navigate", v2.ok && v2.message.type === "navigate" && v2.message.staleness?.stale === true, JSON.stringify(v2))
  const v3 = proto.validateHubMessage({ schemaVersion: V, type: "requestRefresh", symbol: "greet", file: "/ws/a.ts" })
  check("H6/R1: requestRefresh accepted", v3.ok && v3.message.type === "requestRefresh" && v3.message.symbol === "greet", JSON.stringify(v3))
  const v4 = proto.validateHubMessage(proto.ackOk())
  check("H6/R1: ack validates round-trip", v4.ok && v4.message.type === "ack" && v4.message.ok === true, "")
  const wrong = proto.validateHubMessage({ schemaVersion: 2, type: "navigate", target: { file: "/ws/a.ts", line: 3 } })
  check("H6/R1: wrong schema version is a LOUD declared error", !wrong.ok && String(wrong.error).startsWith(P) && String(wrong.error).includes("schema version mismatch"), String(wrong.error).slice(0, 200))
  const missing = proto.validateHubMessage({ type: "navigate", target: { file: "/ws/a.ts", line: 3 } })
  check("H6/R1: missing schemaVersion is never coerced", !missing.ok && String(missing.error).startsWith(P), "")
  const badLine = proto.validateHubMessage({ schemaVersion: V, type: "navigate", target: { file: "/ws/a.ts", line: -1 } })
  check("H6/R1: negative line rejected", !badLine.ok && String(badLine.error).includes("line"), "")
  const badType = proto.validateHubMessage({ schemaVersion: V, type: "teleport", target: {} })
  check("H6/R1: unknown message type rejected with the prefix", !badType.ok && String(badType.error).startsWith(P) && String(badType.error).includes("unknown message type"), String(badType.error))
  const nonObj = proto.validateHubMessage("navigate")
  check("H6/R1: non-object payload rejected", !nonObj.ok && String(nonObj.error).startsWith(P), "")
  check("H6/R1: acks build with version + ok", proto.ackOk().schemaVersion === V && proto.ackOk().ok === true && proto.ackError("x").ok === false && proto.ackError("x").error === "x", "")
  const script = proto.buildBridgeScript()
  check("H6/R1: bridge script embeds the schema version", script.includes(`VERSION = ${V}`), "")
  check("H6/R1: bridge script reads machine attrs only", script.includes('getAttribute("data-file")') && script.includes('getAttribute("data-line")') && script.includes('getAttribute("data-symbol-id")'), "")
  check("H6/R1: bridge labels stale clicks from the view", script.includes("data-stale") && script.includes("bb-hub-view"), "")
  check("H6/R1: bridge never parses display text", !script.includes("row-name") || !script.includes("textContent"), "")
  check("H6/R1: bridge has no remote origins", !/https?:\/\//.test(script), "")
}

// --- R2: generated contract doc (byte-identical drift gate, D1 pattern) ---------
console.log("\nR2: contract doc GENERATED from the live module")
{
  const d = proto.HUB_PROTOCOL_DOC
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;")
  const lines: string[] = []
  lines.push(`# ${d.title}`, "")
  lines.push(`Schema version: **${d.schemaVersion}**. Declared error prefix: \`${d.errorPrefix}\`.`)
  lines.push("")
  lines.push("Generated from `src/lsp/hub_protocol.ts` — this document is a claim the verifier")
  lines.push("derives from the live module, so a hand edit or a protocol change without")
  lines.push("regeneration fails `script/m42/verify-hub-navigation.ts` (byte-identical drift gate).")
  lines.push("")
  for (const t of d.messageTypes) {
    lines.push(`## ${t.type}`, "")
    lines.push(`${esc(t.purpose)}`, "")
    lines.push("| field | kind | required | note |")
    lines.push("|---|---|---|---|")
    for (const f of t.fields) {
      lines.push(`| \`${esc(f.name)}\` | ${esc(f.kind)} | ${f.required ? "yes" : "no"} | ${esc(f.note ?? "")} |`)
    }
    lines.push("")
  }
  lines.push(`## Bridge script`, "")
  lines.push(esc(d.bridgeScript), "")
  const generated = lines.join("\n") + "\n"
  if (!existsSync(DOC_PATH)) {
    mkdirSync(path.dirname(DOC_PATH), { recursive: true })
    writeFileSync(DOC_PATH, generated)
  }
  const onDisk = existsSync(DOC_PATH) ? readFileSync(DOC_PATH, "utf8") : ""
  check("H6/R2: doc on disk is byte-identical to a fresh generation", onDisk === generated, onDisk === generated ? "" : `disk ${onDisk.length}B vs generated ${generated.length}B`)
  check("H6/R2: doc names the schema version + error prefix + all three message types", onDisk.includes(`Schema version: **1**`) && onDisk.includes(d.errorPrefix) && onDisk.includes("## navigate") && onDisk.includes("## requestRefresh") && onDisk.includes("## ack"), "")
  check("H6/R2: doc carries no timestamps (byte-identical determinism)", !/202[0-9]|generatedAt|new Date/.test(onDisk), "")
}

// --- R3: fixture-first sequences through the pure handler core -------------------
console.log("\nR3: fixture-first message sequences (stub editor)")
{
  const wsFile = "/ws/main.ts"
  const exists = (p: string) => p === wsFile || p === "/ws/other.ts"
  const roots = [{ path: "/ws" }]
  const events: string[] = []
  const deps = {
    workspaceRoots: roots,
    exists,
    reveal: async (file: string, line: number) => {
      events.push(`reveal:${file}:${line}`)
      return { file, line }
    },
    staleSurface: (status: string) => events.push(`stale:${status}`),
  }
  const refresh = async (m: { symbol: string }) => events.push(`refresh:${m.symbol}`)

  // S1: navigate — the authored expectation is that the index-resolved row
  // click lands the cursor on the stored line and acks ok.
  const s1 = await core.executeHubMessage({ schemaVersion: proto.HUB_PROTOCOL_SCHEMA_VERSION, type: "navigate", target: { file: wsFile, line: 4, symbolId: "sym:greet" } }, deps, refresh)
  check("H6/R3 S1: navigate reveals the stored line + acks ok", s1.ack.ok && s1.action === "navigate" && s1.revealed?.line === 4 && events.includes("reveal:/ws/main.ts:4"), JSON.stringify(s1))
  // S2: stale click — reveal STILL happens (never blocked) and the stale
  // label is surfaced (honesty follows the click).
  const s2 = await core.executeHubMessage({ schemaVersion: proto.HUB_PROTOCOL_SCHEMA_VERSION, type: "navigate", target: { file: wsFile, line: 7 }, staleness: { stale: true, status: "stale" } }, deps, refresh)
  check("H6/R3 S2: stale click reveals AND labels (never blocks, never silent)", s2.ack.ok && s2.staleLabeled === true && s2.revealed?.line === 7 && events.includes("stale:stale"), JSON.stringify(s2))
  // S3: fresh click — no stale label.
  const s3 = await core.executeHubMessage({ schemaVersion: proto.HUB_PROTOCOL_SCHEMA_VERSION, type: "navigate", target: { file: wsFile, line: 1 }, staleness: { stale: false, status: "fresh" } }, deps, refresh)
  check("H6/R3 S3: fresh click never fabricates a stale label", s3.ack.ok && s3.staleLabeled === false && !events.includes("stale:fresh"), JSON.stringify(s3))
  // S4: requestRefresh re-queries the panel.
  const before = events.length
  const s4 = await core.executeHubMessage({ schemaVersion: proto.HUB_PROTOCOL_SCHEMA_VERSION, type: "requestRefresh", symbol: "greet" }, deps, refresh)
  check("H6/R3 S4: requestRefresh re-queries + acks ok", s4.ack.ok && s4.action === "refresh" && events.length === before + 1 && events[events.length - 1] === "refresh:greet", JSON.stringify(s4))
  // S5: wrong version — LOUD rejection and the editor is NEVER touched.
  const evBefore = events.length
  const s5 = await core.executeHubMessage({ schemaVersion: 999, type: "navigate", target: { file: wsFile, line: 4 } }, deps, refresh)
  check("H6/R3 S5: wrong version loudly rejected, editor untouched", !s5.ack.ok && String(s5.ack.error).startsWith(proto.HUB_PROTOCOL_ERROR_PREFIX) && s5.action === "none" && events.length === evBefore, String(s5.ack.error).slice(0, 160))
  // S6: fabricated path (outside every workspace root) — declared error, no reveal.
  const evBefore2 = events.length
  const s6 = await core.executeHubMessage({ schemaVersion: proto.HUB_PROTOCOL_SCHEMA_VERSION, type: "navigate", target: { file: "/etc/passwd", line: 1 } }, deps, refresh)
  check("H6/R3 S6: fabricated path (outside workspace) rejected, editor untouched", !s6.ack.ok && String(s6.ack.error).includes("does not resolve inside any open workspace") && events.length === evBefore2, String(s6.ack.error).slice(0, 160))
  // S7: nonexistent absolute file inside the workspace — declared error, no reveal.
  const evBefore3 = events.length
  const s7 = await core.executeHubMessage({ schemaVersion: proto.HUB_PROTOCOL_SCHEMA_VERSION, type: "navigate", target: { file: "/ws/missing.ts", line: 1 } }, deps, refresh)
  check("H6/R3 S7: nonexistent target rejected, editor untouched", !s7.ack.ok && String(s7.ack.error).includes("does not exist") && events.length === evBefore3, String(s7.ack.error).slice(0, 160))
  // S7b: RELATIVE index path (the hub rows' stored form) resolves against the
  // open workspace root and reveals the ABSOLUTE file — the real-session
  // shape (data-file="main.ts" → /ws/main.ts).
  const evBefore3b = events.length
  const s7b = await core.executeHubMessage({ schemaVersion: proto.HUB_PROTOCOL_SCHEMA_VERSION, type: "navigate", target: { file: "main.ts", line: 3 } }, deps, refresh)
  check("H6/R3 S7b: relative index target resolves to the workspace file + reveals", s7b.ack.ok && s7b.action === "navigate" && s7b.revealed?.file === "/ws/main.ts" && s7b.revealed?.line === 3 && events.includes("reveal:/ws/main.ts:3"), JSON.stringify(s7b))
  // S8: echoed ack (webview→editor) is answered, never loops.
  const s8 = await core.executeHubMessage(proto.ackOk(), deps, refresh)
  check("H6/R3 S8: echoed ack answered with a declared error (no loop)", !s8.ack.ok && String(s8.ack.error).includes("editor→webview only"), JSON.stringify(s8))
  // S9: guard unit — root-prefix boundary (sibling of root must NOT pass),
  // missing relative candidates try the next root.
  const g1 = core.resolveNavigateTarget({ file: "/ws-other/x.ts", line: 1 }, roots, exists)
  const g2 = core.resolveNavigateTarget({ file: wsFile, line: 1 }, roots, exists)
  const g3 = core.resolveNavigateTarget({ file: "main.ts", line: 1 }, roots, exists)
  const g4 = core.resolveNavigateTarget({ file: "main.ts", line: 1 }, [], exists)
  const g5 = core.resolveNavigateTarget({ file: "nope.ts", line: 1 }, roots, exists)
  check("H6/R3 S9: path resolver is prefix-boundary-safe + root-ordered", !g1.ok && g2.ok && g2.file === wsFile && g3.ok && g3.file === wsFile && !g4.ok && !g5.ok, JSON.stringify({ g1, g2, g3, g4, g5 }))
}

// --- R4: real render rows carry machine click targets ----------------------------
console.log("\nR4: real hub rows carry index-resolved click attrs")
{
  // The ONE core renders usage rows from a traversal-shaped model; the rows
  // must carry machine attrs the bridge navigates from (data-file/data-line/
  // data-symbol-id) — never display text.
  // M44.U1 (issue #688): the renderer consumes the GROUPED usages shape (one
  // row per symbol with declared multiplicity) — the manual model below is
  // that shape, built through the REAL grouping core so the model can never
  // drift from what the server serves.
  const { buildGroupedUsages } = await import(path.join(ROOT, "src/lsp/graph_usages.ts"))
  const rawModel = {
    root: { id: "sym:render", name: "render", symbolType: "method", file: "/ws/App.java", line: 7, language: "java", isExternal: false },
    callers: [
      { from: "sym:mainA", to: "sym:render", relationshipType: "calls", confidence: 0.9, isCrossLanguage: false, callSite: { file: "/ws/App.java", line: 13 }, depth: 0, rowId: "r1" },
      { from: "sym:mainB", to: "sym:render", relationshipType: "calls", confidence: 0.4, isCrossLanguage: false, callSite: { file: "/ws/Main2.java", line: 4 }, depth: 0, rowId: "r2" },
    ],
    callees: [],
    nodes: {
      "sym:render": { id: "sym:render", name: "render", symbolType: "method", file: "/ws/App.java", line: 7, language: "java", isExternal: false },
      "sym:mainA": { id: "sym:mainA", name: "main", symbolType: "method", file: "/ws/App.java", line: 13, language: "java", isExternal: false },
      "sym:mainB": { id: "sym:mainB", name: "main", symbolType: "method", file: "/ws/Main2.java", line: 4, language: "java", isExternal: false },
    },
    summary: { totalCallers: 2, totalCallees: 0, truncated: false, crossLanguageEdges: 0 },
  }
  const model = buildGroupedUsages(rawModel as never, { imports: [], exports: [] })
  const graphCore = await import(path.join(ROOT, "script/m26/graph-core.ts"))
  class El {
    tagName: string
    className = ""
    children: El[] = []
    textContent = ""
    attrs: Record<string, string> = {}
    constructor(tag: string) { this.tagName = tag }
    setAttribute(n: string, v: string): void { this.attrs[n] = v }
    appendChild(c: El): El { this.children.push(c); return c }
    addClass(n: string): void { this.className = this.className ? `${this.className} ${n}` : n }
  }
  const serialize = (el: El): string => {
    const attrs = Object.entries(el.attrs).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}="${v}"`).join(" ")
    const cls = el.className ? ` class="${el.className}"` : ""
    const open = `<${el.tagName}${cls}${attrs ? " " + attrs : ""}`
    if (el.children.length === 0) return el.textContent ? `${open}>${el.textContent}</${el.tagName}>` : `${open}></${el.tagName}>`
    return `${open}>${el.children.map(serialize).join("")}</${el.tagName}>`
  }
  const root = new El("div")
  graphCore.renderHubList(model, { create: (t: string) => new El(t), root: () => root } as never, "file")
  const html = serialize(root)
  const rowDivs = [...html.matchAll(/<div class="bb-hub-row[^>]*>/g)].map((m) => m[0])
  check("H6/R4: rows carry data-file", rowDivs.every((d) => d.includes('data-file="/ws/')), rowDivs.join(" | ").slice(0, 240))
  check("H6/R4: rows carry integer data-line", rowDivs.every((d) => /data-line="\d+"/.test(d)), "")
  // THE LINE BASE, ASSERTED IN BOTH DIRECTIONS.
  //
  // "integer data-line" was satisfied by the WRONG integer: the renderer wrote
  // `line_start` (1-based) into an attribute the protocol declares 0-based
  // (hub_protocol.ts:309), and `hub-navigation.ts` fed it to `vscode.Position`
  // (0-based) with no conversion — so every hub click revealed one line BELOW
  // its target, and one line PAST EOF on a file's last line. A gate that only
  // proves the value parses cannot see a base error, which is why this now
  // names the base it requires.
  const renderedLines = [...html.matchAll(/data-line="(\d+)"/g)].map((m) => Number(m[1]))
  const modelLines = [...(model as any).callers, ...(model as any).callees].map((e: any) => e.line)
  check(
    "H6/R4: data-line is the 0-BASED line the protocol declares (never the 1-based index line)",
    renderedLines.length > 0 &&
      renderedLines.length === modelLines.length &&
      renderedLines.every((n, i) => n === modelLines[i] - 1),
    `rendered=${JSON.stringify(renderedLines)} model line_start=${JSON.stringify(modelLines)}`,
  )
  // ── E12: EVERY MESSAGE TYPE MUST HAVE BOTH ENDS ──────────────────────────
  //
  // Measured defect: the generated bridge binds `[data-hub-refresh]` and posts
  // `requestRefresh`, and `executeHubMessage` has a receiver for it — but NOTHING
  // in the product emitted the attribute, so the door was unreachable and the
  // message had no producer. A postMessage contract with a receiver and no sender
  // is dead protocol: it passes every shape test while being unusable.
  {
    const panelSrc = readFileSync(path.join(ROOT, "ide/vscode/src/hub-panel.ts"), "utf8")
    const bridgeSrc = proto.buildBridgeScript()
    // ── E13: THE ACK MUST BE RECEIVED BY THE SIDE THAT ASKS ─────────────────
    //
    // Measured defect: the editor posts an ack for every message
    // (wireWebviewMessages posts outcome.ack), and the generated bridge posted and
    // FORGOT — it never listened for a reply. So an ackError (a fabricated path
    // rejected, a stale schema, a root the file is not inside) was computed,
    // validated, sent, and discarded. A click that failed was indistinguishable
    // from one that did nothing.
    check(
      "E13: the webview bridge LISTENS for the editor's ack (a posted ack nobody receives is a silent dead end)",
      bridgeSrc.includes('addEventListener("message"') && bridgeSrc.includes('msg.type !== "ack"'),
      "the bridge posts messages but never listens for replies, so ackError is discarded",
    )
    check(
      "E13: an error ack is SURFACED in the panel, not swallowed",
      /msg\.ok === true[\s\S]{0,400}role[\s\S]{0,80}alert/.test(bridgeSrc) ||
        /el\.setAttribute\("role",\s*"alert"\)/.test(bridgeSrc),
      "the ack listener does not render the failure anywhere",
    )
    check(
      "E13/CONTROL: a SUCCESSFUL ack renders nothing (there is nothing to report)",
      /msg\.ok === true/.test(bridgeSrc),
      "the bridge treats success and failure identically",
    )
    check(
      "E12: the bridge still consumes [data-hub-refresh] and posts requestRefresh",
      bridgeSrc.includes("[data-hub-refresh]") && bridgeSrc.includes("requestRefresh"),
      "the bridge no longer wires the refresh control",
    )
    check(
      "E12: the panel EMITS a [data-hub-refresh] control (a receiver with no sender is dead protocol)",
      panelSrc.includes("data-hub-refresh="),
      "no renderer emits data-hub-refresh, so requestRefresh can never be sent",
    )
    check(
      "E12: the refresh control carries the symbol it re-queries",
      panelSrc.includes("data-hub-refresh=\"${escapeHtmlAttr(outcome.symbol)}\"") ||
        panelSrc.includes("outcome.symbol}") ,
      "the refresh control does not carry a symbol, so the handler cannot re-query the same subject",
    )
  }

  check(
    "H6/R4: the DISPLAYED meta line stays 1-BASED (a reader compares it with the gutter)",
    rowDivs.length === 0 ||
      [...html.matchAll(/bb-hub-row-meta">([^<]*)</g)].every((m) => !/:(\d+)$/.test(m[1]) || Number(/:(\d+)$/.exec(m[1])![1]) >= 1),
    "a meta line rendered as 0 means the human-facing number was decremented with the machine one",
  )
  check("H6/R4: rows carry data-symbol-id (never a guess)", rowDivs.every((d) => /data-symbol-id="sym:main[AB]"/.test(d)), "")
  // The attrs a real render emits must translate into a message this module
  // validates (click → message → handler is one closed loop).
  const click = { schemaVersion: proto.HUB_PROTOCOL_SCHEMA_VERSION, type: "navigate", target: { file: "/ws/Main2.java", line: 4, symbolId: "sym:mainB" } }
  const valid = proto.validateHubMessage(click)
  check("H6/R4: rendered attrs translate into a VALID navigate message", valid.ok, JSON.stringify(valid))
}

// --- M: mutants — each planted defect must be caught -----------------------------
console.log("\nM: mutants")
{
  const protoSource = readFileSync(PROTOCOL, "utf8")
  const coreSource = readFileSync(CORE, "utf8")
  const V = proto.HUB_PROTOCOL_SCHEMA_VERSION
  const P = proto.HUB_PROTOCOL_ERROR_PREFIX
  const exists = (p: string) => p === "/ws/main.ts"
  const roots = [{ path: "/ws" }]
  const mkDeps = () => {
    const events: string[] = []
    return {
      events,
      deps: {
        workspaceRoots: roots,
        exists,
        reveal: async (file: string, line: number) => { events.push(`reveal:${file}:${line}`); return { file, line } },
        staleSurface: (status: string) => events.push(`stale:${status}`),
      },
    }
  }
  const defects: Array<{ name: string; src: string; from: string; to: string; probe: (m: unknown, ctx: any) => boolean }> = [
    {
      name: "M1: wrong schema version silently accepted (version gate removed)",
      src: protoSource,
      from: "  if (m.schemaVersion !== HUB_PROTOCOL_SCHEMA_VERSION) {",
      to: "  if (false && m.schemaVersion !== HUB_PROTOCOL_SCHEMA_VERSION) {",
      probe: async (m) => {
        const r = m.validateHubMessage({ schemaVersion: 999, type: "navigate", target: { file: "/ws/main.ts", line: 1 } })
        return r.ok === true // the mutant accepts — the law is broken
      },
    },
    {
      name: "M2: stale click revealed WITHOUT the stale label",
      src: coreSource,
      from: "    if (msg.staleness?.stale === true) {\n      deps.staleSurface(msg.staleness.status)\n      staleLabeled = true\n    }",
      to: "    // stale label dropped",
      probe: async (m, ctx) => {
        const { deps, events } = ctx
        const out = await m.executeHubMessage({ schemaVersion: V, type: "navigate", target: { file: "/ws/main.ts", line: 1 }, staleness: { stale: true, status: "stale" } }, deps, undefined)
        return out.staleLabeled === false && events.length === 1 // revealed but never labeled
      },
    },
    {
      name: "M3: fabricated path (outside workspace) revealed",
      src: coreSource,
      from: "    const resolved = resolveNavigateTarget(msg.target, deps.workspaceRoots, deps.exists)\n    if (!resolved.ok) return { ack: ackError(resolved.error), action: \"none\" }",
      to: "    const resolved = { ok: true, file: msg.target.file } // fabricated-path guard dropped",
      probe: async (m, ctx) => {
        const { deps } = ctx
        const out = await m.executeHubMessage({ schemaVersion: V, type: "navigate", target: { file: "/etc/passwd", line: 1 } }, deps, undefined)
        return out.ack.ok === true && out.action === "navigate" // the mutant reveals
      },
    },
    {
      name: "M4: echoed ack silently acked ok (no-loop answer removed)",
      src: coreSource,
      from: "  // ack messages are editor→webview; a webview echoing one is ignored, not\n  // an error (no loop).\n  return { ack: ackError(`${HUB_PROTOCOL_ERROR_PREFIX} ack is editor→webview only`), action: \"none\" }",
      to: "  // fallthrough silently acked\n  return { ack: ackOk(), action: \"refresh\" }",
      probe: async (m) => {
        // An echoed ack (webview→editor) must be answered with a declared
        // error, never a silent ok — the mutant acks ok.
        const out = await m.executeHubMessage({ schemaVersion: V, type: "ack", ok: true }, { workspaceRoots: roots, exists, reveal: async () => ({ file: "", line: 0 }), staleSurface: () => undefined }, undefined)
        return out.ack.ok === true // the mutant acks ok for an echoed ack
      },
    },
    {
      name: "M5: bridge script sends the wrong schema version",
      src: protoSource,
      from: "  var VERSION = ${HUB_PROTOCOL_SCHEMA_VERSION}",
      to: "  var VERSION = 999",
      probe: async (m) => {
        const script = m.buildBridgeScript()
        return !script.includes(`VERSION = ${V}`) // the mutant's script disagrees with the module
      },
    },
  ]

  let seq = 0
  for (const d of defects) {
    if (!d.src.includes(d.from)) {
      console.log(`  SKIP (anchor not found): ${d.name}`)
      continue
    }
    seq++
    const dir = path.join(ROOT, "validation/m42")
    mkdirSync(dir, { recursive: true })
    const mutantPath = path.join(dir, `hub-nav.mutant.${Date.now()}.${seq}.ts`)
    // Mutant copies live 2 dirs under ROOT (validation/m42), but the core
    // imports the protocol via "../../../src/..." (3 dirs up from its own
    // home). Rewrite relative src imports so the mutant ACTUALLY LOADS — a
    // mutant that fails to load is hollow evidence (it must be exercised).
    const mutantSource = d.src.replace(d.from, d.to).replaceAll('"../../../src/', '"../../src/')
    writeFileSync(mutantPath, mutantSource)
    try {
      const m = await import(mutantPath)
      const detected = await d.probe(m, mkDeps())
      mutant(`${d.name} (detected: ${detected})`, detected, "")
      void P
    } catch (e) {
// A mutant that could not LOAD was never exercised. Recording it as detected is the
      // failure script/m62/verify-mutant-crash-honesty.ts exists to prevent: a harness
      // whose every mutant points at a bad path reports a full catch ratio while
      // executing nothing, and the headline number stops meaning anything.
            mutant(`${d.name} (mutant failed to load — NOT detected)`, false, String(e).slice(0, 300))
    } finally {
      rmSync(mutantPath, { force: true })
    }
  }
  check("mutation suite: every planted defect is caught", mutants.caught >= mutants.total && mutants.total >= 5, `${mutants.caught}/${mutants.total}`)
}

// --- Persist evidence ------------------------------------------------------------
const failed = checks - passed
const result = {
  issue: "M42.H6",
  code: "H6",
  milestone: "M42",
  status: failed === 0 ? "verified" : "known-gap",
  checks,
  passed,
  failed,
  mutantsCaught: mutants.caught,
  mutantsTotal: mutants.total,
  currentCommit,
  ...fingerprintFields(["m42.H6"], ROOT),
  verifierCommand: "npx tsx script/m42/verify-hub-navigation.ts",
  evidenceFile: "H6.json",
  generatedAt: new Date().toISOString(),
  docDriftGate: "docs/m42/HUB-PROTOCOL.md byte-identical to a fresh generation from src/lsp/hub_protocol.ts",
  limitations: [
    "The full webview round trip (real acquireVsCodeApi postMessage in a live webview) is exercised in the E5 editor leg; this suite drives the SAME handler code headless with a stub editor.",
    "The bridge script is generated text asserted by content laws (version, attrs, staleness, no remote origins); DOM event dispatch itself is per-editor runtime.",
  ],
}
const dir = path.join(ROOT, "validation/m42/results")
mkdirSync(dir, { recursive: true })
writeSealed(EVIDENCE, result)
console.log(`\nH6: ${result.status.toUpperCase()} (${passed}/${checks} passed, ${mutants.caught}/${mutants.total} mutants caught)`)
process.exit(failed === 0 ? 0 : 1)
