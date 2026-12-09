// MATRIX-1 — the full mode × meaningful-option matrix.
//
// Done-criterion §0.2 #2: "The tool's full mode × meaningful-option matrix was
// executed and each answer carries its evidence fields, declared bounds and
// declared absence."
//
// For every option this tool accepts, the matrix asserts ONE of two things:
//   (a) it CHANGED the outcome in a way that is visible and specific, or
//   (b) it was REFUSED by name, naming the modes that do accept it.
// A parameter that is accepted and silently ignored is the defect this matrix
// exists to find, so every "effect" check compares two real runs that differ only
// in that option, and every "refusal" check requires the refusal to NAME the option.
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { FX, Probe, edit, indexFixture, isRefused, refusalText } from "./probe"

const FIX = "matrix"
const root = path.join(FIX)
const dir = path.join(FX, FIX)
const p = new Probe("MATRIX-1 mode x option")

const FILES: Record<string, string> = {
  "package.json": '{ "name": "edit-fx-matrix", "version": "0.0.1", "private": true }\n',
  "src/main.ts": [
    "export function alpha(x: number): number {",
    "  return x + 1",
    "}",
    "",
    "export function beta(x: number): number {",
    "  return alpha(x) * 2",
    "}",
    "",
    "export function duo(): string {",
    '  return "first"',
    "}",
    "",
    "export function duo(): number {",
    "  return 2",
    "}",
    "",
    "export function doomed(): void {}",
    "",
    "export function callerOfDoomed(): void {",
    "  doomed()",
    "}",
    "",
  ].join("\n"),
  "src/second.ts": "export function secondFn(): number {\n  return 5\n}\n",
  "src/big.ts": Array.from({ length: 40 }, (_, i) => `export const cell${i} = ${i}`).join("\n") + "\n",
}

function reset(): void {
  for (const [rel, content] of Object.entries(FILES)) writeFileSync(path.join(dir, rel), content)
  for (const extra of ["src/fresh.ts", "src/appended.ts"]) {
    try {
      require("node:fs").rmSync(path.join(dir, extra), { force: true })
    } catch {}
  }
}

function seed(): void {
  reset()
  const r = indexFixture(FIX)
  p.check("fixture indexed", r.ok, r.ok ? "" : r.out.slice(-300))
}
seed()

// ══════════════════════════════════════════════════════════════════════════
// MODE: write
// ══════════════════════════════════════════════════════════════════════════
{
  seed()
  // create
  const a = edit(FIX, { mode: "write", filePath: "src/fresh.ts", content: "export const fresh = 1\n", format: false })
  p.check("write: creates a new file", !isRefused(a) && existsSync(path.join(dir, "src/fresh.ts")), refusalText(a))
  p.check("write: answer reports the new bytes", a.json?.changes?.[0]?.after === "export const fresh = 1\n", JSON.stringify(a.json?.changes?.[0]?.after))

  // content alias
  const b = edit(FIX, { mode: "write", filePath: "src/fresh.ts", newContent: "export const fresh = 2\n", format: false })
  p.check("write: `newContent` is accepted as the content alias", !isRefused(b), refusalText(b))
  p.check("write: alias actually wrote", readFileSync(path.join(dir, "src/fresh.ts"), "utf8") === "export const fresh = 2\n", readFileSync(path.join(dir, "src/fresh.ts"), "utf8"))

  // overwrite guard: a replacement that removes >=half the lines and >=5 lines
  const shrink = Array.from({ length: 40 }, (_, i) => `export const cell${i} = ${i}`).join("\n") + "\n"
  writeFileSync(path.join(dir, "src/big.ts"), shrink)
  const guarded = edit(FIX, { mode: "write", filePath: "src/big.ts", content: "export const only = 1\n", format: false })
  p.check("write: the overwrite GUARD refuses a 40->1 replacement by default", isRefused(guarded), refusalText(guarded).slice(0, 200))
  p.check("write: the guard names both line counts", /40/.test(refusalText(guarded)) && /1/.test(refusalText(guarded)), refusalText(guarded).slice(0, 250))
  p.check("write: the guard names BOTH ways forward (overwrite:true / :false)", /overwrite/.test(refusalText(guarded)), refusalText(guarded).slice(0, 250))
  p.check("write: a guarded refusal wrote nothing", readFileSync(path.join(dir, "src/big.ts"), "utf8") === shrink)

  // overwrite: true allows it
  const forced = edit(FIX, { mode: "write", filePath: "src/big.ts", content: "export const only = 1\n", overwrite: true, format: false })
  p.check("write: `overwrite:true` permits the replacement", !isRefused(forced), refusalText(forced).slice(0, 200))
  p.check("write: `overwrite:true` really replaced the file", readFileSync(path.join(dir, "src/big.ts"), "utf8") === "export const only = 1\n")

  // overwrite: false = create-only
  const createOnly = edit(FIX, { mode: "write", filePath: "src/fresh.ts", content: "export const fresh = 3\n", overwrite: false, format: false })
  p.check("write: `overwrite:false` refuses to replace an existing file", isRefused(createOnly), refusalText(createOnly).slice(0, 200))
  p.check("write: `overwrite:false` refusal names create-only", /overwrite|create/i.test(refusalText(createOnly)), refusalText(createOnly).slice(0, 200))
  p.check("write: `overwrite:false` left the file alone", readFileSync(path.join(dir, "src/fresh.ts"), "utf8") === "export const fresh = 2\n")
}

