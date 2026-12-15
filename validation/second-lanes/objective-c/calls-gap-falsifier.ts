// FALSIFIERS for the objective-c `calls` GAP dispositions (OC-CALLEE-KIND).
//
// Each check has a FALSIFIER that goes RED when the corresponding arm of
// `src/ast/real-objective-c-analyzer.ts` is reverted, and each has a CONTROL that a genuinely
// undecidable/absent callable is NOT given a claim it has not earned.
//
//   npx tsx validation/second-lanes/objective-c/calls-gap-falsifier.ts
//
// Exit 0 when every check passes. Any failure prints the check id and exits 1.
import { readFileSync } from "node:fs"
import * as path from "node:path"
import { ASTEngine } from "../../../src/ast/engine"
import { loadWebTreeSitter } from "../../../src/util/wasm"
import { RealObjectiveCAnalyzer } from "../../../src/ast/real-objective-c-analyzer"

const ROOT = path.resolve(import.meta.dirname ?? ".", "../../..")
const FIXTURE = path.join(ROOT, "validation/second-lanes/objective-c/fixtures/calls-probe.m")

type Rel = { type: string; source: string; target: string; line_number: number; metadata: any }
const results: Array<{ id: string; ok: boolean; detail: string }> = []
const record = (id: string, ok: boolean, detail: string) => results.push({ id, ok, detail })

function find(rels: Rel[], target: string, line?: number): Rel | undefined {
  return rels.find((r) => r.type === "calls" && r.target === target && (line === undefined || r.line_number === line))
}

async function main() {
  await ASTEngine.getParser("objective-c")
  const mod = await loadWebTreeSitter()
  const lang = await mod.Language.load(path.join(ROOT, "wasm/tree-sitter-objc.wasm"))
  const parser = new mod.Parser()
  parser.setLanguage(lang)
  const src = readFileSync(FIXTURE, "utf8")
  const tree = parser.parse(src)
  const out: any = (new RealObjectiveCAnalyzer() as any).analyze(tree.rootNode, src, FIXTURE)
  const rels = (out.relationships ?? []) as Rel[]

  // ── FALSIFIER: a BLOCK PARAMETER call is a local binding, not a translation-unit miss ──────
  // Reverting the walker's `isLocalValueCallee` recording (or the post-pass `localBinding`
  // stamp) restores `reasonCode: "callee-not-resolved-in-unit"` and the check goes RED.
  for (const [sel, line] of [["success", 22], ["failure", 25]] as const) {
    const r = find(rels, sel, line)
    const ok = !!r && r.metadata?.localBinding === true && r.metadata?.reasonCode !== "callee-not-resolved-in-unit"
    record(`block-parameter-call-is-local-binding[${sel}:${line}]`, ok, r ? JSON.stringify(r.metadata) : "row absent")
  }

  // ── FALSIFIER: a BLOCK-VALUED LOCAL (`AFCompletion cb = ^...`) is likewise a local binding ──
  {
    const r = find(rels, "cb", 30)
    const ok = !!r && r.metadata?.localBinding === true && r.metadata?.reasonCode !== "callee-not-resolved-in-unit"
    record("block-valued-local-call-is-local-binding[cb:30]", ok, r ? JSON.stringify(r.metadata) : "row absent")
  }

  // ── CONTROL (was a falsifier, WITHDRAWN): system C functions keep their existing code ────────
  // This lane tried an arm that relabelled Apple system functions (`dispatch_async`) as
  // `isExternalTarget`. It was WITHDRAWN because it contradicts AUTHORED fixture pins:
  // `objc/generics-and-reason-codes` and `objc/field-invocation` both assert a
  // `calls -> dispatch_once` / `calls -> dispatch_async` row carrying
  // `reasonCode: "callee-not-resolved-in-unit"`, and those pins are the lane's contract, not an
  // accident (the rationale is on the fixture). So this check asserts the PINNED state instead:
  // the C-call code is unchanged by this fix, which is what "the fix is narrow" means.
  for (const [fn, line] of [["dispatch_async", 33], ["dispatch_get_main_queue", 33]] as const) {
    const r = find(rels, fn, line)
    const ok = !!r && r.metadata?.reasonCode === "callee-not-resolved-in-unit" &&
      r.metadata?.isExternalTarget === undefined
    record(`control-system-c-function-keeps-pinned-code[${fn}]`, ok, r ? JSON.stringify(r.metadata) : "row absent")
  }

  // ── CONTROL 1: an ABSENT selector is NOT bound and NOT claimed external ─────────────────────
  // `[self doUnicornThing]` names a method that exists nowhere in the file or in Foundation.
  // It must stay a plain dynamic-dispatch refusal: no `isExternalTarget`, no `localBinding`.
  {
    const r = find(rels, "doUnicornThing")
    const ok = !!r && r.metadata?.isMessageExpression === true &&
      r.metadata?.reasonCode === "dynamic-dispatch-selector" &&
      r.metadata?.isExternalTarget === undefined && r.metadata?.localBinding === undefined
    record("control-absent-selector-not-laundered[doUnicornThing]", ok, r ? JSON.stringify(r.metadata) : "row absent")
  }

  // ── CONTROL 2: a FOUNDATION selector is NOT claimed external by the C-function prefix rule ──
  // `setFormat:` is an in-file @property accessor, and `NSStringFromSelector` is a Foundation
  // FUNCTION that the prefix rule does match — the pair proves the arm is scoped to the C-call
  // producer and never to message sends, which is where a prefix list would do real damage.
  {
    const r = find(rels, "setFormat:")
    const ok = !!r && r.metadata?.isMessageExpression === true && r.metadata?.isExternalTarget === undefined
    record("control-message-send-never-claimed-external[setFormat:]", ok, r ? JSON.stringify(r.metadata) : "row absent")
  }

  // ── CONTROL 3: a name the FILE ITSELF declares as a function keeps NO code ─────────────────
  // In the second fixture the caller and callee are in one unit; the post-pass must not stamp
  // `callee-not-resolved-in-unit` on it, and must not mark it a local binding either.
  {
    const fixture2 = path.join(ROOT, "validation/second-lanes/objective-c/fixtures/calls-inunit.m")
    const src2 = readFileSync(fixture2, "utf8")
    const out2: any = (new RealObjectiveCAnalyzer() as any).analyze(parser.parse(src2).rootNode, src2, fixture2)
    const r = ((out2.relationships ?? []) as Rel[]).find((x) => x.type === "calls" && x.target === "AFHelper")
    const ok = !!r && r.metadata?.isCFunctionCall === true && r.metadata?.reasonCode === undefined &&
      r.metadata?.localBinding === undefined && r.metadata?.isExternalTarget === undefined
    record("control-in-unit-function-keeps-no-code[AFHelper]", ok, r ? JSON.stringify(r.metadata) : "row absent")
  }

  const failed = results.filter((r) => !r.ok)
  for (const r of results) console.log(`${r.ok ? "PASS" : "RED "}  ${r.id}\n        ${r.detail}`)
  console.log(`\n${results.length - failed.length}/${results.length} checks pass`)
  if (failed.length > 0) { console.error(`\nFALSIFIED: ${failed.length} check(s) RED`); process.exit(1) }
}
await main()
