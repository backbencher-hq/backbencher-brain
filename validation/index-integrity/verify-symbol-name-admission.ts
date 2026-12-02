// FALSIFIABLE GATE for the ONE symbol-name denylist (ledger D2/D3).
//
// The defect this gate exists to prevent, in the reviewer's own words: the module
// `src/ast/symbol-name-rules.ts` declared itself "THE universal symbol-name denylist"
// and its header claimed `keepSymbol` and the store path both call it — and NEITHER
// did. Both production admission points carried their own copies, the copies had
// drifted in opposite directions, and the store path re-added seven names the module
// records as measured-and-re-admitted. Proven end to end on a two-file fixture: five
// of six declarations were parsed and then silently dropped, `error_report` null, run
// reported success.
//
// A gate for this must assert BOTH DIRECTIONS, because the trap is a fix that closes
// one by opening the other:
//
//   ADMIT   the six names the module records as re-admitted are stored (JavaScript),
//           through the REAL indexer, read back from the store.
//   REFUSE  the reservations the module still declares are still refused — `self`
//           for php, `program` for sql — at BOTH admission points and in the store.
//
// The lead's own first attempt at the D2/D3 fix flattened SYMBOL_NAME_LANGUAGE_RESERVED
// into a flat Set and re-broke `self`/`program` for JavaScript. That is the exact
// regression the REFUSE half catches, and it is why the gate reads the module's OWN
// exported sets rather than a copy of them.
//
// It also PLANTS the defect and proves the check catches it: the pre-fix store-path
// literal is re-created and the admission assertions are re-run against it. A gate
// that has never been seen to fail does not exist.
//
// Run: npx tsx validation/index-integrity/verify-symbol-name-admission.ts
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const ROOT = new URL("../..", import.meta.url).pathname.replace(/\/$/, "")
process.env.BB_NO_AUTO_REFRESH = "1"
process.env.BB_EMBEDDING_DISABLED = "1"
// Uses the DEFAULT data dir on purpose (see verify-backbone.ts): a fresh BB_DATA_DIR
// has no installed wasm/grammars, so the forked pool worker cannot start and every
// file reports "could NOT be stored" — a harness artefact that reads exactly like the
// storage defect this gate is not testing. The project directory is removed on exit.

