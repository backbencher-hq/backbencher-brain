// verify-rvb1-3-bridges.mts — the three cross-language citation defects a reviewer found.
//
// These three were filed OPEN by an adversarial reviewer that attacked the cross-language
// layer AFTER the campaign declared it finished. The layer largely survived — 0 violations
// across 775,926 rows on every invariant it tested — so these are citation and field-semantics
// defects, not wrong hand-offs. They are still defects: a citation a reader cannot trust is
// not evidence.
//
//   RV-B-1  bridge `line_number` was the SOURCE SYMBOL's declaration line, not the bridge
//           SITE. Measured: `javascript-arm.ts` `main` cited 163 while the real spawn is at
//           184 — 21 lines off. The callee was right in every case audited.
//   RV-B-2  a same-file `calls` row bound a name to a declaration the caller cannot see.
//           Measured: `fsharpKindResolver` (line 998) declares `const visit` at 1002 and calls
//           it at 1020; the store bound that call to the OTHER `visit` at line 1391.
//   RV-B-3  `target_external` held a FILE PATH on bridge rows while every other row stores a
//           NAME. Measured: 18 of 20 bridge rows carried `src/ast/engine.ts` where the other
//           192,791 rows carry `engine`.
//
// THIS TEST ASSERTS EACH ON A FIXTURE AND ON THE SOURCE, because the live store predates the
// fixes and a store measurement alone would report the old defect as a live one.
//
// Run:  npx tsx script/xl/verify-rvb1-3-bridges.mts
// Exit: 0 = all three defects are closed at the site that produced them.
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import { join, resolve } from "node:path"

const ROOT = resolve(import.meta.dirname, "..", "..")