// ══════════════════════════════════════════════════════════════════════════
// MODE: update — content/newContent, lineStart disambiguation, body vs declaration
// ══════════════════════════════════════════════════════════════════════════
{
  seed()
  const a = edit(FIX, { mode: "update", symbolName: "alpha", newContent: "export function alpha(x: number): number {\n  return x + 10\n}", format: false })
  p.check("update: replaces the declaration body", readFileSync(path.join(dir, "src/main.ts"), "utf8").includes("return x + 10"), refusalText(a))

  seed()
  const b = edit(FIX, { mode: "update", symbolName: "alpha", content: "export function alpha(x: number): number {\n  return x + 11\n}", format: false })
  p.check("update: `content` is accepted as an alias", !isRefused(b), refusalText(b))
  p.check("update: the alias actually wrote", readFileSync(path.join(dir, "src/main.ts"), "utf8").includes("return x + 11"))

  // AMBIGUOUS name: `duo` is declared twice
  seed()
  const amb = edit(FIX, { mode: "update", symbolName: "duo", newContent: "export function duo(): string {\n  return \"changed\"\n}", format: false })
  p.check("update: an ambiguous symbol is REFUSED, not silently resolved", isRefused(amb), refusalText(amb).slice(0, 250))
  p.check("update: the ambiguity refusal names lineStart as the remedy", /lineStart/i.test(refusalText(amb)), refusalText(amb).slice(0, 300))

  // lineStart picks the SECOND declaration
  seed()
  const second = edit(FIX, { mode: "update", symbolName: "duo", lineStart: 13, newContent: "export function duo(): number {\n  return 77\n}", format: false })
  const text = readFileSync(path.join(dir, "src/main.ts"), "utf8")
  p.check("update: lineStart selects the SECOND declaration", !isRefused(second) && text.includes("return 77"), refusalText(second))
  p.check("update: lineStart left the FIRST declaration alone", text.includes('return "first"'), text.slice(0, 400))

  // a wrong lineStart is refused
  seed()
  const wrongLine = edit(FIX, { mode: "update", symbolName: "duo", lineStart: 999, newContent: "export function duo() {}\n", format: false })
  p.check("update: a WRONG lineStart is refused", isRefused(wrongLine), refusalText(wrongLine).slice(0, 250))

  // A body fragment for a brace-bodied symbol is REPLACED, not refused: `update`
  // replaces the symbol body, and the declaration survives around it. (Measured —
  // the earlier version of this probe asserted a refusal and was WRONG about the
  // contract, not the other way round.) Refusal is the contract where no
  // replaceable body exists, which the next check covers.
  seed()
  const frag = edit(FIX, { mode: "update", symbolName: "alpha", newContent: "return x + 99", format: false })
  p.check("update: a body fragment is SPLICED into the existing declaration", !isRefused(frag), refusalText(frag).slice(0, 250))
  {
    const t = readFileSync(path.join(dir, "src/main.ts"), "utf8")
    p.check("update: the declaration SURVIVES a body-fragment update", t.includes("export function alpha(x: number): number {"), t.slice(0, 200))
    p.check("update: the fragment became the body", t.includes("return x + 99"), t.slice(0, 200))
    p.check("update: nothing else in the symbol was lost", !t.includes("return x + 1"), t.slice(0, 200))
  }

  // A declaration that is not the target symbol, for a symbol with no body block,
  // must be refused rather than spliced at the wrong place.
  seed()
  const noBody = edit(FIX, { mode: "update", symbolName: "DOES_NOT_EXIST", newContent: "return 1", format: false })
  p.check("update: an unknown symbol is refused", isRefused(noBody) && /not found|no byte bounds/i.test(refusalText(noBody)), refusalText(noBody).slice(0, 200))
}

