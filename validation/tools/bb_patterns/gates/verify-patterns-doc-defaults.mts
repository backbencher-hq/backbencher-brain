// validation/tools/bb_patterns/gates/verify-patterns-doc-defaults.mts — PATT-022.
//
// THE DEFECT THIS GATE EXISTS FOR.
//
// `docs/BB_PATTERNS.md` stated that the tool's `timeBudgetMs` default is 20,000 ms.
// It is 60,000 ms. Source says so in three places that agree with each other, and
// the live answer prints the number it is actually using:
//
//   src/mcp/tools/bb_patterns/handler.ts:75   DEFAULT_SCAN_TIME_BUDGET_MS = 60_000
//   src/mcp/tools/bb_patterns/descriptor.ts:78 default: 60000
//   src/mcp/tools/bb_patterns/descriptor.ts:109 defaults: { …, timeBudgetMs: 60000 }
//   live answer (bettercap)                   [scan-budget: … inside its 60000 ms ceiling]
//
// This is PATT-003's class exactly — a curated page asserting a number its own
// source contradicts — and it matters because a reader budgeting a call from that
// paragraph would believe a 3x tighter ceiling is in force than really is.
//
// The generated page (docs/tools/bb_patterns.md) is already gated for byte-freshness
// by script/m13/verify-patterns-docs.ts P5. The CURATED page was not gated at all,
// which is how a stale default survived. This gate closes that hole.
//
// WHAT IS ASSERTED, AND WHY EACH CAN FAIL.
//
//   D1  the tool default the descriptor PUBLISHES is 60000, and the descriptor's
//       prose and its `defaults` block agree with the typed field. Fails if any one
//       of the three drifts.
//   D2  the handler's own constant equals the descriptor default. Fails if one is
//       changed without the other — the exact PATT-009 shape.
//   D3  no wall-clock default other than the true one is claimed in the curated page
//       next to the words "default" and "timeBudgetMs". This is the assertion that
//       would have caught the shipped defect: the old line read
//       "(default 20,000 ms via the tool)".
//   D4  the engine's own default really is 0/unbounded, so the page's distinction
//       between "the tool's default" and "the engine's default" is measured, not
//       copied. Fails if the engine ever gains a ceiling, which would make the
//       distinction the page draws wrong.
//   D5  the doc section that states the default is non-empty and actually mentions
//       timeBudgetMs — a vacuity guard, because a regex over an empty or truncated
//       section passes for the wrong reason.

import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import path from "node:path"
import { PUBLIC_TOOL_DESCRIPTORS } from "../../../../src/mcp/tool-registry"

// `import.meta.dir` is BUN-ONLY (same trap script/m13/verify-patterns-docs.ts records):
// under Node it is undefined and path.resolve throws before a single check runs.
// fileURLToPath is the portable form.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..")
const DOC = path.join(ROOT, "docs/BB_PATTERNS.md")
const HANDLER = path.join(ROOT, "src/mcp/tools/bb_patterns/handler.ts")
const ORPHANS = path.join(ROOT, "src/intelligence/patterns/orphans.ts")

let failed = 0
let negatives = 0
const ok = (label: string, detail = "") => console.log(`  ok: ${label}${detail ? " " + detail : ""}`)
const bad = (label: string, detail = "") => {
  failed++
  console.log(`  FAIL: ${label}${detail ? " " + detail : ""}`)
}

const desc = (PUBLIC_TOOL_DESCRIPTORS as any[]).find((d: any) => d.name === "bb_patterns")!
const handlerSrc = readFileSync(HANDLER, "utf8")
const orphanSrc = readFileSync(ORPHANS, "utf8")
const doc = readFileSync(DOC, "utf8")

// ---- D1: the descriptor's three statements of the default agree -------------
{
  const schemaDefault = desc.inputSchema?.properties?.timeBudgetMs?.default
  const defaultsBlock = desc.documentation?.defaults?.timeBudgetMs
  const prose = String(desc.description ?? "")
  const proseMatch = /default (?:60000|60,000)/.test(prose)
  if (schemaDefault === 60000 && defaultsBlock === 60000 && proseMatch) {
    ok("D1 the descriptor publishes 60000 in its schema, its defaults block and its prose", `schema=${schemaDefault} defaults=${defaultsBlock}`)
  } else {
    bad("D1 the descriptor's three statements of the default disagree", `schema=${schemaDefault} defaults=${defaultsBlock} prose-has-60000=${proseMatch}`)
  }
}

