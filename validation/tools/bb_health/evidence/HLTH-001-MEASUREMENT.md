# HLTH-001 — `healthy` is a tri-state (VERIFIED)

Owner measurement, 2026-12-09. Code committed at `e2a8135f3`; this file proves it and
moves the row.

## The contract now in force

| field | value | meaning |
|---|---|---|
| `healthStatus` | `healthy` \| `unhealthy` \| `undetermined` | always present |
| `healthy` | `true` \| `false` \| `null` | projection; `null` = no verdict exists |

`deriveHealthStatus` (brain-index-health.ts) is the ONE expression all three readers use
(tool result `healthy`, tool result `healthStatus`, report header line).

## Red-before / green-after (both authorised gates)

The pre-fix behaviour was re-planted into `src/mcp/tools/bb_health/handler.ts`
(`verdict === undefined ? true : …`) and the gates were run.

**GATE 1 — `script/m64/verify-wire.ts`**
- RED (mutant planted): exit **1** — `H64e: KNOWN-GAP (42/44 passed, 7 negatives)`
  - FAIL: `the tool RESULT carries the three-state health pair for the agent to branch on` — `healthy=true healthStatus="undetermined"`
  - FAIL: `an unvalidated store is NOT called healthy by default (HLTH-001)` [negative]
  - log: `hlth001-wire-RED-planted-mutant.log`
- GREEN (restored): exit **0** — `H64e: VERIFIED (44/44 passed, 7 negatives)`
  - log: `hlth001-wire-GREEN.log`

**GATE 2 — `script/m64/verify-coverage-and-partial.ts`**
- RED (mutant planted): exit **1** — `H64b: KNOWN-GAP (58/62 passed, 6 negatives)`, 4 FAILs
  - `MCP: a default call reports UNDETERMINED, not a claimed pass` — `healthy=true`
  - `a WARNING-severity finding never produces healthy=true without a verdict` — `healthy=true`
  - `a clean-cheap-path store in history mode declines to certify without a battery` — `healthy=true`
  - `and a DEFAULT call in history mode carries undetermined, not a claimed pass` — `healthy=true`
  - log: `hlth001-coverage-RED-planted-mutant.log`
- GREEN (restored): exit **0** — `H64b: VERIFIED (62/62 passed, 6 negatives)`
  - log: `hlth001-coverage-GREEN.log`

Both gates assert the **PAIR**, so a bug that pinned `healthy` to `null` forever fails the
`integrity:true` arm (`healthy===true && healthStatus==="healthy"`), and a bug that restored
the `true` fallback fails the default arm.

## The CLI exit-code decision for `undetermined`

`cmdHealth` (src/cli/index.ts:1269-1288) ends with:

```ts
if (report.warnings.some((w) => w.severity === "error")) process.exitCode = 1
```

Measured on the live 7,773-file store:

| call | `healthStatus` | CLI exit |
|---|---|---|
| `bb health <dir>` (default) | `undetermined` | **0** |
| `bb health <dir> --integrity` | `unhealthy` | **0** |

**`undetermined` does not exit 0 as if certified — but neither does `unhealthy`, and that is
wrong.** The exit decision reads `warnings.some(severity === "error")`, which is a NARROWER
population than the verdict: `integrity` reports `verdict: broken`, `healthStatus: unhealthy`,
**5 error-severity checks** (Files Missing from Disk, Embedding Coverage, Relationship Phase
Outcome, Import Resolution, Index Completeness) and **zero error-severity warnings**, so the
CLI exits 0 while printing `health: UNHEALTHY`.

For `undetermined` itself the exit-0 behaviour is correct and is now declared: the text says
`ABSENCE of a verdict, not a pass`, the tool result carries `null` so an MCP client cannot read
it as `true`, and `bb health` exiting 0 on a store whose counts ARE measured is right — the
verdict is what is missing, not the numbers.

The `unhealthy`-exits-0 divergence is **filed as HLTH-009** (below).

## Evidence index

| file | what |
|---|---|
| `hlth001-wire-RED-planted-mutant.log` | gate 1, pre-fix mutant, exit 1 |
| `hlth001-wire-GREEN.log` | gate 1, exit 0 |
| `hlth001-coverage-RED-planted-mutant.log` | gate 2, pre-fix mutant, exit 1 |
| `hlth001-coverage-GREEN.log` | gate 2, exit 0 |
| `hlth001-exit-probe.json` | CLI-exit vs verdict measurements |
