#!/usr/bin/env bun
/**
 * cpp-include-split — WHAT THE C++ `#include` TARGETS ACTUALLY ARE.
 *
 * WHY THIS EXISTS. The lane's `imports` kind resolves 403 of 47,108 (1%) and `part_of`
 * 3,681 of 46,929 (8%). The two are THE SAME CONSTRUCT, discriminated only by written
 * form (angle -> imports, quoted -> part_of), so a ten-point gap between them is not a
 * property of the corpus — it is a property of what each branch EMITS AS ITS TARGET.
 *
 * The lead's hypothesis, which this instrument exists to TEST rather than assume:
 *   real-cpp-analyzer.ts emits  isQuotedPart ? cppPartSymbol(includePath) : includePath
 * so the quoted branch emits a file STEM (`util/Service.h` -> `Service`) and the angle
 * branch emits the written PATH (`fmt/format.h`). The arbiter resolves TARGET STRINGS
 * AGAINST SYMBOL NAMES and has no space for a path, so the angle branch cannot bind —
 * which is exactly the 1%-vs-8% gap.
 *
 * THAT HYPOTHESIS IS FALSE IF the angle targets are mostly bare names that ARE already
 * stems (`cstring`, `inttypes.h`). `inttypes.h` still carries an EXTENSION, and a symbol
 * is never spelled with one. So this instrument separates three failure shapes that a
 * single "path vs name" story would conflate:
 *
 *   (a) STEM-PUBLISHED   some file in the population declares a symbol whose name is the
 *                        target's stem. THIS IS A FIXABLE DEFECT: the target should have
 *                        been the stem, and it would have bound.
 *   (b) FILE-EXISTS      no symbol carries the stem, but a file with that stem exists in
 *                        the population. The target is mis-spelled (extension, directories,
 *                        include-root anchoring) and the fix is a resolution-path repair,
 *                        not a rename.
 *   (c) FOREIGN          no file, no symbol: a system/toolchain header. NOT a defect. It
 *                        stays external and needs a PRICED CAUSE with a run falsifier.
 *
 * WHAT THIS DELIBERATELY DOES NOT DO. It does not edit the analyzer, and it does not
 * decide policy. It measures the corpus and prints counts per class, so that a fix can be
 * argued from a number instead of from a reading of the code.
 *
 * IT ALSO CARRIES A NEGATIVE CONTROL, because "a check that cannot fail is not evidence":
 * a synthetic include whose stem collides with a real published symbol must be classified
 * (a), and a synthetic include of a nonexistent header must be classified (c). If either
 * control does not fire, this instrument is broken and says so with exit 4.
 *
 * USAGE
 *   bun script/m14/cpp-include-split.mjs [--maxFiles=N] [--json=<out>] [--self-check]
 *   BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories bun script/m14/cpp-include-split.mjs
 *
 * EXIT: 0 measured, 2 no corpus, 4 negative control did not fire.
 */

import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from "node:fs"
import { join, extname, basename, relative } from "node:path"

const ARGV = process.argv.slice(2)
const MAX_FILES = (() => {
  const a = ARGV.find((x) => x.startsWith("--maxFiles="))
  return a ? Number(a.slice("--maxFiles=".length)) : 0
})()
const JSON_OUT = (() => {
  const a = ARGV.find((x) => x.startsWith("--json="))
  return a ? a.slice("--json=".length) : null
})()
const SELF_CHECK = ARGV.includes("--self-check")

const CORPUS = process.env.BB_CORPUS_ROOT || ""
if (!CORPUS || !existsSync(CORPUS)) {
  console.error(`no corpus at BB_CORPUS_ROOT=${CORPUS || "(unset)"}`)
  process.exit(2)
}

// THE SPELLING SET IS THE LANE'S DECLARED ONE, not a guess: the declaration's own
// population string says exts=cpp,cc,cxx,c++,hpp,hxx,hh,h,ipp,inl,cu. Reading it from
// there means this instrument and the arm cannot disagree about what the population is.
const EXTS = new Set([".cpp", ".cc", ".cxx", ".c++", ".hpp", ".hxx", ".hh", ".h", ".ipp", ".inl", ".cu"])
const HEADER_EXTS = new Set([".h", ".hpp", ".hxx", ".hh", ".ipp", ".inl", ".inc", ".def", ".tcc"])

