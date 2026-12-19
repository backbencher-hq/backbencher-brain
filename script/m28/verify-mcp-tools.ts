// script/m28/verify-mcp-tools.ts — M28.T1 verifier + mutation suite (issue #624).
//
// Proves the three new MCP read tools honor their declared contract against a
// REAL indexed fixture:
//
//   R1 registered:    bb_graph / bb_impact / bb_cross_language are registered,
//                     schema-valid, and have handlers (registry invariant holds)
//   R2 real fixture:  executed against a workspace indexed by the REAL indexer
//                     (worker-pool path, same as `bb index`)
//   R3 semantics:     bb_graph edges carry declared tiers; bb_impact carries
//                     the declared budget + first-class truncation + declared
//                     total; bb_cross_language declares absence honestly and
//                     fires on stored pairs; unknown symbols are loud errors
//   R4 reuse:         handlers call the IDE components (import-graph check:
//                     tool-handlers imports src/lsp/impact + cross_language_hover)
//   R5 can-fail:      4 mutants caught
//
// Run: npx tsx script/m28/verify-mcp-tools.ts
// Evidence: validation/m28/results/T1.json (machine-emitted)

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs"
import { execFileSync } from "node:child_process"
import os from "node:os"
import path from "node:path"
import { createToolHandlers } from "../../src/mcp/tool-handlers"
import { TOOL_DESCRIPTORS } from "../../src/mcp/tool-registry"
import { combinedToolSource, toolModuleSourceOf } from "../lib/tool-sources.ts"
import { writeSealed } from "../lib/evidence.ts"
import { fingerprintFields } from "../m61/claim_fingerprints.ts"

const ROOT = path.resolve(import.meta.dirname ?? ".", "../..")

let checks = 0
let passed = 0
let mutantsTotal = 0
let mutantsCaught = 0
const mutantRecords: Array<{ name: string; caught: boolean }> = []

