/**
 * cpp-name-shape-audit — a NAME IS A GRAPH KEY, and this fails when one is not.
 *
 * WHY THIS EXISTS. A property audit over a 45-file draw found **419 of 3,144 edge sources (13%)**
 * carrying quotes, spaces and parentheses: every macro-declared body's symbol was named after the
 * WHOLE INVOCATION (`TEST_CASE("sectioned body")`, `TEST(my_case, keeps_its_locals)`), because the
 * lane's #919 rule published "the heading text itself". A name that is not an identifier cannot be
 * addressed by a consumer, so every edge inside such a body — and every `contains` row from it —
 * named a key nothing could resolve. No fixture in the lane could see this: each one pinned a
 * handful of symbols, and a fixture that pins `name: 'TEST_CASE("x")'` pins the defect as a contract.
 *
 * THE RULE, and the TWO carve-outs, each measured rather than assumed:
 *   * an operator-function spelling (`operator new`, `operator==`) is the language's own name for a
 *     function and comes from an `operator_name` node — six rows on the draw;
 *   * an `imports` TARGET is a written include path (`errno.h`, `flutter/dart_plugin_registrar.h`),
 *     which the lane's contract makes a PATH on purpose (another module's header scope);
 *   * a `references` target may be NAMESPACE-QUALIFIED (`nlohmann::literals`, from `using namespace`;
 *     `::` is legal inside a name) and a `part_of` target is a FILE identity (`descriptor.pb`, the stem
 *     of `descriptor.pb.h`), which may carry dots for the same reason.
 * Each carve-out was found by this instrument's own run, in the order listed — 27, then 5, then 5 rows.
 *
 * WHAT IT DOES NOT CLAIM. It reads a STRIDE (default every 150th file) so it is a sample, not a
 * population; it says the sample it took and the rows it checked. It is a shape check, not a
 * correctness check: a well-shaped name can still be the wrong name (that is the fixtures' job).
 *
 * USAGE: bun run script/m14/cpp-name-shape-audit.ts [--stride=N] [--text] [--prove-red]
 *        EXIT 0 pass · 3 fail
 */
import * as fs from "node:fs"
import * as path from "node:path"

const ROOT = path.resolve((import.meta as any).dirname, "..", "..")
const argv = process.argv
const TEXT = argv.includes("--text")
const PROVE_RED = argv.includes("--prove-red")
const STRIDE = Number((argv.find((a) => a.startsWith("--stride=")) ?? "--stride=150").split("=")[1]) || 150
const CORPUS = process.env.BB_CORPUS_ROOT ?? path.join(ROOT, ".corpus")
const EXTS = [".cpp", ".cc", ".cxx", ".c++", ".hpp", ".hxx", ".ipp", ".inl", ".cu"]
const MAX_BYTES = 1024 * 1024

/** identifier-shaped, or an operator-function spelling (the language's own name for a function) */
export function nameShapeOk(name: string, opt?: { allowQualified?: boolean; allowFileLike?: boolean }): boolean {
  if (name.length === 0) return false
  if (name.startsWith("operator") && name.length > 8) return true
  if (opt?.allowFileLike && name.includes(".")) {
    // a FILE identity: dots are part of the stem (`descriptor.pb`), spaces and quotes are not
    for (const ch of name) if (ch === " " || ch === '"' || ch === "'" || ch === "(" || ch === ")" || ch === "\t") return false
    return true
  }
  if (opt?.allowQualified && name.includes("::")) {
    // a namespace-qualified name is a name: every segment must itself be identifier-shaped
    return name.split("::").every((seg) => seg.length > 0 && nameShapeOk(seg))
  }
  const first = name[0]
  const wordChar = (c: string) => (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || (c >= "0" && c <= "9") || c === "_" || c === "$"
  if (!((first >= "a" && first <= "z") || (first >= "A" && first <= "Z") || first === "_" || first === "$")) {
    // destructors are spelled `~Type`
    if (!(first === "~" && name.length > 1)) return false
  }
  for (const ch of name) if (!wordChar(ch) && ch !== "~") return false
  return true
}

function walk(d: string, out: string[]): void {
  let ents: fs.Dirent[]
  try { ents = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
  for (const e of ents) {
    if (e.name === ".git" || e.name === "node_modules") continue
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (EXTS.some((x) => e.name.endsWith(x))) out.push(p)
  }
}

const { getParser } = await import(path.join(ROOT, "script/m14/run-fixtures.ts"))
const mod: any = await import(path.join(ROOT, "src/ast/real-cpp-analyzer.ts"))
const parser: any = await getParser("cpp")

const files: string[] = []
walk(CORPUS, files)
files.sort()
const draw = files.filter((_, i) => i % STRIDE === 0)

const violations: Array<{ file: string; what: string }> = []
let checkedFiles = 0
let checkedRows = 0
let pathTargets = 0
for (const f of draw) {
  let src: string
  try { src = fs.readFileSync(f, "utf8") } catch { continue }
  if (src.length > MAX_BYTES) continue
  let r: any
  try {
    const tree: any = parser.parse(src)
    try { r = new mod.RealCppAnalyzer().analyze(tree.rootNode, src, path.basename(f)) } finally { tree.delete?.() }
  } catch (e: any) {
    violations.push({ file: path.basename(f), what: `analyzer threw: ${String(e?.message ?? e).slice(0, 80)}` })
    continue
  }
  checkedFiles++
  for (const s of r.symbols ?? []) {
    if (!nameShapeOk(String(s.name ?? ""))) violations.push({ file: path.basename(f), what: `symbol name ${JSON.stringify(s.name)} (${s.kind})` })
  }
  for (const e of r.relationships ?? []) {
    checkedRows++
    for (const end of ["source", "target"]) {
      const v = String(e[end] ?? "")
      const allowQualified = String(e.type) === "references"
      const allowFileLike = String(e.type) === "part_of" && end === "target"
      if (nameShapeOk(v, { allowQualified, allowFileLike })) continue
      // THE PATH CARVE-OUT: an `imports` target is the include specifier AS WRITTEN — a path, by contract.
      if (end === "target" && String(e.type) === "imports") { pathTargets++; continue }
      violations.push({ file: path.basename(f), what: `${e.type} ${end} ${JSON.stringify(v)}` })
    }
  }
}
if (PROVE_RED) violations.push({ file: "(control)", what: 'symbol name "TEST_CASE(\\"x\\")" (a deliberately bad name: the audit must fail here)' })

const report = {
  schemaVersion: 1,
  instrument: "script/m14/cpp-name-shape-audit.ts",
  corpus: CORPUS,
  stride: STRIDE,
  filesDrawn: draw.length,
  filesChecked: checkedFiles,
  relationshipRowsChecked: checkedRows,
  pathShapedImportTargets: pathTargets,
  rule: "every published symbol name and relationship endpoint is identifier-shaped, except an operator-function spelling",
  violations: violations.slice(0, 40),
  violationCount: violations.length,
  ok: violations.length === 0,
}
if (TEXT) {
  console.log(`cpp-name-shape-audit — ${checkedFiles} files checked (stride ${STRIDE} of ${files.length}), ${checkedRows} relationship rows · ${pathTargets} path-shaped imports target(s) exempt by contract`)
  if (violations.length === 0) console.log("PASS — every published name is identifier-shaped (operator spellings excepted)")
  else {
    console.log(`FAIL — ${violations.length} name-shape violation(s)`)
    for (const v of violations.slice(0, 12)) console.log(`  ${v.file}: ${v.what}`)
  }
} else console.log(JSON.stringify(report, null, 1))
if (violations.length > 0) process.exit(3)