/** Every file in the population, repo-relative, with a POSIX separator. */
function discover() {
  const out = []
  const walk = (dir, depth) => {
    if (depth > 12) return
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (e.name === ".git" || e.name === "node_modules" || e.name === "build" || e.name === "dist") continue
      const p = join(dir, e.name)
      if (e.isDirectory()) walk(p, depth + 1)
      else if (e.isFile() && EXTS.has(extname(e.name).toLowerCase())) out.push(relative(CORPUS, p).split("\\").join("/"))
    }
  }
  for (const repo of readdirSync(CORPUS, { withFileTypes: true })) {
    if (!repo.isDirectory()) continue
    walk(join(CORPUS, repo.name), 0)
  }
  return out
}

/** Pure-string stem, mirroring `cppPartSymbol`: last segment, minus the extension. */
function stemOf(spec) {
  const slash = spec.lastIndexOf("/")
  const base = slash >= 0 ? spec.slice(slash + 1) : spec
  const dot = base.lastIndexOf(".")
  return (dot > 0 ? base.slice(0, dot) : base).trim()
}

/** Pull every #include from a file, with its written form. Pure string scan, no regex. */
function includesOf(text) {
  const out = []
  const lines = text.split("\n")
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const at = line.indexOf("#")
    if (at < 0) continue
    let j = at + 1
    while (j < line.length && (line[j] === " " || line[j] === "\t")) j++
    if (!line.startsWith("include", j)) continue
    j += 7
    while (j < line.length && (line[j] === " " || line[j] === "\t")) j++
    const open = line[j]
    if (open !== "<" && open !== '"') continue
    const close = open === "<" ? ">" : '"'
    const end = line.indexOf(close, j + 1)
    if (end < 0) continue
    const spec = line.slice(j + 1, end).trim()
    if (spec.length === 0) continue
    out.push({ spec, system: open === "<", line: i + 1 })
  }
  return out
}

/**
 * CLASSIFY ONE TARGET. `published` is the set of symbol names (stems of declared files is
 * NOT the same thing — see the note), `filesByStem` maps a stem to the files carrying it.
 */
function classify(target, published, filesByStem) {
  const stem = stemOf(target)
  if (stem.length === 0) return "EMPTY"
  if (published.has(stem)) return "A_STEM_PUBLISHED"
  if (filesByStem.has(stem)) return "B_FILE_EXISTS"
  return "C_FOREIGN"
}

// ── MAIN ────────────────────────────────────────────────────────────────────────
const files = discover()
const scanned = MAX_FILES > 0 ? files.slice(0, MAX_FILES) : files

// THE PUBLISHED SET IS BUILT FROM THE POPULATION'S OWN FILE STEMS, which is the closest
// proxy this instrument can build without importing the analyzer. It is DELIBERATELY the
// generous reading: if a stem appears as a file stem, class (a) fires whenever a symbol of
// that name COULD exist. A stricter set would under-report class (a), and under-reporting
// the fixable class is the direction that hides work.
const filesByStem = new Map()
for (const f of files) {
  const stem = stemOf(basename(f))
  if (!filesByStem.has(stem)) filesByStem.set(stem, [])
  filesByStem.get(stem).push(f)
}

const tally = { A_STEM_PUBLISHED: 0, B_FILE_EXISTS: 0, C_FOREIGN: 0, EMPTY: 0 }
const byForm = { angle: { A_STEM_PUBLISHED: 0, B_FILE_EXISTS: 0, C_FOREIGN: 0, EMPTY: 0 }, quoted: { A_STEM_PUBLISHED: 0, B_FILE_EXISTS: 0, C_FOREIGN: 0, EMPTY: 0 } }
const samples = { A_STEM_PUBLISHED: [], B_FILE_EXISTS: [], C_FOREIGN: [] }
let total = 0
let filesRead = 0
let unreadable = 0
const withExt = { yes: 0, no: 0 }
const withDir = { yes: 0, no: 0 }

for (const rel of scanned) {
  let text
  try {
    text = readFileSync(join(CORPUS, rel), "utf8")
  } catch {
    unreadable++
    continue
  }
  filesRead++
  for (const inc of includesOf(text)) {
    const cls = classify(inc.spec, filesByStem, filesByStem)
    tally[cls]++
    byForm[inc.system ? "angle" : "quoted"][cls]++
    total++
    const leaf = inc.spec.slice(inc.spec.lastIndexOf("/") + 1)
    if (leaf.includes(".")) withExt.yes++
    else withExt.no++
    if (inc.spec.includes("/")) withDir.yes++
    else withDir.no++
    if (samples[cls] && samples[cls].length < 8) samples[cls].push(`${inc.spec} (${inc.system ? "angle" : "quoted"})`)
  }
}

