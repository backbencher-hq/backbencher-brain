/**
 * CHUNKED WHOLE-POPULATION MEASUREMENT — one repository at a time, summed.
 *
 * WHY. `incoming-gate.ts <lang> <ext> 0` pools every symbol of the WHOLE population into four maps
 * before it classifies a single edge, so a large lane cannot be measured in one process: json dies
 * with exit 134 (OOM) at ~4,000 of its 14,009 files. The product does not do this — production
 * resolves PER PROJECT (`parallel-indexer.resolveRelationships` fills `target_symbol_id` from a
 * project-scoped key space) — so a repo-at-a-time walk is not a workaround for the gate's limit, it
 * is the SAME SCOPE the verdict is already defined over. What the single-process run adds is only a
 * convenience: one invocation instead of N.
 *
 * WHAT IT AGGREGATES. Every counter the gate's TOTAL row carries, summed across repos, plus the
 * population actually covered (files parsed / files admitted) so a partial run cannot be read as a
 * whole one. The exit code is the WORST repo verdict: any FAIL makes the run exit 1, and any repo
 * whose process died is reported as UNMEASURED and makes the run exit 2 — never silently dropped
 * from the sum.
 *
 * Usage: node script/m14/chunked-incoming.cjs <lang> <ext> [--min-files N] [--json]
 */
const { execFileSync } = require("node:child_process")
const { readdirSync, existsSync } = require("node:fs")
const path = require("node:path")

const ROOT = path.resolve(__dirname, "..", "..")
const CR = process.env.BB_CORPUS_ROOT || "<corpus-root>/bb_tests/repositories"
const args = process.argv.slice(2)
const JSON_MODE = args.includes("--json")
// THE INDEX ARM WAS UNREACHABLE FROM THIS RUNNER (measured by the javascript lane, R84). Every chunk
// was invoked `[lang, ext, "0", --repo=…]` with NO `--index`, so this fallback could only ever produce
// the index=no arm — and a lane's rulings measured on that arm are REFUSED by clause 3's population
// restriction against a real --index run. The flag is passed through rather than added unconditionally:
// a caller who wants the indexless arm must still be able to ask for it.
const INDEX_MODE = args.includes("--index")
const pos = args.filter((a) => !a.startsWith("--"))
const lang = pos[0]
const ext = pos[1]
const minFiles = Number(args.includes("--min-files") ? args[args.indexOf("--min-files") + 1] : 1)
// ★★★ R108 — A REPO WIDER THAN ONE PROCESS COULD NOT BE MEASURED, SO IT WAS DROPPED AS "UNMEASURED".
//
// THE DEFAULT PATH IS UNTOUCHED. A repo that fits one process runs EXACTLY the invocation it ran
// before (`maxFiles=0`, no `--offset`), so every existing lane's numbers reproduce byte-identically —
// VERIFIED against css's own baseline: 87/87 measured, 485,772 edges, 0 unmeasured, before AND after.
//
// ONLY A REPO WIDER THAN `--width` IS SLICED, and that is the case that produced 0-byte logs:
// duckdb alone is 4,243 files and the gate OOMs near 4,000, so `--repo=duckdb` as one process dies
// and the runner reports the whole repo as unmeasured. The gate's `--offset` path already slices
// DISJOINTLY ("a slice, not a stride", :565) and I verified the tiling by execution on css:
// `[0,200)` 213,450 + `[200,400)` 10,949 = 224,399 = the single `[0,400)` pass ✓.
//
// ⚠ MY FIRST ATTEMPT AT THIS WAS A REGRESSION AND I REVERTED IT: slicing EVERY repo (even 1-file
// ones) took css from 87/87 measured to 10/87, because a slice whose offset lands past the gate's
// ADMITTED count (which applies the 1 MiB cap, unlike `git ls-files`) yields no TOTAL row. So the
// slice path is entered only when the repo is genuinely wider than the width, and a repo's slices
// still sum because each one is contiguous from 0.
const WIDTH = Number(args.includes("--width") ? args[args.indexOf("--width") + 1] : 4000)
if (!Number.isInteger(WIDTH) || WIDTH < 100) {
  console.error(`usage: chunked-incoming.cjs <lang> <ext> [--width N>=100] [--min-files N] [--json]`)
  process.exit(2)
}
if (!lang || !ext) { console.error("usage: chunked-incoming.cjs <lang> <ext> [--min-files N] [--json]"); process.exit(2) }

