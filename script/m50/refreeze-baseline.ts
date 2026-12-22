// script/m50/refreeze-baseline.ts — M50.A5 (#768)
//
// `docs/data/m10-baseline.json` is the M10.01 frozen contract. It had rotted
// against the live registry (11 tools frozen vs 16 registered; bb_search's
// property list predated the M43 `refresh` option), which made two gates in the
// verify chain RED at HEAD — `verify-contract-diff.ts` (13 failures) and
// `verify-tool-registry.ts` (1 failure). A red gate that everyone ignores is
// worse than no gate: it hides the next real regression.
//
// This script RE-FREEZES only the mechanically-derived parts of the baseline
// from the live registry, and records why in `postBaselineRepairs`. Everything
// that is a human decision (schemaVersion, milestone/issue identity, library
// exports, legacy inventory, verification notes, CLI option contracts) is left
// byte-for-byte untouched.
//
// Usage:
//   npx tsx script/m50/refreeze-baseline.ts --check   # report drift, write nothing
//   npx tsx script/m50/refreeze-baseline.ts --write   # re-freeze (review the diff)

import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { PUBLIC_TOOL_DESCRIPTORS } from "../../src/mcp/tool-registry"

const ROOT = path.resolve(import.meta.dirname ?? ".", "../..")
const BASELINE = path.join(ROOT, "docs/data/m10-baseline.json")
const CLI = path.join(ROOT, "src/cli/index.ts")

const mode = process.argv.includes("--write") ? "write" : "check"
// --baseline <path> lets the A5 gate run this comparator against a deliberately
// degraded COPY (falsifiability: the drift test must be able to fail) without
// touching the frozen file.
const baselineArg = process.argv.indexOf("--baseline")
const BASELINE_PATH = baselineArg >= 0 && process.argv[baselineArg + 1] ? path.resolve(process.argv[baselineArg + 1]) : BASELINE
const baseline = JSON.parse(readFileSync(BASELINE_PATH, "utf8")) as any
const cliSource = readFileSync(CLI, "utf8")
// THE PACKAGE VERSION IS A MECHANICAL FACT ABOUT THIS TREE, and it was the ONE frozen field
// this tool did not re-cut. The header lists what counts as a HUMAN decision and is deliberately
// left untouched — schemaVersion, milestone/issue identity, library exports, legacy inventory,
// verification notes, CLI option contracts — and `packageVersion` is in none of them: it is
// whatever `package.json` says.
//
// MEASURED COST OF THE OMISSION: `docs/data/m10-baseline.json` froze 0.1.0 at efff216c1, where
// package.json was also 0.1.0. The release commit a2e792410 (2026-11-29, "0.2.4 — the analyzer
// lanes at boom") moved package.json to 0.2.4 and the baseline stayed at 0.1.0, so
// `verify-m10-baseline` has carried `FAIL: package version matches baseline` ever since — a red
// check in the verify chain that no re-freeze could clear, because every cut skipped this field.
const packageJson = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")) as { version?: string }

const descriptors: Record<string, unknown> = {}
for (const d of PUBLIC_TOOL_DESCRIPTORS) {
  descriptors[d.name] = {
    mutability: d.mutability,
    requiresIndex: d.requiresIndex,
    modes: [...d.modes],
    required: [...(d.inputSchema.required ?? [])],
    properties: Object.keys(d.inputSchema.properties),
    defaults: d.documentation.defaults,
  }
}

const cliCommands = (cliSource.match(/\.command\("([a-z-]+)"\)/g) ?? [])
  .map((m) => m.slice('.command("'.length, -2))
  .filter((c, i, all) => all.indexOf(c) === i)

const next = JSON.parse(JSON.stringify(baseline))
// Re-cut from package.json, the same way toolNames is re-cut from the registry.
if (typeof packageJson.version === "string" && packageJson.version.length > 0) next.packageVersion = packageJson.version
next.runtimeMcp.toolNames = PUBLIC_TOOL_DESCRIPTORS.map((d) => d.name)
next.runtimeMcp.descriptors = descriptors
next.cli.commands = [...new Set([...cliCommands, "--version"])]
next.runtimeMcp.postBaselineRepairs = {
  ...(baseline.runtimeMcp.postBaselineRepairs ?? {}),
  "M50.A5 re-freeze (#768)":
    "re-froze toolNames/descriptors/commands from the live registry so verify-contract-diff + verify-m10-baseline compare against the real surface (M28 graph/impact/cross-language/annotate tools and the M43 bb_search `refresh` option were missing)",
  // The M50.A5 cut refreshed toolNAMES and COMMANDS but left each descriptor's
  // property/default list where M9/M10 had left it, so the two frozen-baseline
  // gates were RED again at HEAD: verify-m10-baseline (14 failures) and
  // verify-contract-diff (12). A re-freeze is the mechanism this file uses for
  // that (M50.A5 above, M35.E1 before it) — the entries below name what moved so
  // the cut is auditable rather than a silent "live == live".
  "packageVersion re-cut": "the frozen `packageVersion` is now re-cut from package.json on every re-freeze, beside toolNames/descriptors/commands. It had frozen 0.1.0 and stopped tracking the release line at 0.2.4 (a2e792410), leaving `verify-m10-baseline`'s `package version matches baseline` red in a way no cut could clear.",
  "M71 audit re-freeze":
    "re-cut every descriptor's properties/defaults/modes from the live registry. Growth since the M50.A5 cut: bb_health paths+checkUnindexed (788647abc, M64), bb_visualize symbolKinds/excludePatterns/includeTests+view+layout (M48/M13.44/codemap+class+regions), bb_migrate paths+symbolIds (16d789d78), bb_doc refresh, bb_impact refresh+relationshipTypes, bb_graph relationshipTypes/edgeLimit/maxEdges/timeBudgetMs (7aec61416)/direction/includeCrossLanguage plus the `direction` default, bb_cross_language limit plus its default, bb_annotations includeNameLevel+path (fb2c4b715), bb_patterns' confidenceThreshold default 0.6 -> 0, and bb_edit's overwrite/edits/files plus the `batch` mode (M13.E13/M71.D9). The CLI `search` contract is a human decision and stays hand-maintained: `[query]` is optional now (--symbol-name/--file-path may stand in) and the action refuses a search that supplies neither, so its frozen `required` is empty and that refusal is asserted behaviorally in script/m40/verify-a7-cli-parity.ts.",
}

const before = JSON.stringify(baseline, null, 2)
const after = JSON.stringify(next, null, 2)
const drifted = before !== after

console.log(`baseline re-freeze (${mode})`)
console.log(`  frozen tools: ${baseline.runtimeMcp.toolNames.length} -> ${next.runtimeMcp.toolNames.length}`)
console.log(`  frozen descriptors: ${Object.keys(baseline.runtimeMcp.descriptors).length} -> ${Object.keys(descriptors).length}`)
console.log(`  frozen CLI commands: ${baseline.cli.commands.length} -> ${next.cli.commands.length}`)
console.log(`  drift: ${drifted ? "YES" : "no"}`)

if (mode === "write") {
  if (!drifted) {
    console.log("nothing to write")
  } else {
    writeFileSync(BASELINE_PATH, after + "\n")
    console.log(`wrote ${BASELINE_PATH}`)
  }
} else if (drifted) {
  const beforeNames = baseline.runtimeMcp.toolNames as string[]
  const added = next.runtimeMcp.toolNames.filter((n: string) => !beforeNames.includes(n))
  if (added.length) console.log(`  tools missing from the frozen baseline: ${added.join(", ")}`)
  process.exit(1)
}
