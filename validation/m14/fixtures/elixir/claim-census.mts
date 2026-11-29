/**
 * elixir claim census — EVERY CITATION RE-DERIVED FROM THE TREE AND THE DISK.
 *
 * The ruby lane's `claim-census.mts` is the model: a claim is honest only when the thing it names can be
 * checked, and the census is the instrument that checks it, class by class, with DECOYS that must come
 * back silent. A census that only counts its own claims proves nothing.
 *
 * CLASSES
 *   C1 stdlib citation   `languageNamespace: [<path>, "elixir"]` — the cited root must BE in the closed
 *                        stdlib list, and it must be the MODULE PATH of the target's own spelling (never
 *                        the leaf: `Enum.map/2` cites `Enum`, and a target `Enum.map` cited as `map` is
 *                        the leaf-keyed failure this lane burned 430 extFAIL on in the ruby lane).
 *   C2 erlang citation   `languageNamespace: [<root>, "erlang"]` — the root must BE in the OTP list and
 *                        must be spelled WITHOUT the leading `:` (with it, `namespaceMatchOf` matches
 *                        nothing).
 *   C3 file claim        `importProjectFile: <path>` — the path must EXIST under the repo root. A claim
 *                        naming a file that is not there is a false claim, not a typo.
 *   C5 package scope     `packageScope: {package, name}` — the package must BE declared by the
 *                        manifest that governs the file, the cited scope must be a prefix of the
 *                        target's own spelling, and an OTP module must never be cited as a package.
 *   C4 decoys            (a) a hex/project module must NOT be cited as stdlib or OTP;
 *                        (b) a claim must never be attached to a target that names nothing (an empty or
 *                            placeholder target);
 *                        (c) a stdlib citation must never be attached to a target whose module path is a
 *                            PROJECT module of the repo it sits in.
 *
 * USAGE  BB_CORPUS_ROOT=/path npx tsx validation/m14/fixtures/elixir/claim-census.mts
 * EXIT   0 all classes PASS · 1 a class FAILED (each failure printed with its row)
 */
import { readdirSync, statSync, existsSync, readFileSync } from "node:fs"
import { execFileSync } from "node:child_process"
import * as path from "node:path"

const ROOT = path.resolve((import.meta as any).dirname, "..", "..", "..", "..")
const CR = process.env.BB_CORPUS_ROOT ?? path.join(ROOT, ".corpus")
const EXTS = ["ex", "exs"]

const { ELIXIR_STDLIB_MODULES, ELIXIR_OTP_MODULES } = await import("../../../../src/ast/real-elixir-analyzer") as any
// THE OTP LIST IS SPELLED THE WAY ERLANG SPELLS IT (`:lists`), AND THE CLAIM IS SPELLED THE WAY THE
// ARBITER MATCHES (`lists`). The census normalises once, at the boundary, so it measures the CLAIM and
// not the two spellings of the set it checks against — the first version compared `lists` to `:lists`
// and reported all 3,265 OTP citations as violations.
const OTP_NAMES = new Set<string>([...ELIXIR_OTP_MODULES].map((x: string) => x.replace(/^:/, "")))
const { parseFile } = await import("../../../../src/ast/pool-worker")
const { manifestDependenciesIn } = await import("../../../../script/m14/manifest-reader")

function admit(rel: string): boolean {
  const base = rel.slice(rel.lastIndexOf("/") + 1).toLowerCase()
  const dot = base.lastIndexOf(".")
  return dot >= 0 && EXTS.includes(base.slice(dot + 1))
}

const files: string[] = []
let entries: string[] = []
try { entries = readdirSync(CR) } catch {
  console.error(`claim-census: no corpus at ${CR}`)
  process.exit(2)
}
for (const name of entries.sort()) {
  const dir = path.join(CR, name)
  try { if (!statSync(dir).isDirectory()) continue } catch { continue }
  try { execFileSync("git", ["-C", dir, "rev-parse", "--git-dir"], { stdio: "ignore" }) } catch { continue }
  let tracked: string[] = []
  try { tracked = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }).split("\0").filter(Boolean) } catch { continue }
  for (const rel of tracked) if (admit(rel)) files.push(path.join(dir, rel))
}

const fails: Record<string, string[]> = { C1: [], C2: [], C3: [], C4a: [], C4b: [], C4c: [], C5: [] }
const counts: Record<string, number> = { C1: 0, C2: 0, C3: 0, C5: 0, rows: 0, files: files.length }
// C5 — THE PACKAGE-SCOPE CLAIM's evidence is the manifest that GOVERNS THE FILE. Recomputed here from
// disk, through the shared reader, so the census asks the arbiter's own question rather than trusting
// the analyzer's cache.
const depCache = new Map<string, Set<string> | null>()
const depsForFile = (abs: string, repoRoot: string): Set<string> | null => {
  const stop = path.resolve(repoRoot)
  let dir = path.dirname(path.resolve(abs))
  for (let i = 0; i < 16; i++) {
    const cached = depCache.get(dir)
    if (cached !== undefined) { if (cached !== null) return cached } else {
      const d = manifestDependenciesIn(dir)
      depCache.set(dir, d)
      if (d !== null) return d
    }
    if (dir === stop) return null
    const up = path.dirname(dir)
    if (up === dir) return null
    dir = up
  }
  return null
}
const decoyPool = new Set(["telemetry", "ranch", "json", "absinthe_parser", "jason", "plug", "phoenix", "absinthe", "ecto"])