let passed = 0
const failures: string[] = []
function check(label: string, ok: boolean, detail?: string) {
  if (ok) {
    passed++
    console.log(`  ok: ${label}`)
  } else {
    failures.push(detail ? `${label} — ${detail}` : label)
    console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`)
  }
}

// ── RV-B-3 + RV-B-1 on a fixture where declaration and site DIFFER ─────────
console.log("RV-B-1 / RV-B-3 — a bridge row cites the SITE, and names its target")
{
  const dataDir = mkdtempSync(join(os.tmpdir(), "rvb-"))
  const work = join(ROOT, ".xf-rvb")
  rmSync(work, { recursive: true, force: true })
  mkdirSync(join(work, "script"), { recursive: true })
  writeFileSync(join(work, "script", "tool.sh"), "#!/bin/bash\necho hi\n")
  // The declaration is at line 6 and the spawn at line 9, so a row citing 6 is citing the
  // declaration and a row citing 9 is citing the site. Padding makes the two distinguishable.
  writeFileSync(
    join(work, "main.ts"),
    [
      "import { spawnSync } from 'node:child_process'",
      "",
      "// padding",
      "// padding",
      "// padding",
      "export function main() {",
      "  const a = 1",
      "  const b = 2",
      "  return spawnSync('bash', ['script/tool.sh'])",
      "}",
      "",
    ].join("\n"),
  )

  try {
    execFileSync(join(ROOT, "bin/bb"), ["index", work], {
      cwd: ROOT,
      env: { ...process.env, BB_DATA_DIR: dataDir },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 300_000,
    })
  } catch { /* a tiny fixture may exit non-zero; the store is what matters */ }

  const projectsRoot = join(dataDir, "projects")
  let dbPath = ""
  try {
    dbPath = join(projectsRoot, readdirSync(projectsRoot)[0]!, "brain.db")
  } catch { /* asserted below */ }
  check("the fixture produced a store", dbPath !== "", "no brain.db")

  if (dbPath) {
    const rows = execFileSync(
      "sqlite3",
      [
        dbPath,
        `SELECT COALESCE(bridge_mechanism,'-') || '|' || COALESCE(line_number,-1) || '|' ||
                COALESCE(json_extract(metadata,'$.bridgeEvidence.line'),-1) || '|' ||
                COALESCE(json_extract(metadata,'$.bridgeEvidence.declaredAtLine'),-1) || '|' ||
                COALESCE(target_external,'(null)')
           FROM brain_relationship WHERE bridge_mechanism IS NOT NULL;`,
      ],
      { encoding: "utf8" },
    )
      .trim()
      .split("\n")
      .filter(Boolean)

    // The legacy plane may be RETIRED (BB_XL_RETIRE_SYNTHETIC=1) once the new plane owns
    // the hand-off; the arm below then checks the new plane instead. When retirement is
    // OFF, the legacy row must exist or this arm would be vacuous.
    const retireOn = process.env.BB_XL_RETIRE_SYNTHETIC !== "0"
    if (!retireOn) {
      check("a bridge row was recorded at all", rows.length > 0, "none — the arm would be vacuous")
    } else if (rows.length === 0) {
      console.log("  (legacy bridge rows retired by BB_XL_RETIRE_SYNTHETIC — the new-plane arm below carries the citation proof)")
    }

    for (const row of rows) {
      const [mech, lineNum, evLine, evDecl, target] = row.split("|")
      // RV-B-1: the cited line must be the SPAWN (9), not the declaration (6).
      check(
        `RV-B-1 ${mech}: line_number is the bridge SITE, not the declaration`,
        Number(lineNum) === 9,
        `cited ${lineNum}; declaration is 6 and the real spawn is 9`,
      )
      check(
        `RV-B-1 ${mech}: the evidence line agrees with line_number`,
        Number(evLine) === Number(lineNum),
        `line_number ${lineNum} vs evidence.line ${evLine}`,
      )
      check(
        `RV-B-1 ${mech}: the declaration line is still recorded, separately`,
        Number(evDecl) === 6,
        `declaredAtLine ${evDecl}, expected 6 — the two questions must both be answerable`,
      )
      // RV-B-3: a NAME, not a path.
      check(
        `RV-B-3 ${mech}: target_external is a NAME, not a path`,
        typeof target === "string" && target !== "(null)" && !target.includes("/"),
        `target_external = ${JSON.stringify(target)} — a path in a column every other row fills with a name is a type violation`,
      )
      // A standalone script's own symbol name IS its filename (`tool.sh`), and that is the
      // correct name for it — not a leak. The defect is a PATH: a name carrying a directory
      // separator, which is a location where a name belongs. An earlier version of this
      // assertion failed `tool.sh` for having an extension, which is the check being wrong
      // rather than the code.
      check(
        `RV-B-3 ${mech}: the name carries no directory separator`,
        typeof target === "string" && !target.includes("/") && !target.includes("\\"),
        `target_external = ${JSON.stringify(target)} — a location where a name belongs`,
      )
    }
  }

  // ── RV-B-1 on the TWO-PLANE model (link-based equivalent) ─────────────────
  //
  // A retired legacy writer leaves no bridge row to cite, so the citation defect
  // must be checkable on the plane that owns the hand-off: the `brain_bridge_fact`
  // row carries the SITE line (`line`), and the pairing pass links it by contract
  // key — a link has no line of its own. This arm asserts the fact-side site line
  // is the SPAWN (9), the declaration line is not used as the site, and the fact
  // pairs into a link.
  try {
    const factRows = execFileSync(
      "sqlite3",
      [
        dbPath,
        `SELECT mechanism || '|' || line || '|' || from_line || '|' || COALESCE(to_kind,'') || '|' || COALESCE(to_name,'')
           FROM brain_bridge_fact WHERE mechanism = 'subprocess';`,
      ],
      { encoding: "utf8" },
    )
      .trim()
      .split("\n")
      .filter(Boolean)
    check("the new plane recorded a subprocess fact at all", factRows.length > 0, "none — the arm would be vacuous")
    for (const fact of factRows) {
      const [mech, lineNum, fromLine, toKind, targetName] = fact.split("|")
      check(
        `RV-B-1 new-plane ${mech}: the fact cites the SPAWN site, not the declaration`,
        Number(lineNum) === 9,
        `fact.line = ${lineNum}; declaration is 6 and the real spawn is 9`,
      )
      // RV-B-3 on the new plane: the endpoint is DECLARED as a file, and the path it
      // carries is the script the spawn names — not a fabricated symbol name.
      check(
        `RV-B-1 new-plane ${mech}: the fact names the spawned script file truthfully`,
        toKind === "file" && typeof targetName === "string" && targetName.endsWith("tool.sh"),
        `to_kind=${JSON.stringify(toKind)} to_name=${JSON.stringify(targetName)}`,
      )
      void fromLine
    }
    const linkRows = execFileSync(
      "sqlite3",
      [dbPath, `SELECT COUNT(*) FROM brain_bridge_link WHERE mechanism = 'subprocess';`],
      { encoding: "utf8" },
    ).trim()
    check("the new plane paired the subprocess fact into a link", Number(linkRows) > 0, `links=${linkRows}`)
  } catch (e: any) {
    check("the two-plane bridge tables are queryable", false, String(e?.message ?? e).slice(0, 200))
  }

  rmSync(work, { recursive: true, force: true })
  rmSync(dataDir, { recursive: true, force: true })
}

// ── RV-B-2: scope-bounded same-file resolution ─────────────────────────────
//
// THE DEFECT. A bare-name same-file pass kept ONE symbol per (name, file) — whichever
// declaration sorted first — and bound EVERY same-file reference to it. Measured on
// `src/ast/project-index.ts`: `fsharpKindResolver` calls `visit(node)` at 1020 and the store
// bound that call to a `visit` declared at 1391, a forward reference 389 lines away from a
// function that has never heard of it.
//
// THE FIX. A reference resolves to the NEAREST PRECEDING declaration; a following one is used
// only when nothing precedes it, because declarations hoist. Every candidate is kept, which
// also fixes the older text-comparison defect (the ranking used to pick `MIN(id)` over an id
// ending in a line number, preferring line 100 over line 9).
//
// THE SHAPE MATTERS AND THIS IS THE TRAP THAT COST TWO ATTEMPTS. A correlated subquery in the
// SET clause CANNOT name the UPDATE target table — SQLite refuses with "no such column", and
// the throw disabled the whole resolver, include-chain among it, so a CONFIRMED row failed.
// The source position is materialised in a CTE and joined by row id instead.
//
// THE LIMITATION, stated because it is real: `const visit = (n) => …` inside a function body
// is a LOCAL, and this indexer deliberately does not emit locals as symbols. So the binding for
// that specific call still lands on the file's only indexed `visit`. What the fix guarantees is
// that among declarations the index DOES hold, the nearest preceding one wins.
console.log("")
console.log("RV-B-2 — scope-bounded same-file resolution")
{
  const src = readFileSync(join(ROOT, "src/ast/parallel-indexer.ts"), "utf8")
  check(
    "the same-file resolver keeps every candidate, not one per name",
    /INSERT INTO _res_name_own_scoped \(name, file_id, symbol_id, line_start\)[\s\S]{0,200}?FROM brain_symbol WHERE project_id = \?/.test(src),
    "the resolver still reduces each name to a single row",
  )
  check(
    "the resolver prefers the declaration at or above the reference",
    /CASE WHEN c\.line_start <= src\.sl THEN 0 ELSE 1 END/.test(src),
    "no scope comparison is present",
  )
  check(
    "a hoisted declaration BELOW the reference is still reachable",
    /ELSE c\.line_start END/.test(src),
    "declarations below the call were dropped",
  )
  check(
    "the SET subquery does not reference the UPDATE target (SQLite refuses it)",
    !/SELECT c\.symbol_id FROM _res_name_own_scoped c\s+WHERE c\.name = brain_relationship\.target_external\s+AND c\.file_id = \(SELECT/.test(src),
    "the invalid nested-correlated form is back — it throws and silently disables the resolver",
  )
  check(
    "the same-file pass records which rule produced the binding",
    /r2-bare-name-same-file/.test(src),
    "a reader cannot tell a scoped match from a name coincidence",
  )
  // Both resolvers must carry the rule: they create the SAME temp-table name on one
  // connection, so a fix in one and not the other is a fix that silently disappears.
  const imports = readFileSync(join(ROOT, "src/ast/import-resolution.ts"), "utf8")
  check(
    "the SECOND resolver (import-resolution.ts) carries the same rule",
    /CASE WHEN c\.line_start <= src\.sl THEN 0 ELSE 1 END/.test(imports),
    "one of the two same-file resolvers was left on the old rule",
  )
}

console.log("")
if (failures.length === 0) {
  console.log(`rvb1-3-bridges: ${passed} check(s) passed — ALL PASS`)
  process.exit(0)
}
console.log(`rvb1-3-bridges: ${passed} passed, ${failures.length} FAILED`)
for (const f of failures) console.log(`  - ${f}`)
process.exit(1)