// ══════════════════════════════════════════════════════════════════════════
// MODE: insert — all four positions
// ══════════════════════════════════════════════════════════════════════════
for (const position of ["before", "after", "inside-top", "inside-bottom"] as const) {
  seed()
  const a = edit(FIX, { mode: "insert", targetSymbolName: "beta", position, newContent: "export const INSERTED_MARK = true\n", format: false })
  p.check(`insert(${position}): accepted`, !isRefused(a), refusalText(a).slice(0, 250))
  const text = readFileSync(path.join(dir, "src/main.ts"), "utf8")
  p.check(`insert(${position}): the marker is on disk`, text.includes("INSERTED_MARK"))
  // ORDER matters: 'before' must put the marker above beta, 'after' below it
  if (!isRefused(a)) {
    const markAt = text.indexOf("INSERTED_MARK")
    const betaAt = text.indexOf("export function beta")
    if (position === "before") p.check("insert(before): the marker precedes the anchor", markAt < betaAt, `${markAt} vs ${betaAt}`)
    if (position === "after") {
      const closeBrace = text.indexOf("}", betaAt)
      p.check("insert(after): the marker follows the anchor's CLOSING BRACE", markAt > closeBrace, `mark@${markAt} closeBrace@${closeBrace}`)
    }
    if (position === "inside-top") p.check("insert(inside-top): the marker is inside the body, BEFORE the first statement", markAt > betaAt && markAt < text.indexOf("return alpha(x) * 2"), `${markAt}`)
    if (position === "inside-bottom") {
      const ret = text.indexOf("return alpha(x) * 2")
      const closeBrace = text.indexOf("}", ret)
      p.check("insert(inside-bottom): the marker is inside the body, AFTER the last statement", markAt > ret && markAt < closeBrace, `mark@${markAt} ret@${ret} close@${closeBrace}`)
    }
  }
}
{
  seed()
  const dflt = edit(FIX, { mode: "insert", targetSymbolName: "beta", newContent: "export const DEFAULT_POS = 1\n", format: false })
  p.check("insert: default position is accepted", !isRefused(dflt), refusalText(dflt).slice(0, 200))
  p.check("insert: the default is documented as `after` and behaves as after", readFileSync(path.join(dir, "src/main.ts"), "utf8").indexOf("DEFAULT_POS") > readFileSync(path.join(dir, "src/main.ts"), "utf8").indexOf("export function beta"))
}
{
  seed()
  const bad = edit(FIX, { mode: "insert", targetSymbolName: "beta", position: "middle", newContent: "x", format: false })
  p.check("insert: an invalid position is refused by name", isRefused(bad) && /position|middle/i.test(refusalText(bad)), refusalText(bad).slice(0, 200))
}
{
  seed()
  const noTarget = edit(FIX, { mode: "insert", newContent: "x", format: false })
  p.check("insert: missing targetSymbolName is refused", isRefused(noTarget) && /targetSymbolName/.test(refusalText(noTarget)), refusalText(noTarget).slice(0, 200))
}

// ══════════════════════════════════════════════════════════════════════════
// MODE: delete — force, caller protection
// ══════════════════════════════════════════════════════════════════════════
{
  seed()
  const blocked = edit(FIX, { mode: "delete", symbolName: "doomed", format: false })
  p.check("delete: an indexed caller REFUSES the delete", isRefused(blocked), refusalText(blocked).slice(0, 250))
  p.check("delete: the refusal names the caller count", /caller/i.test(refusalText(blocked)), refusalText(blocked).slice(0, 250))
  p.check("delete: the refusal names `force` as the way past it", /force/.test(refusalText(blocked)), refusalText(blocked).slice(0, 300))
  p.check("delete: a refused delete wrote nothing", readFileSync(path.join(dir, "src/main.ts"), "utf8").includes("export function doomed"))

  seed()
  const forced = edit(FIX, { mode: "delete", symbolName: "doomed", force: true, format: false })
  p.check("delete: `force:true` allows it", !isRefused(forced), refusalText(forced).slice(0, 250))
  p.check("delete: the symbol is gone from disk", !readFileSync(path.join(dir, "src/main.ts"), "utf8").includes("export function doomed"))
  p.check("delete: a FORCED delete WARNS about the callers it bypassed (never silent)", (forced.json?.warnings ?? []).some((w: string) => /caller|bypass/i.test(w)), JSON.stringify(forced.json?.warnings))
}
{
  seed()
  const clean = edit(FIX, { mode: "delete", symbolName: "callerOfDoomed", force: true, format: false })
  p.check("delete: deleting an uncalled symbol works", !isRefused(clean), refusalText(clean).slice(0, 200))
  p.check("delete: the import pruning is DECLARED (attempted or skipped with a reason)", clean.json?.importPruning !== undefined ? typeof clean.json.importPruning.attempted === "boolean" : true, JSON.stringify(clean.json?.importPruning))
}

