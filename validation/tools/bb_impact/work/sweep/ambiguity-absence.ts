// Declared absence + ambiguity: an unknown symbol must be a LOUD error and an
// ambiguous name must declare which copy it picked and how many others exist.
import { execFileSync } from "node:child_process"

const ROOT = process.cwd()
const CORPUS = "<corpus-root>/bettercap"
function call(args: Record<string, unknown>) {
  try {
    const raw = execFileSync("node", ["bin/bb", "tool", "bb_impact", "--dir", CORPUS, "--args", JSON.stringify(args)],
      { cwd: ROOT, env: { ...process.env, BB_NO_AUTO_REFRESH: "1", BB_DATA_DIR: ".bbdata-readonly" }, maxBuffer: 64 * 1024 * 1024, encoding: "utf8" })
    return { ok: true as const, payload: JSON.parse(raw), exit: 0 }
  } catch (e: any) {
    return { ok: false as const, text: String(e.stdout ?? "").trim() || String(e.message), exit: e.status ?? -1 }
  }
}

console.log("── ABSENCE: an unknown symbol is never an empty impact set ──")
for (const name of ["ZZNoSuchSymbolZZ", "zzz_not_a_symbol", "NewBoolParameter__NOPE"]) {
  const r = call({ symbol: name })
  console.log(`  ${name.padEnd(26)} exit=${r.exit} ${r.ok ? "ANSWERED(!)" : "REFUSED"} ${r.ok ? "" : r.text.slice(0, 150).replace(/\n/g, " ")}`)
}

console.log("\n── AMBIGUITY: which copy, and how many others ──")
for (const name of ["get", "String", "New", "main", "init", "NewBoolParameter"]) {
  const r = call({ symbol: name })
  if (!r.ok) { console.log(`  ${name.padEnd(18)} REFUSED: ${r.text.slice(0, 140)}`); continue }
  const s = r.payload.summary
  console.log(`  ${name.padEnd(18)} root=${r.payload.data.root.file}:${r.payload.data.root.line} ` +
    `nameMatches=${r.payload.data.rootMatch?.nameMatches} crossCopy=${s.crossCopy ? "present" : "null"} ` +
    `pickedRank=${s.crossCopy?.pickedRank} otherCopiesDependents=${s.crossCopy?.dependentsOnOtherCopies} ` +
    `statement=${s.scopeStatement ? "PRESENT" : "null"}`)
}

console.log("\n── AMBIGUITY via `file`: a hint that identifies nothing must refuse ──")
const hintCases: Array<[string, string]> = [
  ["NewBoolParameter", "session/module_param.go"],
  ["NewBoolParameter", "README.md"],
  ["NewBoolParameter", "lib/nope/none.go"],
  ["get", "session/environment.go"],
]
for (const [sym, file] of hintCases) {
  const r = call({ symbol: sym, file })
  if (!r.ok) { console.log(`  ${sym} + ${file.padEnd(28)} REFUSED: ${r.text.slice(0, 130).replace(/\n/g, " ")}`); continue }
  console.log(`  ${sym} + ${file.padEnd(28)} root=${r.payload.data.root.file}:${r.payload.data.root.line} shown=${r.payload.summary.shownCount}`)
}
