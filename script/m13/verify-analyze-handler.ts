// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the contract-parity gate for bb_analyze: the descriptor,
//   the validation layer and the handler must agree about modes, parameters,
//   defaults, mutability and aliases.
// WHICH TOOL IT SERVES — bb_analyze (read, requiresIndex, 11 modes).
// WHY IT IS SHAPED THIS WAY — the previous version asserted that a SUBSTRING of
//   src/mcp/tool-handlers.ts contained each mode name. When the per-tool split
//   moved the handler to src/mcp/tools/bb_analyze/handler.ts it went red for the
//   file move, not for a contract change (the substring was in a file that no
//   longer held the handler). This version reads the executable contract
//   (descriptor + validation table) and asks the HANDLER REGISTRY whether the
//   tool is answerable, which is the property the tool actually promises.
// WHERE ITS EVIDENCE LIVES — validation/m13/results/an2.json.
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/mcp/tools/bb_analyze/{descriptor,
//   handler}.ts, src/mcp/tool-validation.ts, src/mcp/tool-registry.ts.
// CONTRACTS IT MUST NOT BREAK — a green run must mean: descriptor schema,
//   validation behaviour and handler dispatch describe one contract.
// ─────────────────────────────────────────────────────────────────────────────

import { ANALYZE_MODES, RETIRED_MODES } from "../../src/mcp/tools/bb_analyze/contract"
import { Harness } from "./harness"
import { PUBLIC_TOOL_DESCRIPTORS } from "../../src/mcp/tool-registry"
import { validateToolArguments, PARAMETER_ALIASES } from "../../src/mcp/tool-validation"

const harness = new Harness({
  issue: "M13.52",
  code: "An2",
  tool: "bb_analyze",
  title: "bb_analyze: descriptor, validation layer and handler describe one contract",
  layers: ["unit"],
  decisions: { parity: "assert the executable contract, not a source substring" },
  limitations: ["Dispatch behaviour is exercised by An1 (verify-analyze-modes); this gate is the contract layer."],
})

// DERIVED, NOT TRANSCRIBED (ANLZ-001's lesson, in the gate this time).
// This gate hardcoded the ELEVEN modes and SEVEN parameters of the pre-ANLZ-016
// contract. When that commit cut the tool to seven modes and removed `maxDepth`
// and `file`, six assertions here became unsatisfiable by correct code and the
// gate failed for two days while its committed evidence still said `verified`.
// A literal in a gate goes stale the moment the contract changes, which is the
// exact defect the tool's own contract.ts exists to kill — so the gate now READS
// the contract instead of restating it.
const MODES: readonly string[] = ANALYZE_MODES
const descriptor = PUBLIC_TOOL_DESCRIPTORS.find((tool) => tool.name === "bb_analyze")

harness.check("bb_analyze is registered as a public tool", !!descriptor, descriptor ? "found" : "missing")
if (descriptor) {
  harness.check("mutability is read", descriptor.mutability === "read", descriptor.mutability)
  harness.check("requiresIndex is true", descriptor.requiresIndex === true, String(descriptor.requiresIndex))
  harness.check("modes are exactly the ones the handler implements", descriptor.modes.length === MODES.length && MODES.every((mode) => descriptor.modes.includes(mode)), descriptor.modes.join(","))
  // ANLZ-016 left freshnessModes covering the SURVIVING modes only; the retired
  // four carry no freshness block because they never answer.
  harness.check("freshnessModes cover every mode", (descriptor.freshnessModes ?? []).length === MODES.length && MODES.every((mode) => (descriptor.freshnessModes ?? []).includes(mode)), (descriptor.freshnessModes ?? []).join(","))
  const schema = descriptor.inputSchema
  harness.check("required is exactly [mode]", JSON.stringify(schema.required) === JSON.stringify(["mode"]), JSON.stringify(schema.required))
  const props = Object.keys(schema.properties ?? {}).sort()
  // ANLZ-002/015 added maxDepth, file and includeTests, each REFUSED BY NAME on the modes
  // that do not take it. This assertion used to hardcode the pre-fix four, so a lane that
  // legitimately widened the schema left it RED — a gate asserting a stale literal instead
  // of the contract. The contract is: these seven are the whole set, required stays [mode],
  // and every non-mode parameter is documented as refused-by-name somewhere in its text.
  // ANLZ-016 removed `maxDepth` and `file` WITH the four modes that were the only
  // ones taking them. Leaving them in this list would assert a schema that no
  // longer exists; the surviving contract is the five parameters below.
  const EXPECTED_PARAMS = ["filePath", "includeTests", "limit", "mode", "target"]
  harness.check(
    "parameters are exactly the declared set",
    JSON.stringify(props) === JSON.stringify(EXPECTED_PARAMS),
    `got ${props.join(",")} expected ${EXPECTED_PARAMS.join(",")}`,
  )
  // The RETIRED parameters must be GONE, not merely undocumented — asserting the
  // absence is what makes the removal a fact this gate can see.
  harness.check(
    "retired parameters maxDepth/file are absent from the schema",
    !props.includes("maxDepth") && !props.includes("file"),
    props.join(","),
  )
  harness.check(
    "every non-mode parameter is refused by name on the modes that do not take it",
    ["filePath", "includeTests", "limit", "target"].every((k) =>
      /refus/i.test(String((schema.properties as any)?.[k]?.description ?? "")),
    ),
    ["filePath", "includeTests", "limit", "target"]
      .filter((k) => !/refus/i.test(String((schema.properties as any)?.[k]?.description ?? "")))
      .join(","),
  )
  const modeEnum = (schema.properties?.mode as any)?.enum ?? []
  harness.check("mode enum equals the registered modes", modeEnum.length === MODES.length && MODES.every((mode) => modeEnum.includes(mode)), modeEnum.join(","))
  // The retired modes must NOT be advertised in the enum either — a mode the
  // schema offers and the handler refuses is the "advertised and refused" defect.
  harness.check(
    "mode enum advertises no retired mode",
    Object.keys(RETIRED_MODES).every((mode) => !modeEnum.includes(mode)),
    modeEnum.join(","),
  )
  harness.check("limit is declared as a number", (schema.properties?.limit as any)?.type === "number", String((schema.properties?.limit as any)?.type))
  const defaults: any = descriptor.documentation.defaults
  // The graph-mode defaults ("25 edges per direction") went with the graph modes;
  // the surviving page defaults are 20 files / 50 entries / 50 files.
  harness.check("descriptor defaults name the real per-mode defaults", typeof defaults?.limit === "string" && defaults.limit.includes("20") && defaults.limit.includes("50"), JSON.stringify(defaults))
  harness.check("validation layer accepts the aliases the descriptor documents", ["symbol", "symbolName", "query"].every((alias) => alias in (PARAMETER_ALIASES["bb_analyze"] ?? {})), JSON.stringify(PARAMETER_ALIASES["bb_analyze"]))
}

// Descriptor <- validation agreement, exercised rather than asserted from text.
const probe = (args: unknown): string => {
  try { validateToolArguments(descriptor!, args as Record<string, unknown>); return "accepted" } catch (e: any) { return e?.message ?? String(e) }
}
harness.check("validation requires mode", /missing required option: mode/.test(probe({})), probe({}))
harness.check("validation rejects an unknown option", /unknown or irrelevant options/.test(probe({ mode: "stats", verbose: 1 })), probe({ mode: "stats", verbose: 1 }))
harness.check("validation rejects an unknown mode", /mode must be one of/.test(probe({ mode: "coupling" })), probe({ mode: "coupling" }))
// ANLZ-016: the alias legs must drive a SURVIVING target-taking mode. They used
// `callers`, so both arms were comparing two identical RETIREMENT refusals and
// the "forgives symbol=" check passed only because "accepted" was not in the
// refusal text — a vacuous green on a mode that no longer exists.
harness.check("validation forgives symbol= as target", probe({ mode: "test_impact", symbol: "leaf" }) === "accepted", probe({ mode: "test_impact", symbol: "leaf" }))
harness.check("validation rejects conflicting alias and canonical", !/accepted/.test(probe({ mode: "test_impact", target: "a", symbol: "b" })), probe({ mode: "test_impact", target: "a", symbol: "b" }))
// A retired mode must be refused AT THE VALIDATION BOUNDARY too, not only by the
// handler's own guard — otherwise a host that validates loosely would pass it on.
// The boundary throws the DECLARED RETIREMENT text (descriptor.retiredModes), not
// the generic "mode must be one of": the point is to teach a caller where the
// question moved, so asserting the generic enum message would demand the
// unhelpful form the contract deliberately replaced.
const retiredProbe = probe({ mode: "callers", target: "mid" })
// The refusal is a teaching message, not campaign bookkeeping: it states the boundary
// ("is not a mode of this tool"), names the sibling door, and carries no internal
// tracker id. An earlier assertion required the word "RETIRED", which was removed from
// user-facing text when the campaign ids were taken out of the runtime strings.
harness.check(
  "validation refuses a retired mode at the boundary",
  /is not a mode of this tool/.test(retiredProbe) && /bb_graph/.test(retiredProbe) && !/ANLZ-016|RETIRED/.test(retiredProbe),
  retiredProbe.slice(0, 160),
)
// ...and it must NOT be the bare enum refusal, which would mean the helpful
// pointer regressed to "mode must be one of: …".
harness.check("the retired-mode refusal names the sibling, not the bare enum", !/mode must be one of/.test(retiredProbe), retiredProbe.slice(0, 120))

// The handler registry must answer for this tool, and its entry must be this
// tool's own — a missing or borrowed handler is what this row exists for.
const handlers = await import("../../src/mcp/tool-handlers").then((m) => m.createToolHandlers())
harness.check("handler registry answers bb_analyze", typeof handlers["bb_analyze"] === "function", typeof handlers["bb_analyze"])
harness.negative("handler is not shared with another tool name", handlers["bb_analyze"] !== handlers["bb_graph"], "distinct function")

harness.emit()