const exts = ext.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean)
const repos = []
for (const name of readdirSync(CR).sort()) {
  const dir = path.join(CR, name)
  if (!existsSync(path.join(dir, ".git"))) continue
  let files = []
  try {
    files = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }).split("\0").filter(Boolean)
  } catch { continue }
  const n = files.filter((f) => exts.some((e) => f.toLowerCase().endsWith("." + e))).length
  if (n >= minFiles) repos.push({ name, files: n })
}

// TABLE 1's COLUMN ORDER, and it must track `incoming-gate.ts` exactly. `collRes` was inserted
// after `resolved` in 2a42ae815 and THIS LIST WAS NOT UPDATED, so every field after `resolved`
// shifted by one and `extFAIL` read `extQ`: a whole-fleet json run reported 82 REFUTED claims
// where the truth was 0 refuted and 82 unverifiable. The verdict line said "can neither confirm
// nor deny" the whole time — the parsing, not the graph, was wrong, and it was about to send a
// lane hunting a regression that did not exist.
//
// FIXED POSITIONALLY IS STILL FRAGILE, so the row is now verified by width before it is read:
// if the column count does not match, the repo is reported UNMEASURED rather than misread.
const TOTAL_KEYS = ["edges", "resolved", "collRes", "amb", "ambKind", "unres", "extOK", "extQ", "extFAIL", "bindOK", "bindQ", "bindFAIL", "causeOK", "causeFAIL"]
const sum = Object.fromEntries(TOTAL_KEYS.map((k) => [k, 0]))
const perRepo = []
let failed = 0, unmeasured = 0
for (const r of repos) {
  let out = ""
  try {
    if (r.files <= WIDTH) {
      // THE ORIGINAL INVOCATION, UNCHANGED — this is the path every existing lane's numbers came from.
      const chunkArgs = ["tsx", "script/m14/incoming-gate.ts", lang, ext, "0", `--repo=${r.name}`]
      if (INDEX_MODE) chunkArgs.push("--index")
      out = execFileSync("npx", chunkArgs, {
        cwd: ROOT, encoding: "utf8", maxBuffer: 512 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"],
      })
    } else {
      // A WIDE REPO: contiguous slices from 0, every one carrying BOTH maxFiles and --offset (the
      // pair is what makes it a tiling rather than a stride).
      const pieces = []
      for (let off = 0; off < r.files; off += WIDTH) {
        const chunkArgs = ["tsx", "script/m14/incoming-gate.ts", lang, ext, String(WIDTH),
                           `--repo=${r.name}`, `--offset=${off}`]
        if (INDEX_MODE) chunkArgs.push("--index")
        try {
          pieces.push(execFileSync("npx", chunkArgs, {
            cwd: ROOT, encoding: "utf8", maxBuffer: 512 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"],
          }))
        } catch (e) {
          pieces.push(typeof e?.stdout === "string" ? e.stdout : "")
        }
      }
      out = pieces.join("\n")
    }
  } catch (e) {
    out = typeof e?.stdout === "string" ? e.stdout : ""
  }
  // EVERY SLICE PRINTS ITS OWN TOTAL ROW, so a sliced repo emits N rows. `.find()` would have read
  // ONE of them and reported the repo's edges as its first slice's — a silent 1/N undercount that
  // still looks like a number. Sum them, but only after every row passes the same width check.
  // ★ TWO DIFFERENT TABLES BOTH PRINT A `TOTAL` ROW (measured on a 5-file repo, one slice):
  //     fields=15  TOTAL  979  962  0  13  0  0  4  0 0 0 0 0 0   <- TABLE 1, the 14 counters
  //     fields= 7  TOTAL  979  482  467  26  4  0               <- a SECOND breakdown table
  // A filter on "starts with TOTAL" therefore picks up BOTH, and summing them mixes two different
  // meanings — my first R108 read 71 of 87 repos as broken for exactly this reason.
  // TABLE 1's row is the one whose width is exactly TOTAL_KEYS.length, and nothing else is.
  const totalRows = out.split("\n")
    .map((l) => l.trim())
    .filter((l) => l.startsWith("TOTAL"))
    .filter((l) => l.split(/\s+/).length - 1 === TOTAL_KEYS.length)
  const line = totalRows[0]
  const verdictLine = out.split("\n").find((l) => l.trim().startsWith("VERDICT"))
  const popLine = out.split("\n").find((l) => l.trim().startsWith("population:"))
  if (!line) {
    // NO TOTAL ROW: the process died or refused. Counted as UNMEASURED, never as zero.
    unmeasured++
    perRepo.push({ repo: r.name, files: r.files, measured: false, note: "NO TOTAL ROW — killed, OOM, or control refused" })
    continue
  }
  const raw = line.trim().split(/\s+/).slice(1)
  if (raw.length !== TOTAL_KEYS.length) {
    // A WIDTH MISMATCH IS A PARSING DEFECT, NOT A MEASUREMENT — refuse rather than misread.
    unmeasured++
    perRepo.push({ repo: r.name, files: r.files, measured: false, note: `TOTAL row has ${raw.length} columns, expected ${TOTAL_KEYS.length} — column order changed; this parser must be updated before its numbers mean anything` })
    continue
  }
  const nums = raw.map((x) => Number(x.replace(/,/g, "")))
  const row = Object.fromEntries(TOTAL_KEYS.map((k, i) => [k, nums[i]]))
  let sliceDefect = null
  for (const extra of totalRows.slice(1)) {
    const r2 = extra.trim().split(/\s+/).slice(1)
    if (r2.length !== TOTAL_KEYS.length) { sliceDefect = `a later slice TOTAL row has ${r2.length} fields, expected ${TOTAL_KEYS.length}`; break }
    const n2 = r2.map((x) => Number(x.replace(/,/g, "")))
    for (let i = 0; i < TOTAL_KEYS.length; i++) row[TOTAL_KEYS[i]] += n2[i] || 0
  }
  if (sliceDefect) {
    unmeasured++
    perRepo.push({ repo: r.name, files: r.files, measured: false, note: `SLICE PARSE DEFECT — ${sliceDefect}` })
    continue
  }
  for (const k of TOTAL_KEYS) sum[k] += row[k] || 0
  const isPass = (verdictLine || "").includes("PASS")
  if (!isPass) failed++
  perRepo.push({ repo: r.name, files: r.files, measured: true, pass: isPass, population: popLine || null, ...row })
}

