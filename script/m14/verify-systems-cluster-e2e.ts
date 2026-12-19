/**
 * #384 — Systems-cluster e2e gate (M14.0.F9)
 *
 * Indexes a polyglot systems project (c + cpp + rust + go + zig) through the
 * real CLI and asserts:
 * 1. Symbols extracted and persisted per language
 * 2. Imports persisted per language (c/cpp includes, rust use, go import,
 *    zig @import)
 * 3. Cross-language edges (c -> cpp call via extern leaf-name resolution)
 * 4. Relationships (calls/uses/references) persisted per language
 *
 * Mirrors verify-web-cluster-e2e.ts (M14.0.F8) for the systems family.
 * The ledger Matrix-5 Systems row (PENDING -> #384) is closed by this gate.
 *
 * CLI: npx tsx script/m14/verify-systems-cluster-e2e.ts
 */
import * as fs from "fs"
import * as path from "path"
import { execSync } from "child_process"
import { createRequire } from "module"
const require = createRequire(import.meta.url)
const Database = require("better-sqlite3")

const ROOT = process.cwd()
const TMP = "/tmp/opencode/m14-systems-cluster"

function writeProject() {
  fs.rmSync(TMP, { recursive: true, force: true })
  fs.mkdirSync(path.join(TMP, "src"), { recursive: true })

  // c header + implementation
  fs.writeFileSync(path.join(TMP, "src", "math.h"),
    "#ifndef MATH_H\n#define MATH_H\n\ntypedef struct { int w; int h; } Rect;\nint rect_area(const Rect* r);\n\n#endif\n")
  // THE DECLARED CROSS-LANGUAGE BOUNDARY. `main.c` includes a C++ HEADER, so the store
  // holds an import record naming the other language's file — which is the `import-path`
  // mechanism. A bare `extern int run_engine(void);` is not one: it is a name with no
  // stored evidence of where it comes from, and the admission policy (18889baea) refuses
  // to call a name coincidence a cross-language fact. Measured before asserting: with this
  // include the engine flags `calls run_engine` as `import-path=1`; with the `extern` alone
  // it flags 0, no matter how the fixture is laid out.
  // DEFINED HERE, not merely declared: `inline` is the C++ idiom that lets a definition
  // live in a header, and it is what makes the C file's include name a file that
  // actually DEFINES the callee. Measured: with a bare declaration here and the body in
  // `engine.cpp` (a file the C translation unit never names) the call resolves to nothing
  // and no mechanism exists to record, so the flag cannot be set without guessing — which
  // is exactly what the admission policy forbids.
  fs.writeFileSync(path.join(TMP, "src", "engine.hpp"),
    '#ifndef ENGINE_HPP\n#define ENGINE_HPP\n\ninline int run_engine(void) {\n  return 7;\n}\n\n#endif\n')
  fs.writeFileSync(path.join(TMP, "src", "math.c"),
    '#include "math.h"\n#include <stdio.h>\n#include "engine.hpp"\n\nint rect_area(const Rect* r) {\n  return r->w * r->h;\n}\n\nint main(void) {\n  Rect r = { 3, 4 };\n  printf("%d\\n", rect_area(&r) + run_engine());\n  return 0;\n}\n')

  // cpp — provides run_engine (c-callable) + a class method.
  //
  // #612 follow-up: `Engine` and `Turbine` each declare a member named `width`,
  // so the file holds TWO symbols with the same name — the shape a `contains`
  // edge, which names its target by NAME alone, cannot disambiguate on its own.
  // Line 6 vs line 11 is deliberate: the store's old tiebreak compared the
  // symbol ids as TEXT ("...:width:11" < "...:width:6"), so BOTH edges landed
  // on line 11 and at most one of them could be right.
  //
  // #612 follow-up, the SOURCE half: a `contains` edge names its CONTAINER by
  // name too, and the store's in-memory name lookup is first-wins — so a file
  // that repeats a container name resolves the edge to whichever declaration
  // came first. Two same-named structs in two namespaces is the legal C++ shape
  // that repeats one: only one of them can enclose the member's own line.
  fs.writeFileSync(path.join(TMP, "src", "engine.cpp"),
    '#include <string>\n#include "engine.hpp"\n\nclass Engine {\npublic:\n  int run() { return 7; }\n  int width;\n};\n\nclass Turbine {\npublic:\n  int width;\n};\n\nnamespace alpha {\nstruct Box { int w; };\n}\n\nnamespace beta {\nstruct Box { int h; };\n}\n\nint run_engine_via_engine(void) {\n  Engine e;\n  return e.run();\n}\n')

  // rust — use import + fn
  fs.writeFileSync(path.join(TMP, "src", "util.rs"),
    "use std::collections::HashMap;\n\npub fn hash_it() -> u32 {\n  let mut m: HashMap<&str, u32> = HashMap::new();\n  m.insert(\"a\", 1);\n  let v = m.get(\"a\").copied().unwrap_or(0);\n  v\n}\n")

  // go — import + struct/method + call
  fs.writeFileSync(path.join(TMP, "src", "calc.go"),
    'package main\n\nimport "fmt"\n\ntype Point struct {\n  X, Y float64\n}\n\nfunc (p Point) Len() float64 {\n  return p.X + p.Y\n}\n\nfunc Sqrt(x float64) float64 {\n  fmt.Println("sqrt")\n  return x\n}\n')

  // zig — @import + struct + fn with std call
  fs.writeFileSync(path.join(TMP, "src", "render.zig"),
    'const std = @import("std");\n\nconst Palette = struct {\n  fg: u8,\n  pub fn bright(self: *const Palette) u8 {\n    return self.fg + 1;\n  }\n};\n\npub fn render() void {\n  const p = Palette{ .fg = 200 };\n  std.debug.print("{d}\\n", .{p.bright()});\n}\n')
}