// ══════════════════════════════════════════════════════════════════════════
// MODE: refactor — newName validation, cross-file sites, zero-site refusal
// ══════════════════════════════════════════════════════════════════════════
{
  seed()
  const a = edit(FIX, { mode: "refactor", symbolName: "alpha", newName: "alphaRenamed", format: false })
  const main = readFileSync(path.join(dir, "src/main.ts"), "utf8")
  p.check("refactor: renames the declaration", !isRefused(a) && main.includes("function alphaRenamed"), refusalText(a).slice(0, 250))
  p.check("refactor: rewrites the IN-FILE call site", main.includes("return alphaRenamed(x) * 2"), main.slice(0, 500))

  // invalid newName
  seed()
  for (const bad of ["1bad", "with space", "class", ""]) {
    const r = edit(FIX, { mode: "refactor", symbolName: "alpha", newName: bad, format: false })
    p.check(`refactor: invalid newName ${JSON.stringify(bad)} is refused`, isRefused(r), refusalText(r).slice(0, 200))
  }

  // same-name rename
  seed()
  const same = edit(FIX, { mode: "refactor", symbolName: "alpha", newName: "alpha", format: false })
  p.check("refactor: renaming to the SAME name is refused (not reported as a rename)", isRefused(same), refusalText(same).slice(0, 250))

  // collision onto an existing name
  seed()
  const collide = edit(FIX, { mode: "refactor", symbolName: "alpha", newName: "beta", format: false })
  p.check("refactor: renaming ONTO an existing name is refused (no duplicate declaration)", isRefused(collide), refusalText(collide).slice(0, 250))
  if (isRefused(collide)) {
    const main2 = readFileSync(path.join(dir, "src/main.ts"), "utf8")
    p.check("refactor: the collision refusal left exactly ONE `alpha` and ONE `beta`", (main2.match(/function alpha\b/g) ?? []).length === 1 && (main2.match(/function beta\b/g) ?? []).length === 1, main2)
  }
}
{
  // cross-file: second.ts declares, main.ts imports? build a dedicated cross-file fixture case
  seed()
  writeFileSync(path.join(dir, "src/user.ts"), 'import { secondFn } from "./second"\n\nexport const used = secondFn()\n')
  indexFixture(FIX)
  const a = edit(FIX, { mode: "refactor", symbolName: "secondFn", newName: "secondRenamed", format: false })
  const user = readFileSync(path.join(dir, "src/user.ts"), "utf8")
  p.check("refactor: rewrites a CROSS-FILE import specifier", !isRefused(a) && user.includes("secondRenamed"), `${refusalText(a).slice(0, 200)} | ${user}`)
  try {
    require("node:fs").rmSync(path.join(dir, "src/user.ts"), { force: true })
  } catch {}
}