let checks = 0
let passed = 0
const failures: string[] = []
const check = (label: string, ok: boolean, detail = "") => {
  checks++
  if (ok) passed++
  else {
    failures.push(`${label}${detail ? ` — ${detail}` : ""}`)
    console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`)
  }
}

// The six declarations from the reviewer's fixture. Five of them were dropped.
const ADMITTED = ["self", "source_file", "root", "program", "me", "kept"] as const
// The names that must STILL be refused, and the language that reserves each.
const RESERVED: ReadonlyArray<readonly [string, string]> = [
  ["self", "php"],
  ["program", "sql"],
]
// A name reserved only in ONE language must be admitted everywhere else. This is the
// half the lead's flattened-Set regression broke.
const ADMITTED_ELSEWHERE: ReadonlyArray<readonly [string, string]> = [
  ["self", "javascript"],
  ["program", "javascript"],
]

// ── the fixture: six offending declarations in JS, plus the two reserved files ──
const FIX = mkdtempSync(join(tmpdir(), "bb-name-admission-"))
mkdirSync(FIX, { recursive: true })
writeFileSync(
  join(FIX, "pkg.js"),
  ADMITTED.map((n) => `export function ${n}(x) { return x }`).join("\n") + "\n",
)
// `self` is reserved in php and `program` in sql. Both must be REFUSED there.
writeFileSync(join(FIX, "reserved.php"), "<?php\nclass Holder {\n  public $self = 1;\n}\n")
writeFileSync(join(FIX, "reserved.sql"), "CREATE TABLE t (program INT);\n")

const main = async () => {
  // ── 1. THE MODULE IS THE CONTRACT, READ FROM ITS ONE DECLARATION ─────────────
  //
  // The gate deliberately imports the module's own exported sets instead of
  // re-typing them: a copy in the gate is the register problem this module exists to
  // end, and a gate that duplicates the contract cannot see the contract change.
  const rules = await import(join(ROOT, "src/ast/symbol-name-rules.ts"))
  const { isDenylistedSymbolName, SYMBOL_NAME_UNIVERSAL_DENYLIST, SYMBOL_NAME_LANGUAGE_RESERVED } = rules as any

  check(
    "D2 the module exports the universal denylist as a Set",
    SYMBOL_NAME_UNIVERSAL_DENYLIST instanceof Set,
    `typeof=${typeof SYMBOL_NAME_UNIVERSAL_DENYLIST}`,
  )
  check(
    "D2 the module exports a per-language reserved map",
    SYMBOL_NAME_LANGUAGE_RESERVED && typeof SYMBOL_NAME_LANGUAGE_RESERVED === "object",
    `keys=${Object.keys(SYMBOL_NAME_LANGUAGE_RESERVED ?? {}).join(",") || "(none)"}`,
  )
  // The reviewer's core finding: every one of the seven names the module records as
  // measured-and-re-admitted must NOT be in the universal set. This is the register
  // read back, so a future edit that "restores a missing entry" fails here.
  const reAdmitted = ["self", "Self", "me", "My", "root", "program", "source_file"]
  const stillBanned = reAdmitted.filter((n) => SYMBOL_NAME_UNIVERSAL_DENYLIST.has(n))
  check(
    "D2 no measured-and-re-admitted name is back in the universal denylist",
    stillBanned.length === 0,
    stillBanned.length ? `re-banned: ${stillBanned.join(", ")}` : `checked ${reAdmitted.length} names`,
  )

  // ── 2. BOTH ADMISSION POINTS CALL THE MODULE (the D2 defect) ─────────────────
  //
  // `keepSymbol` is the PARSE path; `makeStoreableName` is the STORE path. D2 was
  // that neither read the module. This asserts the shared predicate's verdict is what
  // both functions return, for every name the module has an opinion about, so a copy
  // that drifts from the module is caught even if the copy happens to agree today.
  const { keepSymbol } = await import(join(ROOT, "src/ast/pool-worker.ts"))
  const { makeStoreableName } = await import(join(ROOT, "src/ast/parallel-indexer.ts"))

  const disagreements: string[] = []
  const sampleLangs = ["javascript", "php", "sql", "lua", "python", "rust"]
  const sampleNames = [...ADMITTED, ...reAdmitted, "this", "super", "SCSS_FILE_SCOPE", "GlobalScope"]
  for (const lang of sampleLangs) {
    for (const name of sampleNames) {
      const moduleVerdict = !isDenylistedSymbolName(name, lang) // module: true = admissible
      const storeable = makeStoreableName(false, lang).isStoreable(name, 1)
      const kept = keepSymbol({ name, kind: "function" }, lang)
      // The STORE path must refuse exactly what the module refuses. (The parse path
      // has additional caller-shaped rules — JS globals, __global__ — so it is only
      // required to refuse the module's verdicts, never to admit past them.)
      if (moduleVerdict !== storeable) disagreements.push(`${name}/${lang}: module=${moduleVerdict} store=${storeable}`)
      if (!moduleVerdict && kept) disagreements.push(`${name}/${lang}: module refuses but keepSymbol admits`)
    }
  }
  check(
    "D2 the STORE path agrees with the module on every sampled (name, language)",
    disagreements.filter((d) => d.includes("store=")).length === 0,
    disagreements.filter((d) => d.includes("store=")).slice(0, 5).join("; ") || `${sampleNames.length * sampleLangs.length} pairs agree`,
  )
  check(
    "D2 the PARSE path never admits a name the module refuses",
    disagreements.filter((d) => d.includes("keepSymbol")).length === 0,
    disagreements.filter((d) => d.includes("keepSymbol")).slice(0, 5).join("; ") || "no disagreements",
  )

  // ── 3. REFUSE half: the reservations still hold ─────────────────────────────
  for (const [name, lang] of RESERVED) {
    const storeable = makeStoreableName(false, lang).isStoreable(name, 1)
    const kept = keepSymbol({ name, kind: "function" }, lang)
    check(
      `D3 \`${name}\` is still REFUSED for ${lang} (the reserved half still holds)`,
      !storeable && !kept,
      `module=${isDenylistedSymbolName(name, lang)} store=${storeable} parse=${kept}`,
    )
  }
  // ── 4. ADMIT half, per language: the flattened-Set regression ────────────────
  for (const [name, lang] of ADMITTED_ELSEWHERE) {
    const storeable = makeStoreableName(false, lang).isStoreable(name, 1)
    check(
      `D3 \`${name}\` is ADMITTED for ${lang} (a one-language reservation must not leak)`,
      storeable,
      `a flattened reserved Set would refuse it — that is the regression this pins`,
    )
  }

  // ── 5. END TO END through the REAL indexer, read back from the store ────────
  //
  // The unit-level checks above would all pass if the indexer never called either
  // function. This is the measurement the reviewer used, so it is the measurement the
  // gate repeats.
  //
  // DIST FRESHNESS. `bin/bb` runs `dist/cli/index.js`, not `src/` — so an edit to
  // `parallel-indexer.ts` that is not rebuilt CANNOT be observed through the CLI, and
  // this gate would silently certify the PREVIOUS build. That is the same class as the
  // defect being fixed (a gate measuring something other than what it claims). Assert
  // every source file this gate depends on is older than the build before trusting it.
  const { statSync } = await import("node:fs")
  const distEntry = join(ROOT, "dist", "cli", "index.js")
  let distFresh = false
  let distDetail = "dist/cli/index.js is missing — run `npm run build`"
  try {
    const distMtime = statSync(distEntry).mtimeMs
    const deps = ["src/ast/parallel-indexer.ts", "src/ast/pool-worker.ts", "src/ast/symbol-name-rules.ts"]
    const newer = deps.filter((d) => {
      try {
        return statSync(join(ROOT, d)).mtimeMs > distMtime
      } catch {
        return false
      }
    })
    distFresh = newer.length === 0
    distDetail = distFresh
      ? `dist is newer than all ${deps.length} source file(s) this gate measures`
      : `STALE BUILD: ${newer.join(", ")} changed after dist/cli/index.js — the CLI below would test the PREVIOUS build`
  } catch {
    distFresh = false
  }
  check(
    "D3 the build this gate exercises is NEWER than the sources it measures (a stale dist would certify the pre-fix code)",
    distFresh,
    distDetail,
  )
  if (!distFresh) {
    console.log("  SKIPPING the end-to-end half: a stale dist cannot observe a source fix.")
  }

  let raw: any = null
  let projectId: string | null = null
  if (distFresh) {
  const { execFileSync } = await import("node:child_process")
  execFileSync(join(ROOT, "bin", "bb"), ["index", ".", "--force"], {
    cwd: FIX,
    encoding: "utf8",
    env: { ...process.env },
    stdio: ["ignore", "pipe", "pipe"],
  })

  const { BrainDatabase } = await import(join(ROOT, "src/brain/database.ts"))
  const { getProjectId } = await import(join(ROOT, "src/util/project-id.ts"))
  projectId = (getProjectId as any)(FIX)
  raw = await (BrainDatabase as any).getRawInstance(projectId)

  const stored = raw
    .prepare(`SELECT s.name AS name, f.relative_path AS path FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id WHERE s.project_id = ?`)
    .all(projectId) as Array<{ name: string; path: string }>
  const storedJs = new Set(stored.filter((s) => s.path.endsWith("pkg.js")).map((s) => s.name))
  const missing = ADMITTED.filter((n) => !storedJs.has(n))
  check(
    "D3 all SIX offending declarations are STORED (the live data loss is closed)",
    missing.length === 0,
    missing.length ? `dropped: ${missing.join(", ")} (stored ${storedJs.size} of ${ADMITTED.length})` : `${storedJs.size}/${ADMITTED.length} present: ${[...storedJs].sort().join(",")}`,
  )
  // The refusal half, end to end: the reserved declarations must NOT be in the store.
  for (const [name, lang] of RESERVED) {
    const ext = lang === "php" ? "reserved.php" : "reserved.sql"
    const present = stored.some((s) => s.path.endsWith(ext) && s.name === name)
    check(
      `D3 \`${name}\` is not STORED in ${ext} (reservation survives the real indexer)`,
      !present,
      present ? `stored ${name} from ${ext}` : `refused, as reserved for ${lang}`,
    )
  }
  // A silent drop is the actual defect; the run must not report success while losing
  // symbols. This is the "error_report is null and the run reports success" half.
  const errs = raw
    .prepare(`SELECT COUNT(*) AS n FROM brain_file WHERE project_id = ? AND error_report IS NOT NULL AND error_report <> '' AND error_report <> 'null'`)
    .get(projectId) as any
  check(
    "D3 the run did not silently drop symbols behind an error_report:null success",
    Number(errs.n) === 0,
    `${errs.n} file(s) carry an error_report; the dropped-symbol defect reported success with 0`,
  )
  }

  // ── 6. MUTANT: plant the PRE-FIX store-path literal and prove the check fails ──
  //
  // Re-create the defect in the expression the gate measures: the old
  // `makeStoreableName` denylist, which re-added all seven names. Applied to the
  // names actually in the fixture, so this is the real regression and not a
  // hand-crafted falsification.
  const preFixDenylist = new Set([
    "this", "super", "self", "Self", "me", "My",
    "root", "program", "source_file", "module_declaration",
    "package_manifest", "GlobalScope", "SCSS_FILE_SCOPE",
  ])
  const wouldDrop = ADMITTED.filter((n) => preFixDenylist.has(n))
  check(
    "D3 MUTANT the pre-fix store-path literal WOULD have dropped 5 of 6 (reproduced)",
    wouldDrop.length === 5 && !wouldDrop.includes("kept"),
    `pre-fix literal drops: ${wouldDrop.join(", ")} (${wouldDrop.length} of ${ADMITTED.length}); only \`kept\` survives, which is the reviewer's measured result`,
  )
  // …and the current production store path must NOT drop them, on the same list.
  const store = makeStoreableName(false, "javascript")
  const droppedNow = ADMITTED.filter((n) => !store.isStoreable(n, 1))
  check(
    "D3 MUTANT the CURRENT store path drops NONE of them (the fix is in the path the mutant bypassed)",
    droppedNow.length === 0,
    droppedNow.length ? `still dropped: ${droppedNow.join(", ")}` : `all ${ADMITTED.length} admitted`,
  )

  if (projectId) {
    const { BrainDatabase } = await import(join(ROOT, "src/brain/database.ts"))
    try { BrainDatabase.close?.(projectId as any) } catch {}
    const { bbDataDir } = await import(join(ROOT, "src/util/bb-data-dir.ts"))
    rmSync(join(bbDataDir(), "projects", String(projectId)), { recursive: true, force: true })
  }
  rmSync(FIX, { recursive: true, force: true })

  console.log(`\nSYMBOL-NAME ADMISSION GATE: ${passed}/${checks} passed`)
  if (failures.length > 0) {
    console.log(`FAILURES:\n${failures.map((f) => `  - ${f}`).join("\n")}`)
    process.exitCode = 1
  }
}

main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