for (const abs of files) {
  const repoRoot = path.join(CR, abs.slice((CR + path.sep).length).split(path.sep)[0])
  let res: any
  // THE CONTEXT IS EXPLICIT: the arm hands the analyzer `{ projectRoot }` (incoming-gate.ts), and a
  // file claim is repo-relative only when it has one. A census that omitted it would measure a
  // population the gate never produces.
  try { res = await parseFile(abs, repoRoot, { projectRoot: repoRoot } as any) } catch { continue }
  const rel = path.relative(repoRoot, abs).split(path.sep).join("/")
  for (const e of (res?.relationships ?? []) as any[]) {
    counts.rows++
    const md = e.metadata ?? {}
    const target = String(e.target ?? "")
    const ns = md.languageNamespace
    // (b) a claim must never ride a target that names nothing
    if (ns || md.importProjectFile) {
      if (target.trim().length === 0) fails.C4b.push(`${rel}: a claim on an EMPTY target`)
    }
    if (Array.isArray(ns) && ns.length >= 2) {
      const [root, lang] = [String(ns[0]), String(ns[1])]
      const stripped = target.replace(/\/\d+$/, "")
      const dot = stripped.lastIndexOf(".")
      const modPath = dot > 0 ? stripped.slice(0, dot) : stripped
      const targetRoot = lang === "erlang" ? (modPath.split(".")[0] ?? "").replace(/^:/, "") : (modPath.split(".")[0] ?? "")
      if (lang === "elixir") {
        counts.C1++
        // THE CITED ROOT IS THE FULL MODULE PATH (`EEx.Compiler`), which `namespaceMatchOf` matches by
        // longest prefix. So the check is two-fold: the claim must be a PREFIX OF THE TARGET'S OWN
        // SPELLING (never a leaf, never a re-spelling), and it must be in the closed list.
        const isPrefix = modPath === root || modPath.startsWith(root + ".")
        if (!isPrefix) fails.C1.push(`${rel}: ${target} cited "${root}" which is NOT a prefix of the target's module path "${modPath}"`)
        else if (!ELIXIR_STDLIB_MODULES.has(root)) fails.C1.push(`${rel}: ${target} cites "${root}" which is NOT in the stdlib list`)
        // (c) never cite a PROJECT module of this repo as stdlib
        const projectModuleFile = path.join(repoRoot, "lib", root.split(".").join("/").toLowerCase() + ".ex")
        if (existsSync(projectModuleFile)) fails.C4c.push(`${rel}: ${target} cites "${root}" as stdlib AND ${path.relative(repoRoot, projectModuleFile)} exists in this repo`)
      } else if (lang === "erlang") {
        counts.C2++
        if (root.startsWith(":")) fails.C2.push(`${rel}: ${target} cites "${root}" WITH the colon (unmatchable)`)
        else if (!OTP_NAMES.has(root)) fails.C2.push(`${rel}: ${target} cites "${root}" which is NOT in the OTP list`)
        if (decoyPool.has(root)) fails.C4a.push(`${rel}: ${target} cites "${root}" as OTP — that is a hex package / project module`)
      }
    }
    // ── C5: THE PACKAGE-SCOPE CLAIM ─────────────────────────────────────────────────────────────
    const ps = md.packageScope
    if (ps && typeof ps === "object" && typeof ps.package === "string" && typeof ps.name === "string") {
      counts.C5++
      const deps = depsForFile(abs, repoRoot)
      if (deps === null) fails.C5.push(`${rel}: ${target} claims package "${ps.package}" with NO governing manifest`)
      else if (!deps.has(ps.package)) fails.C5.push(`${rel}: ${target} claims package "${ps.package}" which the governing manifest does NOT declare`)
      // the cited scope must be the target's own spelling, never a re-spelling of something else
      const stripped = String(target).replace(/\/\d+$/, "").replace(/^:/, "")
      if (!(stripped === ps.name || stripped.startsWith(String(ps.name) + "."))) {
        fails.C5.push(`${rel}: ${target} claims scope "${ps.name}" which is NOT a prefix of the target's own spelling`)
      }
      // decoy: the package must never be one the OTP list owns (that is a language fact, not a checkout fact)
      if (OTP_NAMES.has(String(ps.package).replace(/^:/, ""))) fails.C5.push(`${rel}: ${target} claims "${ps.package}" as a PACKAGE although it is an OTP module`)
    }
    const fp = md.importProjectFile
    if (typeof fp === "string" && fp.length > 0) {
      counts.C3++
      if (!existsSync(path.join(repoRoot, fp))) fails.C3.push(`${rel}: ${target} claims the file "${fp}" which does not exist under ${path.basename(repoRoot)}`)
    }
  }
}

let bad = 0
for (const [k, list] of Object.entries(fails)) {
  const ok = list.length === 0
  if (!ok) bad++
  console.log(`${ok ? "PASS" : "FAIL"}  ${k}  ${list.length} violation(s)`)
  for (const f of list.slice(0, 8)) console.log(`        ${f}`)
  if (list.length > 8) console.log(`        … ${list.length - 8} more`)
}
console.log("")
console.log(`population: ${counts.files} files · ${counts.rows} edge(s) · C1 stdlib citations ${counts.C1} · C2 erlang citations ${counts.C2} · C3 file claims ${counts.C3} · C5 package-scope citations ${counts.C5}`)
console.log(bad === 0 ? "claim census: ALL CLASSES PASS" : `claim census: ${bad} CLASS(ES) FAILED`)
process.exit(bad === 0 ? 0 : 1)