async function main() {
  writeProject()
  execSync("node bin/bb index " + TMP + " --force", { cwd: ROOT, stdio: "pipe" })

  // Resolve the index through the SAME helpers the CLI uses, so the gate reads
  // the DB the CLI actually wrote. The old form hard-coded `$HOME/.bb/projects/<sha1>`
  // and therefore read a stale/nonexistent DB whenever BB_DATA_DIR redirected the
  // CLI's store (read-only sandboxes especially) — measured: it silently graded an
  // old index with line 11/11 while the fresh index was correct.
  const { getProjectId } = await import("../../src/cli/index")
  const { BrainDatabase } = await import("../../src/brain/database")
  const dbPath = BrainDatabase.getDbPath(getProjectId(TMP))
  const db = new Database(dbPath, { readonly: true })

  const failures: string[] = []
  const expect = (cond: boolean, msg: string) => { if (!cond) failures.push(msg) }

  // 1. symbols persisted per systems language
  for (const lang of ["c", "cpp", "rust", "go", "zig"]) {
    const c = db.prepare(`SELECT COUNT(*) c FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE f.language=?`).get(lang) as any
    expect(Number(c.c) > 0, `symbols persisted for ${lang} (got ${c.c})`)
  }

  // 2. imports persisted per systems language
  for (const lang of ["c", "cpp", "rust", "go", "zig"]) {
    const c = db.prepare(`SELECT COUNT(*) c FROM brain_import bi JOIN brain_file f ON f.id=bi.file_id WHERE f.language=?`).get(lang) as any
    expect(Number(c.c) > 0, `imports persisted for ${lang} (got ${c.c})`)
  }

  // 3. cross-language edges: c main.c calls run_engine (defined in engine.cpp)
  //    -> leaf-name resolution across files must flag is_cross_language=1.
  // 3. cross-language edges: the C file's include of the C++ header is the recorded
  //    mechanism, and the call it licenses is what must be flagged. Asserting the flag
  //    ALONE would let a regression that stamps is_cross_language=1 on a name coincidence
  //    pass this gate, so the mechanism is asserted with it — and the row must be the
  //    c->cpp call the fixture's own comment names, not a bystander.
  const xl = db
    .prepare(
      `SELECT r.relationship_type t, r.target_external te, r.bridge_mechanism bm,
              f1.language l1, f2.language l2
         FROM brain_relationship r
         LEFT JOIN brain_symbol s1 ON s1.id = r.source_symbol_id
         LEFT JOIN brain_symbol s2 ON s2.id = r.target_symbol_id
         LEFT JOIN brain_file f1 ON f1.id = s1.file_id
         LEFT JOIN brain_file f2 ON f2.id = s2.file_id
        WHERE r.is_cross_language = 1`,
    )
    .all() as Array<{ t: string; te: string; bm: string | null; l1: string; l2: string }>
  const runEngine = xl.find(r => r.t === "calls" && r.te === "run_engine" && r.l1 === "c" && r.l2 === "cpp")
  expect(!!runEngine, `cross-language c->cpp run_engine call is flagged (got ${JSON.stringify(xl)})`)
  expect(
    runEngine?.bm === "import-path",
    `that edge names its mechanism (got ${JSON.stringify(runEngine?.bm)}; the include is the record, so import-path is the only truthful value)`,
  )
  expect(
    xl.every(r => r.bm),
    `no flagged row is missing a mechanism (got ${JSON.stringify(xl.filter(r => !r.bm))})`,
  )

  // 4. relationships persisted per systems language (source symbols carry
  //    the file; external-source edges are excluded from the per-language
  //    count but still exist in the table)
  for (const lang of ["c", "cpp", "rust", "go", "zig"]) {
    const c = db.prepare(`SELECT COUNT(*) c FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id JOIN brain_file f ON f.id=s.file_id WHERE f.language=?`).get(lang) as any
    expect(Number(c.c) > 0, `relationships persisted for ${lang} (got ${c.c})`)
  }

  // 5. #612 follow-up: a `contains` edge names its TARGET by NAME, and the
  //    members containment is built from are exactly the names a file repeats
  //    (every constructor normalizes to `constructor`, every class may declare
  //    `width`). The edge carries the CHILD's naming line (#921), and that line
  //    is the only anchor that says WHICH same-named member it meant. Assert the
  //    resolved target sits on it — which forces the two `width` edges to
  //    different rows, since the two members are on different lines.
  const widthEdges = db.prepare(`
    SELECT s.name sname, r.line_number rline, t.line_start tline
      FROM brain_relationship r
      JOIN brain_symbol s ON s.id = r.source_symbol_id
      JOIN brain_symbol t ON t.id = r.target_symbol_id
      JOIN brain_file f ON f.id = s.file_id
     WHERE r.relationship_type = 'contains' AND t.name = 'width' AND f.id = t.file_id`).all() as any[]
  expect(widthEdges.length >= 2, `same-named members of two classes produce a contains edge each (got ${widthEdges.length})`)
  for (const e of widthEdges) {
    expect(
      e.rline === e.tline,
      `contains target resolved on the edge's own line (${e.sname} contains width: edge line ${e.rline}, resolved target line ${e.tline})`,
    )
  }
  expect(
    new Set(widthEdges.map((e) => e.tline)).size === widthEdges.length,
    `the two same-named members resolved to DIFFERENT symbols (got lines ${widthEdges.map((e) => e.tline).join(",")})`,
  )

  // 6. #612 follow-up, the SOURCE half. `alpha::Box` and `beta::Box` are two
  //    same-file symbols sharing one name, so the name lookup alone cannot tell
  //    them apart; the edge's own line can, because a `contains` edge asserts
  //    ENCLOSURE — the child it names sits inside the container it means. Assert
  //    the stored source's extent covers the child's line, and that the two
  //    members did not both land on one container.
  const boxEdges = db.prepare(`
    SELECT s.name sname, s.line_start sline, COALESCE(s.line_end, s.line_start) send,
           r.line_number rline, t.name tname, t.line_start tline
      FROM brain_relationship r
      JOIN brain_symbol s ON s.id = r.source_symbol_id
      JOIN brain_symbol t ON t.id = r.target_symbol_id
      JOIN brain_file f ON f.id = s.file_id
     WHERE r.relationship_type = 'contains' AND s.name = 'Box' AND f.id = t.file_id`).all() as any[]
  expect(boxEdges.length >= 2, `both same-named containers carry a contains edge (got ${boxEdges.length})`)
  for (const e of boxEdges) {
    expect(
      e.rline === null || (e.sline <= e.rline && e.send >= e.rline),
      `contains source ENCLOSES the child its edge carries (${e.sname}@${e.sline}-${e.send} contains ${e.tname} at line ${e.rline})`,
    )
  }
  expect(
    new Set(boxEdges.map((e) => e.sline)).size === boxEdges.length,
    `the two same-named containers resolved to DIFFERENT sources (got starts ${boxEdges.map((e) => e.sline).join(",")})`,
  )
  //    The same enclosure decides the STRUCTURAL owner the store emits its own
  //    `contains` edge from — a name lookup cannot tell the two `Box`es apart
  //    either, so each member's owner must be the box that covers its line.
  const boxMembers = db.prepare(`
    SELECT s.name child, s.line_start cline, o.name oname,
           o.line_start oline, COALESCE(o.line_end, o.line_start) oend
      FROM brain_symbol s
      JOIN brain_symbol o ON o.id = s.owner_symbol_id
      JOIN brain_file f ON f.id = s.file_id
     WHERE f.relative_path LIKE '%engine.cpp' AND s.name IN ('w', 'h')`).all() as any[]
  expect(boxMembers.length >= 2, `both members of the same-named containers carry an owner (got ${boxMembers.length})`)
  for (const m of boxMembers) {
    expect(
      m.oname === "Box" && m.oline <= m.cline && m.oend >= m.cline,
      `the structural owner of ${m.child}@${m.cline} ENCLOSES it (got ${m.oname}@${m.oline}-${m.oend})`,
    )
  }

  // evidence
  const { emitEvidence } = await import("./evidence-harness")
  emitEvidence({
    // M49 W8: this gate used to emit `M14.0.F9`, which the ledger's
    // gate-strengthening section and the honesty gate's F9 comment assign to the
    // defect-class probe battery. Two files claiming one identity meant the last
    // runner destroyed the other's evidence, and the systems sign-off cites
    // "M14.0.F9 systems-cluster e2e" — a claim whose evidence kept vanishing.
    // That claim moves to M14.0.SC1 (docs updated in the same wave).
    issueId: "M14.0.SC1",
    title: "Systems-cluster e2e gate",
    claimLevel: "L1",
    layers: ["cluster-e2e"],
    checks: [
      {
        id: "systems-cluster-e2e",
        description:
          "polyglot systems project (c/cpp/rust/go/zig) indexed via real CLI: symbols/imports/relationships per language, cross-language edges (c->cpp run_engine), two same-named members of one file resolving to distinct `contains` targets on the edge's own line, AND two same-named containers resolving to the container whose extent encloses the child (#612 follow-up, both halves of the containment rule)",
        status: failures.length ? ("fail" as const) : ("pass" as const),
      },
    ],
    limitations: [
      { description: "covers systems cluster (c, cpp, rust, go, zig); managed-OO/functional clusters still pending their gates" },
    ],
    data: { failures },
  })

  if (failures.length) {
    console.error("SYSTEMS CLUSTER E2E FAILED:\n" + failures.map(f => "  - " + f).join("\n"))
    process.exit(10)
  }
  console.log("systems-cluster e2e: symbols, imports, cross-language edges verified in brain.db for c/cpp/rust/go/zig")
}

main().catch(e => { console.error(e); process.exit(1) })