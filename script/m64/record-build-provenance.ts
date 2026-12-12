// SYS-006 — RECORD WHAT THE BUILD WAS MADE FROM.
//
// THE PROBLEM THIS SOLVES. `dist/` is a build of whatever bytes were on disk when
// tsup last ran, and `bin/bb` runs `dist/`. In a checkout with four lanes editing
// concurrently, a rebuild therefore compiles — and ships — another lane's
// UNCOMMITTED work. MEASURED in this checkout while the campaign ran: 160 dist
// chunks, one of them carrying `INDEX_POPULATION_MISMATCH` (this lane's
// uncommitted change), and two carrying symbols from a STAGED-ADDED file another
// lane had not committed. So the artifact every measurement runs against was a
// blend of HEAD and two uncommitted trees, and NOTHING said so.
//
// A rebuild cannot be made safe by this script — it cannot lock another process
// out of `src/`, and it must not pretend to. What it CAN do is remove the
// GUESSING: after every build, write a machine-readable record of exactly what
// went into it, so a reader of any measurement can answer "was this a build of
// HEAD, or of a dirty tree, and which files were dirty?" without re-deriving it.
//
// That is the declaration half of SYS-014 as well: a measurement against a moving
// corpus must say when it was taken. A measurement against a DIRTY BUILD must say
// what it was built from.
//
// USAGE (the caller contract, stated because this file cannot enforce it):
//
//   npm run build && npx tsx script/m64/record-build-provenance.ts
//
// Run it AFTER the build completes and BEFORE any measurement. The gate
// `validation/tools/bb_health/work/verify-sys006-dist-vs-tree.ts` reads the record.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import path from "node:path"

const ROOT = path.resolve(import.meta.dirname ?? ".", "..", "..")
const DIST = path.join(ROOT, "dist")
const MARKER = path.join(DIST, ".bb-build.json")

const git = (args: string[]): string => {
  try { return execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim() } catch { return "" }
}

if (!existsSync(DIST)) {
  console.error("record-build-provenance: no dist/ — build first (npm run build)")
  process.exit(1)
}

// The dirty set is recorded in FULL, not counted: "dirty: 3" tells a reader
// nothing about whether the dirt is a comment fix or a half-finished analyzer,
// and that distinction is the entire reason SYS-006 matters.
const porcelain = git(["status", "--porcelain", "src/"])
const dirtyFiles = porcelain
  ? porcelain.split("\n").filter(Boolean).map((l) => {
      const cols = l.trim().split(/\s+/)
      return { state: cols[0], path: cols[cols.length - 1] }
    })
  : []

// A digest of the built artifact, so two measurements can be shown to have run
// against the SAME build rather than merely both being "a build".
const chunks = readdirSync(DIST).filter((f) => f.endsWith(".js")).sort()
const h = createHash("sha256")
for (const f of chunks) h.update(f).update(readFileSync(path.join(DIST, f)))
const artifactDigest = h.digest("hex")

const record = {
  builtAt: new Date().toISOString(),
  // HEAD as git reports it, never from memory.
  head: git(["rev-parse", "HEAD"]),
  branch: git(["rev-parse", "--abbrev-ref", "HEAD"]),
  dirty: dirtyFiles.length > 0,
  dirtyFiles,
  chunkCount: chunks.length,
  artifactDigest,
  /** The rule a reader must apply, stated where the fact is. */
  rule: "dirty:true means this build COMPILES UNCOMMITTED WORK. A measurement taken on a dirty build measures code that is not in git; cite dirtyFiles with the number, or rebuild on a settled tree.",
}

writeFileSync(MARKER, `${JSON.stringify(record, null, 2)}\n`)
console.log(`recorded build provenance -> dist/.bb-build.json`)
console.log(`  head     ${record.head.slice(0, 12)} (${record.branch})`)
console.log(`  dirty    ${record.dirty}${record.dirty ? ` — ${dirtyFiles.length} uncommitted src file(s):` : ""}`)
for (const f of dirtyFiles) console.log(`             ${f.state.padEnd(2)} ${f.path}`)
console.log(`  chunks   ${record.chunkCount}, digest ${artifactDigest.slice(0, 16)}`)
if (record.dirty) {
  console.log(`\nNOTE: this build carries uncommitted work. Any measurement taken on it describes code that is not in git.`)
}
