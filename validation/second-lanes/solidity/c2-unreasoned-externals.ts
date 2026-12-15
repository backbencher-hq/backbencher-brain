// CRITERION 2 (SOLIDITY) — the 1,141 external rows that carry NO externalReason.
//
// The criterion-2 claim in DONE-AUDIT.md ("every external row carries externalReason") is FALSE:
// on 2026-12-15 the lead measured solidity's external bucket at 1,285 rows, of which 144 carry
// `externalReason` and 1,141 do not (1,033 carry no bindingPolicy at all; 108 carry
// bindingPolicy=refused-external-claim). This script classifies those 1,141 by EVIDENCE and is
// the artifact behind the criterion-2 PARTIAL entry. It WRITES NOTHING.
//
// Why this script does NOT stamp reasons: 65+ of the 1,141 name a declaration the project itself
// holds (an interface such as IERC20 / IAccessManager, a test contract, an enum, a struct). Calling
// those rows "external" is a refusal/publishing defect, not an out-of-corpus dependency — a
// blanket `externalReason` would paper over it. The out-of-corpus classes are named so the owner can
// decide on a scoped pass if wanted.
//
//   npx tsx validation/second-lanes/solidity/c2-unreasoned-externals.ts <brain.db> [--json]
import Database from "better-sqlite3"
import * as fs from "node:fs"

const db = new Database(process.argv[2]!, { readonly: true })
const JSON_OUT = process.argv.includes("--json")
const PROJECT = "8d682457c6181d7a915b3163a63e534b41844114"

/** Import prefixes that name test frameworks whose on-disk lib/ submodules are EMPTY in this corpus. */
const OUT_OF_CORPUS_TEST_IMPORTS = ["forge-std/", "halmos-cheatcodes/", "erc4626-tests/"]

/** Foundry / Forge test-framework surface: cheatcode object `vm.*`, assertions, base contracts. */
const TEST_FRAMEWORK_TARGETS = new Set([
  "assertEq", "assertTrue", "assertFalse", "assertNotEq", "assertLe", "assertGe", "assertLt",
  "assertGt", "assertApproxEqAbs", "assertApproxEqRel", "bound", "assume", "expectRevert",
  "expectCall", "deal", "roll", "etch", "warp", "prank", "startPrank", "stopPrank", "makeAddr",
  "makeAddrAndKey", "recordLogs", "getRecordedLogs", "readFileBinary", "toBase64", "toBase64URL",
  "computeCreateAddress", "setBlockhash", "publicKeyP256", "signP256", "randomAddress",
  "randomBytes", "randomUint", "createString", "createUint256", "createBytes", "sign", "addr",
  "targetContract", "targetSelector", "FuzzSelector", "log", "snapshot", "revertTo", "load",
  "store", "getBlockNumber",
])
const TEST_FRAMEWORK_BASES = new Set(["Test", "SymTest", "StdUtils", "ERC4626Test"])
/** Solidity language members on the `address` type — never a project declaration. */
const ADDRESS_MEMBERS = new Set(["call", "staticcall", "delegatecall", "transfer", "send"])
/** UDVT (.wrap/.unwrap) and abi.* namespace members. */
const UDVT_MEMBERS = new Set(["wrap", "unwrap"])

const rows = db
  .prepare(
    `SELECT r.id id, r.target_external te, r.relationship_type kt, r.line_number ln,
            f.relative_path fp, f.path ap, r.metadata md
       FROM brain_relationship r
       JOIN brain_symbol s ON s.id = r.source_symbol_id
       JOIN brain_file f ON f.id = s.file_id
      WHERE f.language = 'solidity'
        AND r.target_symbol_id IS NULL
        AND (COALESCE(json_extract(r.metadata,'$.isExternalTarget'),0) IN (1,'1','true')
             OR json_extract(r.metadata,'$.bindingPolicy') = 'declared-external')
        AND json_extract(r.metadata,'$.externalReason') IS NULL`,
  )
  .all() as any[]

const decl = new Map<string, Set<string>>() // name -> set of languages declaring it in this project
for (const r of db
  .prepare(
    `SELECT s.name n, f.language l FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
      WHERE s.project_id = ?`,
  )
  .all(PROJECT) as any[]) {
  if (!decl.has(r.n)) decl.set(r.n, new Set())
  decl.get(r.n)!.add(r.l)
}