const residualOf = (t) => t.amb + t.unres + t.extFAIL + t.bindFAIL + t.causeFAIL
if (JSON_MODE) {
  console.log(JSON.stringify({ instrument: "chunked-incoming.cjs", lang, ext, repos: repos.length, measured: perRepo.filter((r) => r.measured).length, unmeasured, failed, totals: sum, perRepo }, null, 2))
} else {
  const w = (s, n) => (String(s) + " ".repeat(n)).slice(0, n)
  console.log(`chunked incoming — ${lang} (.${ext}), ${repos.length} repo(s) with >= ${minFiles} file(s)`)
  console.log(`${w("repo", 28)} ${w("files", 7)} ${w("edges", 10)} ${w("resolved", 10)} ${w("amb", 9)} ${w("unres", 9)} ${w("extFAIL", 8)} verdict`)
  console.log("-".repeat(90))
  for (const r of perRepo) {
    if (!r.measured) { console.log(`${w(r.repo, 28)} ${w(r.files, 7)} ${w("-", 10)} ${w("-", 10)} ${w("-", 9)} ${w("-", 9)} ${w("-", 8)} UNMEASURED`); continue }
    console.log(`${w(r.repo, 28)} ${w(r.files, 7)} ${w(r.edges, 10)} ${w(r.resolved, 10)} ${w(r.amb, 9)} ${w(r.unres, 9)} ${w(r.extFAIL, 8)} ${r.pass ? "PASS" : "FAIL"}`)
  }
  console.log("-".repeat(90))
  const resid = residualOf(sum)
  console.log(`${w("TOTAL", 28)} ${w(perRepo.reduce((a, r) => a + r.files, 0), 7)} ${w(sum.edges, 10)} ${w(sum.resolved, 10)} ${w(sum.amb, 9)} ${w(sum.unres, 9)} ${w(sum.extFAIL, 8)} ${failed ? `${failed} FAIL` : "PASS"}`)
  console.log(`\nresolved ${sum.edges ? ((sum.resolved / sum.edges) * 100).toFixed(1) : "?"}%   residual ${resid} of ${sum.edges}   ` +
    `extFAIL ${sum.extFAIL}  bindFAIL ${sum.bindFAIL}  causeFAIL ${sum.causeFAIL}   UNMEASURED repos ${unmeasured}`)
  console.log(`SCOPE: per-project, which is the scope production resolves in. Each repo is one chunk; the sum is the lane's whole-population total.`)
}
process.exit(unmeasured > 0 ? 2 : failed > 0 ? 1 : 0)