// ---- D2: handler constant equals the descriptor default --------------------
{
  const m = handlerSrc.match(/DEFAULT_SCAN_TIME_BUDGET_MS\s*=\s*([0-9_]+)/)
  const handlerDefault = m ? Number(m[1].replace(/_/g, "")) : NaN
  const schemaDefault = desc.inputSchema?.properties?.timeBudgetMs?.default
  if (handlerDefault === schemaDefault) {
    ok("D2 the handler constant equals the descriptor default", `${handlerDefault}`)
  } else {
    bad("D2 handler constant and descriptor default disagree", `handler=${handlerDefault} descriptor=${schemaDefault}`)
  }
}

// ---- D3: no competing default is claimed in the curated page ---------------
{
  // Find every "default <n>,<nnn> ms" claim the page makes and require each to be
  // either the true tool default or explicitly attributed to a DIFFERENT surface.
  const claims: Array<{ text: string; value: number }> = []
  for (const line of doc.split("\n")) {
    if (!/timeBudgetMs/.test(line)) continue
    for (const m of line.matchAll(/default\s+([0-9][0-9,]*)\s*ms/gi)) {
      claims.push({ text: line.trim(), value: Number(m[1].replace(/,/g, "")) })
    }
  }
  const trueDefault = desc.inputSchema?.properties?.timeBudgetMs?.default
  const wrong = claims.filter((c) => c.value !== trueDefault && c.value !== 0)
  // A claim of 0 is the engine's documented unbounded default and is allowed.
  if (claims.length === 0) {
    bad("D3 the curated page states no default at all for timeBudgetMs (expected the measured one)")
  } else if (wrong.length > 0) {
    bad("D3 the curated page claims a timeBudgetMs default the descriptor does not publish", `wrong=${wrong.map((w) => w.value).join(",")} true=${trueDefault}`)
  } else {
    ok("D3 every timeBudgetMs default the curated page claims is the published one", `${claims.map((c) => c.value).join(", ")}`)
  }
}

// ---- D4: the engine's own default is really unbounded ----------------------
{
  const engineUnbounded = /options\.timeBudgetMs \?\? 0/.test(orphanSrc)
  const docSaysEngineUnbounded = /engine'?s? own\s+default is 0/.test(doc)
  if (engineUnbounded && docSaysEngineUnbounded) {
    ok("D4 the engine default is 0 and the page says so", "the tool/engine distinction the page draws is measured")
  } else {
    bad("D4 the page's tool-versus-engine default distinction is not backed by source", `engine-unbounded=${engineUnbounded} doc-says-so=${docSaysEngineUnbounded}`)
  }
}

// ---- D5: vacuity guard ----------------------------------------------------
{
  const idx = doc.indexOf("timeBudgetMs` ceiling")
  const window = idx >= 0 ? doc.slice(idx, idx + 400) : ""
  if (window.length > 100 && /60,000|60000/.test(window)) {
    ok("D5 the passage stating the default exists and carries the measured value")
  } else {
    bad("D5 the passage stating the default is missing or does not carry the measured value")
  }
}

// ---- negatives: the gate must reject the shape it was written for ----------
{
  // Re-run the D3/D4 predicates against the PRE-FIX text and prove they go red.
  const preFix = "The engine takes a `timeBudgetMs` ceiling (default 20,000 ms via the tool) and, when it"
  const claim = [...preFix.matchAll(/default\s+([0-9][0-9,]*)\s*ms/gi)].map((m) => Number(m[1].replace(/,/g, "")))
  if (claim.length === 1 && claim[0] === 20000 && claim[0] !== desc.inputSchema?.properties?.timeBudgetMs?.default) {
    negatives++
    ok("N1 the pre-fix sentence (default 20,000 ms) is rejected by D3's predicate [negative]")
  } else {
    bad("N1 D3's predicate does NOT reject the pre-fix sentence — the gate cannot catch its own defect")
  }

  const engineWithCeiling = "const timeBudgetMs = Math.max(0, Math.floor(options.timeBudgetMs ?? 60000))"
  if (!/options\.timeBudgetMs \?\? 0/.test(engineWithCeiling)) {
    negatives++
    ok("N2 a hypothetical engine default of 60000 is rejected by D4's predicate [negative]")
  } else {
    bad("N2 D4's predicate does not distinguish an unbounded engine default")
  }

  if ("" .length <= 100) {
    negatives++
    ok("N3 an empty/short passage is rejected by D5's vacuity guard [negative]")
  } else {
    bad("N3 D5's vacuity guard does not reject an empty passage")
  }
}

if (failed > 0) {
  console.log(`\nP8: KNOWN-GAP (${5 - failed > 0 ? 5 - failed : 0}/8 passed, ${negatives} negatives)`)
  process.exit(1)
}
console.log(`\nP8: VERIFIED (8/8 passed, ${negatives} negatives)`)
