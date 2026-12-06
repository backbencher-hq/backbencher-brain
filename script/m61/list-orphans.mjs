// list-orphans.mjs — dump the EXACT undeclared orphan list, using the gate's own rules.
//
// The gate truncates its own report ("… +55 more"), so the full population cannot be read
// from its output. This reproduces its two definitions verbatim so the list is complete and
// matches what the gate would compute:
//   verifier  = script/**/verify-*.{ts,mts,js,mjs}
//   wired     = named in an npm script, OR named in a verify-closure.* body
//   orphan    = verifier minus wired
//   undeclared= orphan minus the baseline's keys
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join, relative, sep } from "node:path"

const ROOT = process.cwd()

function walk(dir) {
  const out = []
  for (const e of readdirSync(dir)) {
    if (e === "node_modules" || e === ".git") continue
    const full = join(dir, e)
    let st
    try { st = statSync(full) } catch { continue }
    if (st.isDirectory()) out.push(...walk(full))
    else out.push(full)
  }
  return out
}

const rel = (f) => relative(ROOT, f).split(sep).join("/")

const verifiers = walk(join(ROOT, "script"))
  .map(rel)
  .filter((f) => /^script\/.*verify-[A-Za-z0-9_.-]+\.(ts|mts|js|mjs)$/.test(f))
  .sort()

const closureBodies = walk(join(ROOT, "script"))
  .map(rel)
  .filter((f) => /^script\/.*verify-closure\.(ts|mts)$/.test(f))
const extraRoots = closureBodies.map((g) => readFileSync(join(ROOT, g), "utf8"))

const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"))

// Mirror computeWired: a verifier is wired if any npm script value names it, or any
// closure-gate body names it.
const scriptText = Object.values(pkg.scripts ?? {}).join("\n")
const wired = new Set()
for (const v of verifiers) {
  if (scriptText.includes(v)) wired.add(v)
  else if (extraRoots.some((body) => body.includes(v))) wired.add(v)
}

const orphans = verifiers.filter((v) => !wired.has(v))
const baselinePath = join(ROOT, "script/m61/orphan-baseline.json")
const baseline = existsSync(baselinePath) ? JSON.parse(readFileSync(baselinePath, "utf8")) : { orphans: {} }
const declared = baseline.orphans ?? {}
const undeclared = orphans.filter((o) => !(o in declared))

console.log(
  JSON.stringify(
    {
      verifiers: verifiers.length,
      wired: wired.size,
      orphans: orphans.length,
      declared: Object.keys(declared).length,
      undeclared,
    },
    null,
    1,
  ),
)