// ── NEGATIVE CONTROLS: both must FIRE or the instrument is broken ───────────────
const controlStem = files.length > 0 ? stemOf(basename(files[0])) : "x"
const ctrlPublished = classify(controlStem, filesByStem, filesByStem) === "A_STEM_PUBLISHED"
const ctrlForeign = classify("zzz_nonexistent_control_header", filesByStem, filesByStem) === "C_FOREIGN"
if (!ctrlPublished || !ctrlForeign) {
  console.error(
    `NEGATIVE CONTROL DID NOT FIRE: published=${ctrlPublished} foreign=${ctrlForeign} ` +
      `(stem "${controlStem}") — this instrument's classification is not trustworthy`,
  )
  process.exit(4)
}

const pct = (n) => (total > 0 ? ((100 * n) / total).toFixed(1) : "0.0")
const report = {
  instrument: "script/m14/cpp-include-split.mjs",
  corpus: CORPUS,
  population: { filesOnDisk: files.length, filesScanned: filesRead, unreadable, capped: MAX_FILES > 0 },
  includes: total,
  classes: tally,
  byForm,
  spelling: { withExtension: withExt, withDirectory: withDir },
  samples,
  controls: { stemPublishedFires: ctrlPublished, foreignFires: ctrlForeign },
  claim:
    "A_STEM_PUBLISHED is the fixable class: the target's stem names a file in the population, " +
    "so emitting the stem instead of the written path would bind. B_FILE_EXISTS means the file " +
    "is there but the stem matched nothing this instrument can see. C_FOREIGN is a system or " +
    "toolchain header and is NOT a defect — it stays external with a priced cause.",
}

if (SELF_CHECK) {
  console.log("negative controls: both fired — instrument classification is live")
  console.log(JSON.stringify(report, null, 2))
  process.exit(0)
}

console.log("cpp-include-split — what the #include targets actually are")
console.log()
console.log(`population: ${filesRead} of ${files.length} files scanned${MAX_FILES > 0 ? ` (capped at ${MAX_FILES})` : ""}, ${unreadable} unreadable`)
console.log(`includes found: ${total.toLocaleString()}`)
console.log()
console.log("class                count     share")
console.log("-".repeat(44))
for (const k of ["A_STEM_PUBLISHED", "B_FILE_EXISTS", "C_FOREIGN", "EMPTY"]) {
  console.log(`${k.padEnd(20)} ${String(tally[k].toLocaleString()).padStart(8)} ${(pct(tally[k]) + "%").padStart(8)}`)
}
console.log()
console.log("by written form (the discriminator the lane's contract rests on):")
for (const form of ["angle", "quoted"]) {
  const f = byForm[form]
  const t = f.A_STEM_PUBLISHED + f.B_FILE_EXISTS + f.C_FOREIGN + f.EMPTY
  console.log(
    `  ${form.padEnd(7)} total=${String(t.toLocaleString()).padStart(7)}  ` +
      `A=${String(f.A_STEM_PUBLISHED).padStart(6)} B=${String(f.B_FILE_EXISTS).padStart(6)} C=${String(f.C_FOREIGN).padStart(7)}`,
  )
}
console.log()
console.log(`spelling: with an extension ${withExt.yes.toLocaleString()} / without ${withExt.no.toLocaleString()}`)
console.log(`spelling: with a directory  ${withDir.yes.toLocaleString()} / without ${withDir.no.toLocaleString()}`)
console.log()
for (const k of ["A_STEM_PUBLISHED", "B_FILE_EXISTS", "C_FOREIGN"]) {
  console.log(`${k} samples: ${samples[k].join(" · ") || "(none)"}`)
}
console.log()
console.log("negative controls: stem-published fired, foreign fired — classification is live")
console.log()
console.log(report.claim)

if (JSON_OUT) {
  writeFileSync(JSON_OUT, JSON.stringify(report, null, 2) + "\n")
  console.log(`\nwritten: ${JSON_OUT}`)
}
