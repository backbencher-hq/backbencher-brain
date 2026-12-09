# bb_security — final verification (2026-12-09)

Independent re-run of every claim in §2.5 of the ledger, on a freshly created
data dir, after all lane work landed.

> **Data dir note:** every command below uses
> `validation/tools/bb_security/bbdata`, which `.gitignore:132`
> (`validation/tools/**/bbdata/`) already covers. **Never name a scratch dir
> `bbdata-<suffix>`** — the ignore rule matches the exact directory name
> `bbdata`, so a suffixed dir leaves ~17 MB of index as untracked noise.

## Corpus under measurement

`validation/tools/bb_security/work/fixture-real` — 21 **verbatim copies** of the
SampleApp files that produced the 42 audited leads. Indexed under its own
`BB_DATA_DIR`; the LIVE SampleApp index is never written by this lane
(SYS-014 — SampleApp is being edited by another session).

Source corpus identity at copy time: `<corpus-root>/SampleApp`, projectId
`7baab08fedaf7aa67a927f3908243a282e890c15`, **5,718 files / 262,997 symbols /
980,903 relationships**, index status `partial`.

## The headline: the census, then the hand-audit

| | before | after |
|---|---|---|
| all leads | **42** | **9** |
| `functions/` (product surface) | **7** | **0** |
| `_dev/` | 30 | 8 |
| `database/` | 5 | 1 |
| **measured precision (full census, hand-verified)** | **4.8% (2/42)** | **22.2% (2/9)** |

Per rule after: `javascript.sink.file-path` **2/2 = 100%**,
`javascript.sink.sql-client` **0/7 = 0%**.

**All 7 remaining false positives are ONE class (SEC-004, `local-fixture-file`)**
and that class's fix is engine-complete and proved at its own door; its last
step is a call site in `src/ast/pool-worker.ts`, outside this lane's write scope.
Before the work there were SIX unfixed classes. That is the honest framing: the
count fell because classes were eliminated, not because thresholds moved.

## Commands, run last

```bash
export BB_DATA_DIR=$PWD/validation/tools/bb_security/bbdata
npx tsx src/cli/index.ts index work/fixture-real --force
BB_NO_AUTO_REFRESH=1 npx tsx src/cli/index.ts tool bb_security \
  --dir work/fixture-real --args '{"limit":200}'
```
→ `security leads: 9 stored lead(s)`; `8 @ _dev/`, `1 @ database/`, **0 `functions/`**;
`[rule identity: all 9 lead(s) … rule set now running (m72-rules/v1:3377e095);
oldest row written today (2026-12-09)]`

## The nine lane probes — all exit 0

| probe | gates |
|---|---|
| `probe-sec001.ts` | 8/8 unsupported languages yield 0 leads; 6/6 lead-tier languages resolve a spec |
| `probe-sec004.ts` | 7/7 — repo-owned paths yield no lead, 4 attacker-influenced controls still lead |
| `probe-sec005.ts` | 9/9 — options objects yield no lead, tainted program/argv/shell still lead |
| `probe-sec006.ts` | 10/10 — bound-values arrays yield no lead, non-array second args still lead |
| `probe-sec007.ts` | 4/4 — `$((` arithmetic yields no lead, real `$( )` substitution still leads |
| `probe-sec008.ts` | 4/4 — operand-nested sources yield no lead, assignment flows still lead |
| `probe-sec009-fingerprint.ts` | derived fingerprint changes on a rule edit, not on a reorder |
| `probe-zero-families.ts` | 4/4 declared rule families can fire |
| `probe-langs.ts` | 5/5 languages' specs fire on a vulnerable shape |

Each gate was **shown RED on a planted mutant** before being shown green; the
vacuous mutants that stayed green are recorded in the ledger rows because they
are the lesson (a mutant must be planted where the claim lives).

## The real MCP stdio door

```bash
export BB_DATA_DIR=$PWD/validation/tools/bb_security/bbdata
mkdir -p "$BB_DATA_DIR"
bun run script/verify-mcp.ts
```
→ **`MCP VERIFY: ALL PASS`** (handshake, `tools/list`, `bb_search` / `bb_health` /
`bb_analyze` / `bb_ask` round-trips, and a refusal case).

## Security gates — all green

| gate | result |
|---|---|
| `verify-security-contract` | **28/28** exit 0 |
| `verify-security-handler` | **68/68** exit 0 |
| `verify-security-adversarial` | **69/69** exit 0 |
| `verify-security-docs` | **25/25** exit 0 |
| `verify-security-engine` | **37/37 PASS** exit 0 |
| `verify-security-matrix` | exit 0 |
| `verify-security-flow-boundary` | exit 0 |

**`verify-security-engine` is the gate that caught this lane's worst mistake, and
it is recorded because it is the point.** SEC-008's first shipped version broke
**seven** of its fixtures — including two real flows none of this lane's nine
probes covered: `child_process.exec(req.body.cmd)` (a value the command receives;
critical command injection by the engine's own spec) and
`db.query(buildSql(req.body.q))` (data through a builder; a direct flow). A lane
cannot verify itself: the over-clearing trap was invisible from inside.

Two `m72` gates are red for reasons that predate this lane and are recorded as
SEC-012; they are NOT claimed green.

## What is NOT claimed

- **Not usable yet.** 9 leads of which 7 are wrong is not a page a reviewer would
  work through. The tool's own contract ("leads to validate manually, not a
  vulnerability scanner") is correct and is not weakened here — but it is also
  not used as cover for a weak answer.
- **Precision is measured on 9 leads**, so the interval is wide. The movement from
  six unfixed classes to one is the durable claim; the percentage is small-sample.
- **SEC-004's census share has not moved** and the row says so.
- **SEC-013** (3,242 files in `leads`-tier languages producing zero leads) is filed
  and NOT fixed: the answer cannot yet distinguish "scanned and clean" from
  "never analysed".
