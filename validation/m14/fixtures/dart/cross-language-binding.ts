/**
 * CROSS-LANGUAGE BINDING — the dart control for the P02 gate's label coverage.
 *
 * THE DEFECT THIS PINS. The shared resolver refused a cross-language binding only for
 * `imports`/`calls`/`instantiates`. A Dart member READ was outside that list, so a Dart
 * `.png` read bound to a JavaScript file's `png` symbol by name alone, was stored with
 * `is_cross_language = 1`, confidence 0.5 and `bindingBasis: name-only`, and was traversed
 * by the graph. Measured on the live ProxiCall index: 1,028 such rows from dart sources
 * (`uses` 774 JS / 84 py / 51 ts / 31 tsx / 28 bash / 3 sql, `renders` 43 ts + 1 tsx,
 * `implements` 12 JS).
 *
 * WHAT IS ASSERTED (each arm is a separate project so the index is clean):
 *   A  dart `uses` of `raw.png` does NOT bind to a JavaScript `png`      (the fix)
 *   B  dart `calls raw.round()` does NOT bind to a JavaScript `round`    (already gated)
 *   C  a SAME-LANGUAGE dart read still binds (`Box.size`)                (control)
 *   D  a DECLARED pair still binds (ts `helper()` from a js module)      (exemption)
 *   E  MUTANT: with the policy disabled, the dart `uses` binding REAPPEARS — proving
 *      arm A is the policy and not an unrelated change
 *
 * Run: npx tsx validation/m14/fixtures/dart/cross-language-binding.ts
 * Exit: 0 pass · 1 a binding is wrong · 2 the harness could not index.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..")
const nodeRequire = createRequire(import.meta.url)
const Database = nodeRequire("better-sqlite3")

const WORK = mkdtempSync(join(ROOT, ".tools/dart-cross-language-"))
process.env.BB_DATA_DIR = join(WORK, "bbdata")
let failures = 0
const check = (label: string, ok: boolean, detail = ""): void => {
  if (!ok) { failures++; console.error(`FAIL ${label}${detail ? ` — ${detail}` : ""}`) }
  else console.log(`ok   ${label}`)
}

type Row = { type: string; targetName: string | null; targetId: string | null; srcLang: string; tgtLang: string | null }

async function indexProject(name: string, files: Record<string, string>): Promise<{ db: any; projectId: string }> {
  const dir = join(WORK, name)
  for (const [rel, content] of Object.entries(files)) {
    const p = join(dir, rel)
    mkdirSync(dirname(p), { recursive: true })
    writeFileSync(p, content)
  }
  const mod = await import(pathToFileURL(join(ROOT, "src/ast/parallel-indexer.ts")).href)
  const cli = await import(pathToFileURL(join(ROOT, "src/cli/index.ts")).href)
  const projectId = (cli.getProjectId as (p: string) => string)(dir)
  await (mod as any).indexProjectParallel(projectId as never, dir, { skipPostProcessing: false })
  const db = new Database(join(process.env.BB_DATA_DIR!, "projects", projectId, "brain.db"), { readonly: true })
  return { db, projectId }
}

function rows(db: any, type: string, target: string): Row[] {
  return db.prepare(`
    SELECT r.relationship_type AS type, COALESCE(ts.name, r.target_external) AS targetName,
           r.target_symbol_id AS targetId,
           COALESCE(sf.language,'') AS srcLang, COALESCE(tf.language,'') AS tgtLang
    FROM brain_relationship r
    LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
    LEFT JOIN brain_file sf ON sf.id = ss.file_id
    LEFT JOIN brain_symbol ts ON ts.id = r.target_symbol_id
    LEFT JOIN brain_file tf ON tf.id = ts.file_id
    WHERE r.relationship_type = ? AND COALESCE(ts.name, r.target_external) = ?
  `).all(type, target) as Row[]
}

const DART_MEMBER_READ = `void f(dynamic raw) { print(raw.png); }\n`
const DART_CALL = `void f(dynamic raw) { print(raw.round()); }\n`
const JS_DECLS = `export function png() { return 1 }\nexport function round(x) { return x }\n`

// ---- A + B: the dart project's reads/calls must not cross into JavaScript.
{
  const { db } = await indexProject("dart-vs-js", {
    "lib/a.dart": DART_MEMBER_READ + DART_CALL,
    "web/b.js": JS_DECLS,
  })
  const uses = rows(db, "uses", "png")
  const calls = rows(db, "calls", "round")
  check("A dart `uses raw.png` has NO cross-language binding", uses.every((r) => r.targetId === null),
    JSON.stringify(uses))
  check("B dart `calls raw.round()` has NO cross-language binding", calls.every((r) => r.targetId === null),
    JSON.stringify(calls))
  db.close()
}

// ---- C: same-language binding survives (a dart read resolves to a dart declaration).
{
  const { db } = await indexProject("dart-same", {
    "lib/a.dart": `class Box { int size = 0; }\nvoid g(Box b) { print(b.size); }\n`,
  })
  const uses = rows(db, "uses", "size")
  check("C same-language dart read still binds (Box.size)", uses.some((r) => r.targetId !== null && r.tgtLang === "dart"),
    JSON.stringify(uses))
  db.close()
}

// ---- D: the declared ts|js pair is exempt (a ts call into a js module still binds).
{
  const { db } = await indexProject("ts-vs-js", {
    "web/a.ts": `import { helper } from "./b.js"\nexport const x = helper()\n`,
    "web/b.js": `export function helper() { return 1 }\n`,
  })
  const calls = rows(db, "calls", "helper")
  check("D declared ts|js pair still binds", calls.some((r) => r.targetId !== null && r.tgtLang === "javascript"),
    JSON.stringify(calls) + " project=" + JSON.stringify((db.prepare("select r.relationship_type t, COALESCE(ts.name,r.target_external) n, r.target_symbol_id id, tf.language tl from brain_relationship r left join brain_symbol ts on ts.id=r.target_symbol_id left join brain_file tf on tf.id=ts.file_id").all())))
  db.close()
}

// ---- E: MUTANT — disable the policy; the dart uses binding must reappear.
{
  const indexer: any = await import(pathToFileURL(join(ROOT, "src/ast/parallel-indexer.ts")).href)
  const prev = indexer.P02_BINDING_POLICY.enabled
  indexer.P02_BINDING_POLICY.enabled = false
  try {
    const { db } = await indexProject("dart-vs-js-mutant", {
      "lib/a.dart": DART_MEMBER_READ,
      "web/b.js": JS_DECLS,
    })
    const uses = rows(db, "uses", "png")
    check("E MUTANT (policy off): the dart uses binding REAPPEARS", uses.some((r) => r.targetId !== null && r.tgtLang === "javascript"),
      JSON.stringify(uses))
    db.close()
  } finally {
    indexer.P02_BINDING_POLICY.enabled = prev
  }
}

if (!process.env.BB_KEEP) rmSync(WORK, { recursive: true, force: true })
else console.log("kept", WORK)
if (failures === 0) {
  console.log("PASS cross-language binding — dart reads/calls refuse a language jump, same-language and declared-pair controls hold, and the mutant reproduces the defect")
  process.exit(0)
}
process.exit(1)