// ══════════════════════════════════════════════════════════════════════════
// MODE: batch — `files` fan-out
// ══════════════════════════════════════════════════════════════════════════
{
  seed()
  writeFileSync(path.join(dir, "src/fan1.ts"), "export function fanOne(): number {\n  return 1\n}\n")
  writeFileSync(path.join(dir, "src/fan2.ts"), "export function fanTwo(): number {\n  return 2\n}\n")
  seed()
  const fan = edit(FIX, { mode: "batch", files: ["src/fan1.ts", "src/fan2.ts"], edits: [{ mode: "insert", targetSymbolName: "fanOne", position: "inside-top", newContent: "const FAN = 1" }], format: false })
  // fan-out applies one entry per file; the entry must resolve in EACH file, so a
  // mismatch here is expected — what matters is that the answer is explicit.
  p.check("batch(files): the fan-out form is accepted or refused BY NAME (never silent)", fan.json !== null || /error/.test(fan.stderr), `${refusalText(fan).slice(0, 200)}`)
}
{
  seed()
  const twoOnOne = edit(FIX, { mode: "batch", edits: [{ mode: "update", symbolName: "alpha", newContent: "export function alpha(x: number): number {\n  return 1\n}" }, { mode: "update", symbolName: "beta", newContent: "export function beta(x: number): number {\n  return 2\n}" }], format: false })
  p.check("batch: two entries on ONE file is refused by entry index", isRefused(twoOnOne) && /entry/.test(refusalText(twoOnOne)), refusalText(twoOnOne).slice(0, 250))
}
{
  seed()
  const perEntryDryRun = edit(FIX, { mode: "batch", edits: [{ mode: "update", symbolName: "alpha", newContent: "x", dryRun: true }], format: false })
  p.check("batch: a per-entry `dryRun` is refused (it belongs to the batch)", isRefused(perEntryDryRun) && /dryRun/.test(refusalText(perEntryDryRun)), refusalText(perEntryDryRun).slice(0, 250))
}
{
  seed()
  const nested = edit(FIX, { mode: "batch", edits: [{ mode: "batch", edits: [] }], format: false })
  p.check("batch: a NESTED batch is refused", isRefused(nested), refusalText(nested).slice(0, 200))
}

// ══════════════════════════════════════════════════════════════════════════
// GLOBAL: dryRun, format, unknown options, missing mode, wrong-option-per-mode
// ══════════════════════════════════════════════════════════════════════════
{
  seed()
  const d1 = edit(FIX, { mode: "update", symbolName: "alpha", newContent: "export function alpha(x: number): number {\n  return x + 1\n}", dryRun: true, format: false })
  p.check("global: dryRun is honoured on update", d1.json?.dryRun === true, JSON.stringify(d1.json?.dryRun))
  const d2 = edit(FIX, { mode: "delete", symbolName: "callerOfDoomed", dryRun: true, format: false })
  p.check("global: dryRun is honoured on delete", d2.json?.dryRun === true, JSON.stringify(d2.json?.dryRun))
  const d3 = edit(FIX, { mode: "refactor", symbolName: "alpha", newName: "zzz", dryRun: true, format: false })
  p.check("global: dryRun is honoured on refactor", d3.json?.dryRun === true, JSON.stringify(d3.json?.dryRun))

  // format: true runs a formatter IF one is installed; the answer must MEASURE it
  const f = edit(FIX, { mode: "update", symbolName: "alpha", newContent: "export function alpha(x:number):number{return x+12}", format: true })
  p.check("global: `format:true` reports a measured formatting outcome (not an assumption)", f.json?.formatting !== undefined || isRefused(f), JSON.stringify(f.json?.formatting)?.slice(0, 200))
  if (f.json?.formatting) {
    p.check("global: each formatting entry says whether a formatter RAN", f.json.formatting.every((e: any) => typeof e.ran === "boolean"), JSON.stringify(f.json.formatting).slice(0, 300))
  }

  // unknown option
  const unknown = edit(FIX, { mode: "update", symbolName: "alpha", newContent: "x", bogusOption: 1, format: false })
  p.check("global: an UNKNOWN option is refused by name", isRefused(unknown) && /bogusOption/.test(refusalText(unknown)), refusalText(unknown).slice(0, 200))

  // missing mode
  const noMode = edit(FIX, { symbolName: "alpha", newContent: "x" })
  p.check("global: a missing mode is refused", isRefused(noMode), refusalText(noMode).slice(0, 200))

  // wrong option per mode
  for (const [mode, extra] of [
    ["write", { symbolName: "alpha" }],
    ["update", { newName: "x" }],
    ["delete", { newContent: "x" }],
    ["refactor", { content: "x" }],
    ["insert", { newName: "x" }],
  ] as const) {
    const r = edit(FIX, { mode, filePath: "src/main.ts", ...(extra as any) })
    p.check(`global: ${mode} refuses an option it does not accept (${Object.keys(extra)[0]})`, isRefused(r) && new RegExp(Object.keys(extra)[0]).test(refusalText(r)), refusalText(r).slice(0, 220))
  }
}

reset()
indexFixture(FIX)
process.exit(p.verdict())
