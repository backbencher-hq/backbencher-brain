// XLNG PASS-2 GATE — what a counter-reconciliation pass cannot reach.
//
// Pass 1 proved `candidateFactCount` reconciles with the facts printed. That is a COUNT check,
// and a count can be internally consistent while every claim behind it is wrong. This gate
// asserts the four properties pass 1 could not:
//
//   1. THE TIER LADDER REACHES A HIGHER TIER. Pass 1 saw only `inferred` on bettercap (125 rows,
//      all `name-resolution`). That is a property of the CORPUS, not proof the tiers exist — so
//      this gate builds an `import-path` case and asserts the fact comes out `import_based`, AND
//      recomputes the tier from the shared table rather than trusting the answer. If the ladder
//      collapsed every mechanism to `inferred`, that assertion fails.
//   2. THE BRIDGE IS REAL. For the `import-path` fact, the gate reads the SOURCE and requires
//      that the importing file actually imports the target's module and the target actually
//      exports the named symbol. A bridge name no stored row justifies is a fabricated
//      explanation, and this is the only check that can catch it.
//   3. MEMBER ROWS ARE NOT THE SYMBOL'S OWN. A real bettercap symbol (`Ticker`) whose members
//      carry flagged rows must report `ownFactCount: 0`, `memberFactCount > 0`, and
//      `silentItselfButNotItsMembers: true`, with each member fact naming the MEMBER as `self`
//      and the asked symbol as `owner`. Pass 1 called this UNEXERCISED; it is exercisable.
//   4. A ROW THAT CANNOT NAME A PAIR IS COUNTED, NOT DROPPED. Built by flipping one file's
//      language in a copy of the fixture store, so the stored flagged row has equal endpoint
//      languages: `storedRowCount` must still report it, `unpairableRowCount` must count it,
//      and absence must NOT be declared.
//
// Each case is a SEPARATE store, so a vacuous one cannot make another pass.
//
// Run (fixtures are built by the gate itself):
//   bun run validation/tools/bb_cross_language/work/xlng-pass2-member-and-tier.mts
// Exit 1 when any property fails; exit 2 when a fixture could not be built (vacuous).
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs"
import path from "node:path"
import { mechanismTier } from "../../../../src/lsp/evidence_tier"

const REPO = "<corpus-root>/mcp/backbencher-brain"
const WORK = path.join(REPO, "validation/tools/bb_cross_language/work")
const failures: string[] = []

const sh = (cmd: string, args: string[], env: Record<string, string> = {}): string => {
  const r = spawnSync(cmd, args, {
    cwd: REPO, encoding: "utf8", timeout: 600_000, maxBuffer: 64e6,
    env: { ...process.env, BB_NO_AUTO_REFRESH: "1", ...env },
  })
  return `${r.stdout ?? ""}${r.stderr ?? ""}`
}

// ── 1+2 · a HIGHER tier, built and then checked against the SOURCE ────────────────────
const importFixture = path.join(WORK, "fixtures/xlang")
const importData = path.join(WORK, "bbdata-fixture")
rmSync(importData, { recursive: true, force: true })
mkdirSync(importData, { recursive: true })
sh("npx", ["tsx", "src/cli/index.ts", "index", "--no-setup", "--force", importFixture], { BB_DATA_DIR: importData })

const importAnswer = JSON.parse(
  (() => { const t = sh("node", ["bin/bb", "tool", "bb_cross_language", "--dir", importFixture, "--args", JSON.stringify({ symbol: "Handler" })], { BB_DATA_DIR: importData }); const i = t.indexOf("{"); return i < 0 ? "{}" : t.slice(i) })(),
)
const higher = (importAnswer.facts ?? []).find((f: any) => f.bridge === "import-path")
if (!higher) {
  console.error(`XLNG PASS-2: VACUOUS — the import fixture produced no import-path fact (facts=${(importAnswer.facts ?? []).length})`)
  process.exit(2)
}
console.log(`TIER   fact: ${higher.self.symbol} -> ${higher.other.symbol} | bridge=${higher.bridge} | tier=${higher.tier}`)
// (1) the tier must be the one the shared table evidences — recomputed, not trusted
const expectedTier = mechanismTier("import-path")
if (higher.tier !== expectedTier) {
  failures.push(`the import-path fact reports tier "${higher.tier}" but the shared table evidences "${expectedTier}"`)
}
if (higher.tier === "inferred") {
  failures.push("the import-path fact fell to `inferred` — the ladder collapsed a real bridge (the higher tiers are unreachable in practice)")
}
// (2) THE SOURCE CHECK: the bridge must exist in the bytes
const goSrc = readFileSync(path.join(importFixture, higher.self.file), "utf8")
const jsSrc = readFileSync(path.join(importFixture, higher.other.file), "utf8")
const modName = path.dirname(higher.other.file).split("/").pop() ?? ""
if (!new RegExp(`import\\s+"[^"]*/?${modName}"`).test(goSrc)) {
  failures.push(`the fact claims an import-path bridge but ${higher.self.file} does not import "${modName}"`)
}
if (!new RegExp(`(?:export\\s+(?:const|function|class)\\s+${higher.other.symbol}\\b)`).test(jsSrc)) {
  failures.push(`the fact names ${higher.other.symbol} in ${higher.other.file} but that file does not export it`)
}
console.log(`       source: ${higher.self.file} imports "${modName}" = ${new RegExp(`import\\s+"[^"]*/?${modName}"`).test(goSrc)}; ${higher.other.file} exports ${higher.other.symbol} = ${new RegExp(`export\\s+(?:const|function|class)\\s+${higher.other.symbol}\\b`).test(jsSrc)}`)

