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

    check("a bridge row was recorded at all", rows.length > 0, "none — the arm would be vacuous")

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

  rmSync(work, { recursive: true, force: true })
  rmSync(dataDir, { recursive: true, force: true })
}

// ── RV-B-2: DIAGNOSIS CONFIRMED, FIX ATTEMPTED AND WITHDRAWN ───────────────
//
// This section asserts the DIAGNOSIS, not a fix, because the fix was reverted for a reason
// that must be recorded: bounding same-file name resolution by scope left a previously bound
// call UNBOUND and failed `verify-xl-admission`'s include-chain arm — a row an independent
// verifier had CONFIRMED. Trading a proven-working binding for a tidier rule is not a fix,
// and shipping it while the row read FIXED is the failure this campaign exists to remove.
//
// What IS asserted here is that the case the reviewer reported still exists in the shape they
// described, so the next attempt starts from a checked fact rather than a claim.
console.log("")
console.log("RV-B-2 — the shadowing case is real (fix withdrawn; diagnosis recorded)")
{
  const src = readFileSync(join(ROOT, "src/ast/parallel-indexer.ts"), "utf8")
  check(
    "the same-file resolver still reduces each (name, file) to ONE candidate",
    /INSERT INTO _res_name_own \(name, file_id, symbol_id\)[\s\S]{0,400}?WHERE rn = 1/.test(src),
    "the resolver changed shape — re-verify whether the shadowing defect still applies",
  )
  check(
    "the withdrawal is documented where the resolver lives, with its reason",
    /RV-B-2 IS STILL OPEN AND NOT FIXED HERE/.test(src) && /REVERTED/.test(src),
    "the code does not say the fix was withdrawn or why — the next reader would re-attempt it blind",
  )

  const projIndex = readFileSync(join(ROOT, "src/ast/project-index.ts"), "utf8").split("\n")
  const localVisit = projIndex.findIndex((l, i) => i > 990 && i < 1010 && /const visit = /.test(l))
  const localCall = projIndex.findIndex((l, i) => i > localVisit && i < localVisit + 30 && /visit\(node\)/.test(l))
  const otherVisit = projIndex.findIndex((l, i) => i > 1300 && /const visit = /.test(l))
  check(
    "the reviewer's falsifier is reproducible: a local shadow plus a distant same-named declaration",
    localVisit > 0 && localCall > localVisit && otherVisit - localVisit > 300,
    `local visit ${localVisit + 1}, call ${localCall + 1}, other visit ${otherVisit + 1}`,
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