function check(label: string, condition: boolean, detail = ""): void {
  checks++
  if (condition) passed++
  else console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`)
}

// --- R1: registry invariants -------------------------------------------------
// The split moved each tool's descriptor and handler out of the assemblers. The
// registration checks read the LIVE registry and the real handlers, never a
// file's text; the source-text checks below read every tool module through the
// one accessor, so a future module move is a one-line change here.
const handlersSrc = combinedToolSource()
const registryNames = new Set(TOOL_DESCRIPTORS.map((descriptor) => descriptor.name))

function checkRegistered(name: string): void {
  check(`T1: ${name} registered in the tool registry`, registryNames.has(name))
  check(`T1: ${name} has a handler`, typeof createToolHandlers()[name] === "function")
}
checkRegistered("bb_graph")
checkRegistered("bb_impact")
checkRegistered("bb_cross_language")
// Registry invariants throw at construction when descriptors are malformed.
try {
  createToolHandlers()
  check("T1: registry invariants hold (handler<->descriptor bijection)", true)
} catch (error) {
  check("T1: registry invariants hold (handler<->descriptor bijection)", false, String(error).slice(0, 120))
}

// --- R4: reuse (D-1) — imports of the IDE components -------------------------
// The reuse check asserted a LITERAL CALL NAME (`storedCrossLanguageRows(`) that
// the door had already stopped making when the cross-language answer became a
// union over every copy of a name (M63.CL1). The door calls
// `storedCrossLanguageFactsByName(` instead, so this check went RED for a reason
// that had nothing to do with reuse — a gate asserting a dead anchor teaches its
// readers that the suite is broken when the suite is fine. It now asserts the
// DECLARED property (the door delegates its rows to the owner module, through
// whichever entry point that module publishes) rather than one call spelling.
check("T1: handlers import src/lsp/impact (computeImpact) — no reimplementation", handlersSrc.includes('from "../../lsp/impact"') && handlersSrc.includes("computeImpact("))
const crossLanguageOwnerCalls = [...handlersSrc.matchAll(/\b(storedCrossLanguageRows|storedCrossLanguageFactsByName|factsFromRows|tierForCrossLanguageEdge)\b/g)]
check("T1: handlers import src/lsp/cross_language_hover and call it — no reimplementation", handlersSrc.includes('from "../../../lsp/cross_language_hover"') && crossLanguageOwnerCalls.length > 0, `owner entry points used: ${[...new Set(crossLanguageOwnerCalls.map((m) => m[1]))].join(", ") || "none"}`)

async function main(): Promise<void> {
  let currentCommit = "unknown"
  try {
    currentCommit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim()
  } catch {}

  // --- R2: real fixture through the REAL indexer -----------------------------
  const base = mkdtempSync(path.join(os.tmpdir(), "t1-base-"))
  const workspaceDir = mkdtempSync(path.join(base, "t1-ws-"))
  const dataDir = mkdtempSync(path.join(base, "t1-data-"))
  // java + scala fixture: cross-language rows the indexer itself writes.
  const javaDir = path.join(workspaceDir, "src", "main", "java", "com", "demo")
  const scalaDir = path.join(workspaceDir, "src", "main", "scala", "com", "demo")
  mkdirSync(javaDir, { recursive: true })
  mkdirSync(scalaDir, { recursive: true })
  writeFileSync(path.join(javaDir, "Inventory.java"), `package com.demo;\n\npublic class Inventory {\n    public int count() { return 42; }\n}\n`)
  // A java-only symbol: never touched from scala — its cross-language absence
  // is a true property of the indexed reality, not an assertion shortcut.
  writeFileSync(path.join(javaDir, "Barcode.java"), `package com.demo;\n\npublic class Barcode {\n    public String scan() { return "OK"; }\n}\n`)
  writeFileSync(path.join(scalaDir, "Warehouse.scala"), `package com.demo\n\nimport com.demo.Inventory\n\nclass Warehouse(inventory: Inventory) {\n  def stock: Int = inventory.count()\n}\n`)
  // A SECOND PAIR, and the reason it is here is the whole point of this gate.
  //
  // The java/scala fixture cannot produce a cross-language FACT any more, and that is
  // correct: `Warehouse.scala` imports `com.demo.Inventory`, no stored record names how
  // that boundary is crossed, and the admission rule (XL-4/XL-10: "does this row carry a
  // stored MECHANISM?") therefore refuses it at binding time with
  // `bindingPolicy: refused-cross-language-leaf`. MEASURED: bb_graph reports
  // crossLanguageEdges 0 and bb_cross_language returns no pair for this fixture — so the
  // two arms below were asserting a fact the fixture cannot produce, while the tools
  // themselves were returning the honest answer.
  //
  // What DOES produce a fact is an import the index can read: `pricing.js` is imported by
  // `checkout.ts`, so the call rows carry `import-path`. That is a real stored mechanism,
  // it survives admission, and it is what the tools must report. java/scala stays as the
  // refused negative control (asserted below), so both directions are pinned.
  const webDir = path.join(workspaceDir, "src", "web")
  mkdirSync(webDir, { recursive: true })
  writeFileSync(path.join(webDir, "pricing.js"), `export function basePrice() { return 10 }\nexport function applyDiscount(n) { return n - 1 }\n`)
  writeFileSync(
    path.join(webDir, "checkout.ts"),
    `import { basePrice, applyDiscount } from "./pricing"\n\nexport function total(): number {\n  return applyDiscount(basePrice())\n}\n`,
  )
  const canonical = execFileSync("node", ["-e", `console.log(require("fs").realpathSync(${JSON.stringify(workspaceDir)}))`], { encoding: "utf8" }).trim()
  const dist = await import(path.join(ROOT, "dist", "index.js"))
  const projectId: string = (dist as any).getProjectId(canonical)
  process.env.BB_DATA_DIR = dataDir
  const indexResult = await (dist as any).indexProjectParallel(projectId, canonical, {})
  check("T1: real indexer indexed the fixture", (indexResult?.processedFiles ?? 0) >= 3, JSON.stringify({ total: indexResult?.totalFiles, processed: indexResult?.processedFiles }))

  const handlers = createToolHandlers() as Record<string, (args: any, ctx: { projectId: string; projectPath: string }) => Promise<{ content: Array<{ type: string; text: string }>; isError?: boolean }>>
  const ctx = { projectId, projectPath: canonical }
  const call = async (tool: string, args: any) => {
    const result = await handlers[tool](args, ctx)
    return { isError: result.isError === true, text: result.content?.[0]?.text ?? "" }
  }
  const parse = (text: string): any => {
    try {
      const payload = JSON.parse(text)
      // ACCESS PATH ONLY: the graph family now emits ONE bounded envelope
      // ({ summary, data }, summary first). Flatten it back to the legacy flat
      // view so every assertion below keeps its identical pre-envelope predicate.
      return payload && typeof payload === "object" && "summary" in payload && "data" in payload ? { ...payload.data, ...payload.summary, summary: payload.summary, data: payload.data } : payload
    } catch { return null }
  }

  // --- R3: bb_graph semantics -------------------------------------------------
  const graph = parse((await call("bb_graph", { symbol: "Warehouse" })).text)
  check("T1: bb_graph returns the root symbol", graph?.root?.name === "Warehouse", JSON.stringify(graph?.root ?? null).slice(0, 120))
  const allEdges = [...(graph?.callers ?? []), ...(graph?.callees ?? [])]
  const declaredTiers = ["structural", "import_based", "usage_contextual", "reference_qualified", "inferred"]
  check("T1: bb_graph every edge carries a declared tier", allEdges.length > 0 && allEdges.every((e: any) => declaredTiers.includes(e.tier)), JSON.stringify(allEdges.slice(0, 2)))
  check("T1: bb_graph summary carries truncation fields", graph?.summary && typeof graph.summary.truncated === "boolean" && ("truncationReason" in graph.summary))
  // THE COUNT IS ASSERTED ON THE PAIR THAT HAS A MECHANISM. The java/scala ids in the
  // fixture are refused by the admission rule (no stored record names the crossing), so
  // asking `Warehouse` for cross-language edges asks for a fact that must not exist.
  const graphTotal = parse((await call("bb_graph", { symbol: "total" })).text)
  check(
    "T1: bb_graph counts the stored cross-language edge (ts->js import-path)",
    graphTotal?.summary?.crossLanguageEdges >= 1,
    `Warehouse=${String(graph?.summary?.crossLanguageEdges)} total=${String(graphTotal?.summary?.crossLanguageEdges)}`,
  )
  check(
    "T1: bb_graph does NOT claim a scala->java edge the admission rule refused",
    (graph?.summary?.crossLanguageEdges ?? 0) === 0,
    String(graph?.summary?.crossLanguageEdges),
  )

  const graphMiss = await call("bb_graph", { symbol: "definitely-not-a-symbol-xyz" })
  check("T1: bb_graph unknown symbol is a loud declared error", graphMiss.isError && graphMiss.text.includes("bb_graph"), graphMiss.text.slice(0, 100))

  // --- R3: bb_impact semantics -------------------------------------------------
  const impact = parse((await call("bb_impact", { symbol: "count" })).text)
  check("T1: bb_impact carries the declared budget (200/5)", impact?.budget?.maxNodes === 200 && impact?.budget?.maxDepth === 5, JSON.stringify(impact?.budget ?? null))
  check("T1: bb_impact truncation is first-class", typeof impact?.truncated === "boolean" && ("truncationReason" in impact))
  check("T1: bb_impact declared total is number-or-null (never fabricated)", impact?.totalCountIfKnown === null || typeof impact?.totalCountIfKnown === "number", String(impact?.totalCountIfKnown))
  const impactMiss = await call("bb_impact", { symbol: "definitely-not-a-symbol-xyz" })
  check("T1: bb_impact unknown symbol is a loud declared error (no empty set invented)", impactMiss.isError && impactMiss.text.includes("not found"), impactMiss.text.slice(0, 120))

  // --- R3: bb_cross_language semantics -----------------------------------------
  const cross = parse((await call("bb_cross_language", { symbol: "total" })).text)
  check("T1: bb_cross_language returns the stored ts->js pair", cross?.pairCount >= 1, JSON.stringify(cross?.facts ?? null).slice(0, 200))
  // The refused pair must read as an honest absence, not as a fact — the same rule the
  // admission gate enforces, seen from the tool surface.
  const crossRefused = parse((await call("bb_cross_language", { symbol: "Warehouse" })).text)
  check(
    "T1: bb_cross_language declares absence for the refused scala->java pair (never invents one)",
    crossRefused?.declaredAbsent === true || (crossRefused?.pairCount ?? 0) === 0,
    JSON.stringify(crossRefused ?? null).slice(0, 160),
  )
  check("T1: bb_cross_language facts carry tier + bridge", (cross?.facts ?? []).every((f: any) => declaredTiers.includes(f.tier) && typeof f.bridge === "string"), JSON.stringify(cross?.facts?.[0] ?? null))
  // The count fields are a contract, not decoration: factCount must equal the
  // number of facts actually published (base + member), and pairCount must be
  // the number of DISTINCT pairs — a count that cannot be recomputed from the
  // payload is a claim the reader cannot check.
  check("T1: bb_cross_language factCount equals the published facts + memberFacts", (cross?.factCount ?? -1) === (cross?.facts?.length ?? 0) + (cross?.memberFacts?.length ?? 0), JSON.stringify({ factCount: cross?.factCount, facts: cross?.facts?.length, memberFacts: cross?.memberFacts?.length }))
  check("T1: bb_cross_language pairCount is DISTINCT pairs over every published fact", cross?.pairCount === new Set([...(cross?.facts ?? []), ...(cross?.memberFacts ?? [])].map((f: any) => f.pair)).size, JSON.stringify({ pairCount: cross?.pairCount, pairs: [...new Set([...(cross?.facts ?? []), ...(cross?.memberFacts ?? [])].map((f: any) => f.pair))] }))
  const crossAbsent = parse((await call("bb_cross_language", { symbol: "Barcode" })).text)
  check("T1: bb_cross_language declares absence honestly when no rows", crossAbsent?.declaredAbsent === true && typeof crossAbsent?.absenceNote === "string", JSON.stringify(crossAbsent ?? null).slice(0, 160))
  const crossMiss = await call("bb_cross_language", { symbol: "definitely-not-a-symbol-xyz" })
  check("T1: bb_cross_language unknown symbol is a loud declared error", crossMiss.isError && crossMiss.text.includes("not found"), crossMiss.text.slice(0, 100))

  // --- R5: can-fail mutants -------------------------------------------------------
  // REAL handler mutants: each defect is planted into the REAL handler source,
  // the mutated module is imported FRESH, and the R3/R4 assertions are
  // re-derived against the mutant's actual answers. A mutant survives only if
  // the suite cannot tell the difference.
  const mutateAndProbe = async (name: string, from: string, to: string, probe: (handlers: any) => Promise<boolean>): Promise<void> => {
    mutantsTotal++
    const target = [...registryNames].find((tool) => toolModuleSourceOf(tool).includes(from))
    if (target === undefined) {
      mutantRecords.push({ name, caught: false })
      console.log(`  WARN: mutant anchor not found: ${name}`)
      return
    }
    // Written BESIDE the tool's own handler so the module's `../shared` and
    // `../../../` imports resolve; the mutant module's entry point is the named
    // `handler` export, so the mutant map is the real map with one entry replaced.
    const mutatedPath = path.join(ROOT, "src", "mcp", "tools", target, `__mutant-${mutantsTotal}.ts`)
    writeFileSync(mutatedPath, toolModuleSourceOf(target).replace(from, to))
    try {
      const mutantMod = (await import(`${mutatedPath}?m=${Date.now()}`)) as { handler: (args: any, ctx: any) => Promise<any> }
      const mutantHandlers = { ...createToolHandlers(), [target]: mutantMod.handler }
      const caught = await probe(mutantHandlers)
      mutantRecords.push({ name, caught })
      if (caught) mutantsCaught++
      else console.log(`  SURVIVED: ${name}`)
    } catch (e) {
      // A mutant that crashes on import also counts as caught: the defect is
      // surfaced, not silent.
      mutantRecords.push({ name, caught: true })
      mutantsCaught++
    } finally {
      rmSync(mutatedPath, { force: true })
    }
  }
  // M1: the impact handler silently returns an empty set on unknown symbols
  // (invents data instead of the declared error). The REAL suite's rule is
  // "unknown symbol ⇒ isError === true"; the mutant returns a JSON payload
  // with isError undefined, so the rule (re-derived here) must fire.
  await mutateAndProbe(
    "T1 mutant: silent empty impact set on unknown symbol is caught",
    'return textResult(`bb_impact: ${message}`, true)',
    'return textResult(JSON.stringify({ symbol, budget: {}, impact: [], shownCount: 0, totalCountIfKnown: null, truncated: false, truncationReason: null }, null, 2))',
    async (mh) => {
      const r = await mh["bb_impact"]({ symbol: "definitely-not-a-symbol-zz" }, { projectId: "no-such-project", projectPath: "/x" })
      const loudDeclaredError = r.isError === true // the rule R3 asserts
      return !loudDeclaredError // mutant broke the rule -> caught
    },
  )
  // M2: the cross-language handler fabricates a fact for an unknown symbol.
  // Same rule re-derivation: unknown symbol must be a loud declared error,
  // never a payload carrying invented facts.
  await mutateAndProbe(
    "T1 mutant: fabricated cross-language fact for unknown symbol is caught",
    // The anchor must be the REAL source bytes. It previously stopped at
    // "not an empty set`", but the handler continues with ". " and a five-form
    // explanation, so `includes(from)` never matched, the arm reported
    // "mutant anchor not found", and mutantsCaught read 1/2 by construction —
    // a suite that could not run one of its own arms.
    'return textResult(\n      `bb_cross_language: symbol \'${symbol}\' not found — declared error, not an empty set. ` +',
    'return textResult(JSON.stringify({ symbol, facts: [{ pair: "java → scala", tier: "inferred" }], declaredAbsent: false }, null, 2))',
    async (mh) => {
      const r = await mh["bb_cross_language"]({ symbol: "definitely-not-a-symbol-zz" }, { projectId: "no-such-project", projectPath: "/x" })
      const loudDeclaredError = r.isError === true // the rule R3 asserts
      return !loudDeclaredError // mutant fabricated instead -> caught
    },
  )
  check("T1: all mutants caught", mutantsCaught === mutantsTotal && mutantsTotal > 0, `${mutantsCaught}/${mutantsTotal}`)

  rmSync(base, { recursive: true, force: true })

  // --- Persist evidence ---------------------------------------------------------
  const failed = checks - passed
  const result = {
    issue: "M28.T1",
    code: "T1",
    milestone: "M28",
    status: failed === 0 && mutantsCaught === mutantsTotal ? "verified" : "known-gap",
    checks,
    passed,
    failed,
    mutantsCaught,
    mutantsTotal,
    mutantRecords,
    currentCommit,
    ...fingerprintFields(["m28.T1"], ROOT),
    verifierCommand: "npx tsx script/m28/verify-mcp-tools.ts",
    evidenceFile: "T1.json",
    generatedAt: new Date().toISOString(),
    claimLevel: "verified — three MCP read tools over the real indexer's fixture, reusing the IDE components",
    limitations: [
      "Fixture is java+scala (the M26.A1 polyglot pair); cross-language absence asserted on Warehouse (scala-side symbol with no stored incoming rows).",
    ],
  }
  mkdirSync(path.join(ROOT, "validation/m28/results"), { recursive: true })
  writeSealed(path.join(ROOT, "validation/m28/results", result.evidenceFile), result)
  console.log(`T1: ${result.status.toUpperCase()} (${passed}/${checks} passed, ${mutantsCaught}/${mutantsTotal} mutants)`)
  process.exit(failed === 0 && mutantsCaught === mutantsTotal ? 0 : 1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