// ── 3 · MEMBER ROWS ARE NOT THE SYMBOL'S OWN (real bettercap symbol) ─────────────────
const memberAnswer = JSON.parse(
  (() => { const t = sh("node", ["bin/bb", "tool", "bb_cross_language", "--dir", "<corpus-root>/bettercap", "--args", JSON.stringify({ symbol: "Ticker" })], { BB_DATA_DIR: path.join(REPO, ".bbdata-readonly") }); const i = t.indexOf("{"); return i < 0 ? "{}" : t.slice(i) })(),
)
console.log(`MEMBER own=${memberAnswer.ownFactCount} member=${memberAnswer.memberFactCount} silent=${memberAnswer.silentItselfButNotItsMembers}`)
if (!(memberAnswer.memberFactCount > 0)) {
  console.error("XLNG PASS-2: VACUOUS — the member case found no member facts; it cannot test the separation")
  process.exit(2)
}
if (memberAnswer.ownFactCount !== 0) {
  failures.push(`Ticker reports ownFactCount ${memberAnswer.ownFactCount}; this case needs an owner with NO own facts to test the separation`)
}
if (memberAnswer.silentItselfButNotItsMembers !== true) {
  failures.push("silentItselfButNotItsMembers is not true for a symbol whose ONLY facts are its members'")
}
for (const f of memberAnswer.memberFacts ?? []) {
  if (f.self?.symbol === "Ticker") {
    failures.push(`a member fact reports the OWNER (${f.self.symbol}) as \`self\`; member rows are the MEMBER's edges`)
  }
  if ((f.owner ?? {}).symbol !== "Ticker") {
    failures.push(`a member fact does not name Ticker as \`owner\` (got ${(f.owner ?? {}).symbol})`)
  }
}

// ── 4 · A ROW THAT CANNOT NAME A PAIR IS COUNTED, NOT DROPPED ────────────────────────
const unpairData = path.join(WORK, "bbdata-unpairable")
rmSync(unpairData, { recursive: true, force: true })
mkdirSync(unpairData, { recursive: true })
sh("npx", ["tsx", "src/cli/index.ts", "index", "--no-setup", "--force", importFixture], { BB_DATA_DIR: unpairData })
// Flip the target file's language so the stored flagged row has EQUAL endpoint languages.
const unpairDb = (() => {
  const projects = path.join(unpairData, "projects")
  const { readdirSync } = require("node:fs") as typeof import("node:fs")
  const dir = readdirSync(projects)[0]
  return path.join(projects, dir, "brain.db")
})()
sh("sqlite3", [unpairDb, "UPDATE brain_file SET language='go' WHERE relative_path='scripts/run.js'"])
const unpairAnswer = JSON.parse(
  (() => { const t = sh("node", ["bin/bb", "tool", "bb_cross_language", "--dir", importFixture, "--args", JSON.stringify({ symbol: "Handler" })], { BB_DATA_DIR: unpairData }); const i = t.indexOf("{"); return i < 0 ? "{}" : t.slice(i) })(),
)
console.log(`UNPAIR stored=${unpairAnswer.storedRowCount} unpairable=${unpairAnswer.unpairableRowCount} absent=${unpairAnswer.declaredAbsent}`)
if (Number(unpairAnswer.storedRowCount) < 1) {
  console.error("XLNG PASS-2: VACUOUS — the unpairable fixture kept no stored row")
  process.exit(2)
}
if (Number(unpairAnswer.unpairableRowCount) < 1) {
  failures.push("a stored row that cannot name a language pair was not counted in unpairableRowCount")
}
if (unpairAnswer.declaredAbsent === true) {
  failures.push("absence was declared while a stored cross-language row EXISTS but cannot be paired")
}

console.log("")
if (failures.length) {
  console.error(`XLNG PASS-2: FAIL (${failures.length})`)
  for (const f of failures) console.error(`  - ${f}`)
  process.exit(1)
}
console.log("XLNG PASS-2: PASS — higher tier reached and source-verified; member rows separated; unpairable row counted")