const fileImports = new Map<string, Set<string>>()
for (const r of db
  .prepare(
    `SELECT DISTINCT f.relative_path fp, json_extract(r.metadata,'$.importPath') ip
       FROM brain_relationship r
       JOIN brain_symbol s ON s.id = r.source_symbol_id
       JOIN brain_file f ON f.id = s.file_id
      WHERE f.language = 'solidity' AND json_extract(r.metadata,'$.import') = 1
        AND json_extract(r.metadata,'$.importPath') IS NOT NULL`,
  )
  .all() as any[]) {
  if (!fileImports.has(r.fp)) fileImports.set(r.fp, new Set())
  fileImports.get(r.fp)!.add(r.ip)
}

const srcCache = new Map<string, string[]>()
function srcLine(ap: string, ln: number): string {
  if (!srcCache.has(ap)) {
    srcCache.set(ap, fs.existsSync(ap) ? fs.readFileSync(ap, "utf8").split("\n").map((l) => (l.endsWith("\r") ? l.slice(0, -1) : l)) : [])
  }
  return srcCache.get(ap)![ln - 1]?.trim() ?? ""
}

function hasOutOfCorpusTestImport(fp: string): boolean {
  for (const ip of fileImports.get(fp) ?? []) {
    if (OUT_OF_CORPUS_TEST_IMPORTS.some((p) => ip.startsWith(p))) return true
  }
  return false
}

function classify(r: any): string {
  const md = (() => { try { return JSON.parse(r.md || "{}") } catch { return {} } })()
  const te: string = r.te ?? ""
  const sline = srcLine(r.ap, r.ln ?? 0)
  const isTest = r.fp.startsWith("test/") || md.isTestCode === 1 || md.isTestCode === "1" || md.isTestCode === true
  const langs = decl.get(te) ?? new Set<string>()
  const outCorpusImport = hasOutOfCorpusTestImport(r.fp)
  const obj: string = typeof md.calleeObject === "string" ? md.calleeObject : ""

  // Solidity language members, first — they are never project declarations.
  if (md.calleeKind === "external" && ADDRESS_MEMBERS.has(te)) return "address-builtin-member"
  if (UDVT_MEMBERS.has(te) && (decl.get(obj) || sline.includes(`.${te}(`) || sline.includes(`${te}(`))) {
    return "udvt-wrap-unwrap-builtin"
  }
  if (te === "encodeCall" && sline.includes(".encodeCall")) return "abi-namespace-builtin"

  if (isTest) {
    if (outCorpusImport && TEST_FRAMEWORK_TARGETS.has(te)) return "test-framework-call-outside-corpus"
    if (outCorpusImport && TEST_FRAMEWORK_BASES.has(te) && r.kt === "extends") return "test-framework-base-outside-corpus"
    if (langs.has("solidity")) return "test-target-declared-in-project"
    return "test-target-unexplained"
  }

  if (r.fp.startsWith("fv/")) {
    // fv/patched/ (the harnesses' import target) is absent from the corpus; functions defined only
    // in fv/diff/*.patch are not declared anywhere in the store.
    if (md.bindingPolicy === "refused-external-claim") return "project-declared-target-refused-as-external"
    return "fv-patched-outside-corpus"
  }

  if (md.bindingPolicy === "refused-external-claim") {
    if (langs.has("solidity")) return "project-declared-target-refused-as-external"
    return "refused-target-undeclared"
  }
  return "unexplained"
}

const counts = new Map<string, number>()
const samples = new Map<string, string[]>()
for (const r of rows) {
  const c = classify(r)
  counts.set(c, (counts.get(c) ?? 0) + 1)
  if (!samples.has(c)) samples.set(c, [])
  if (samples.get(c)!.length < 3) samples.get(c)!.push(`${r.te} (${r.kt}) ${r.fp}:${r.ln}`)
}

const total = rows.length
const summed = [...counts.values()].reduce((a, b) => a + b, 0)
const unexplained = counts.get("unexplained") ?? 0
const unexplainedTest = counts.get("test-target-unexplained") ?? 0

if (JSON_OUT) {
  console.log(JSON.stringify({ total, summed, unexplained, unexplainedTest, classes: [...counts.entries()].map(([c, n]) => ({ cause: c, rows: n, samples: samples.get(c) })) }, null, 2))
} else {
  console.log(`== solidity criterion 2 — external rows WITHOUT externalReason: ${total}`)
  console.log(`  classified ${summed} of ${total} -> ${summed === total ? "CLOSES" : "FAILS"}`)
  for (const [c, n] of [...counts.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`    ${c.padEnd(44)} ${String(n).padStart(5)}  ${((n / total) * 100).toFixed(1)}%`)
    for (const s of samples.get(c) ?? []) console.log(`        e.g. ${s}`)
  }
}
db.close()
process.exit(summed === total ? 0 : 1)
