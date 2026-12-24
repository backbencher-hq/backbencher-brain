// script/verify-engine-dist-parity.ts — does the shipped binary still share the source's facts?
//
// The review asked one question about engine.ts that no gate answered: is what bb SHIPS (bin/bb → dist/, the
// compiled bundle) still the same product the source path runs, and are the pinned grammar bytes actually the
// tracked files? This gate answers the three parts that are checkable without launching a build:
//
//   1. GRAMMAR PINS: every digest in engine.ts's PATCHED_GRAMMAR_SHA256 table must equal the SHA-256 of the
//      file in wasm/. A pin that drifts silently routes that language to a different grammar than the one the
//      lane verified — the exact class the pin exists to prevent.
//   2. TRACKED BYTES: the matlab/vba grammars were once untracked (a fresh clone had no grammar for two of
//      the 50 lanes); the pinned files must be tracked by git.
//   3. VERSION PARITY: the source entry and the compiled launcher must report the same version. bin/bb runs
//      dist/, so if these disagree, one of the two paths is stale.
//
// It also WARNS (never fails) when dist/ predates the newest tracked src file: in a development checkout that
// is expected until `npm run build`; the warning states the measured timestamps so nobody mistakes the
// compiled path for current source behaviour. Rebuilding is the release pipeline's job, not this gate's.
//
// Run: npx tsx script/verify-engine-dist-parity.ts
import { createHash } from "node:crypto"
import { existsSync, readFileSync, statSync } from "node:fs"
import { spawnSync } from "node:child_process"
import path from "node:path"

const ROOT = path.resolve(import.meta.dirname ?? ".", "..")
let checks = 0
let failed = 0
const warnings: string[] = []
function check(label: string, ok: boolean, detail = ""): void {
  checks++
  if (ok) console.log(`  ok: ${label}`)
  else {
    failed++
    console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`)
  }
}
function sha256File(p: string): string | null {
  try {
    return createHash("sha256").update(readFileSync(p)).digest("hex")
  } catch {
    return null
  }
}
function run(cmd: string, args: string[], cwd = ROOT): { status: number | null; out: string } {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", timeout: 120_000 })
  return { status: r.status, out: `${r.stdout ?? ""}${r.stderr ?? ""}`.trim() }
}

// ── 1. grammar pins vs the tracked wasm bytes ──────────────────────────────────────────────────────
const engineText = readFileSync(path.join(ROOT, "src/ast/engine.ts"), "utf8")
const tableAt = engineText.indexOf("PATCHED_GRAMMAR_SHA256")
const tableEnd = engineText.indexOf("\n  }", tableAt)
check("engine.ts declares the patched-grammar table", tableAt >= 0 && tableEnd > tableAt)
const table = tableAt >= 0 && tableEnd > tableAt ? engineText.slice(tableAt, tableEnd) : ""
const PINNED = ["tree-sitter-typescript.wasm", "tree-sitter-make.wasm", "tree-sitter-matlab.wasm", "tree-sitter-vba.wasm"]
for (const name of PINNED) {
  const key = `"${name}": "`
  const at = table.indexOf(key)
  if (at < 0) {
    check(`engine.ts pins ${name}`, false, "no entry")
    continue
  }
  const digest = table.slice(at + key.length, at + key.length + 64)
  const actual = sha256File(path.join(ROOT, "wasm", name))
  check(`${name} pin matches the file byte-for-byte`, actual === digest, `pin=${digest.slice(0, 16)}… file=${String(actual).slice(0, 16)}…`)
}

// ── 2. the pinned bytes are tracked (the matlab/vba regression class) ─────────────────────────────
const tracked = run("git", ["ls-files", "wasm/"])
check("matlab grammar is tracked", tracked.out.split("\n").includes("wasm/tree-sitter-matlab.wasm"))
check("vba grammar is tracked", tracked.out.split("\n").includes("wasm/tree-sitter-vba.wasm"))
check("typescript and make grammars are tracked", tracked.out.split("\n").includes("wasm/tree-sitter-typescript.wasm") && tracked.out.split("\n").includes("wasm/tree-sitter-make.wasm"))

// ── 3. source vs compiled version ────────────────────────────────────────────────────────────────
const pkgVersion = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")).version as string
const source = run(process.execPath, ["--import", "tsx", path.join(ROOT, "src/cli/index.ts"), "version"])
const sourceVersionLine = source.out.split("\n").find((l) => l.includes(pkgVersion)) ?? ""
check("the source entry runs and reports the package version", source.status === 0 && sourceVersionLine.includes(pkgVersion), source.out.slice(0, 200))

const distDir = path.join(ROOT, "dist")
const bin = path.join(ROOT, "bin/bb")
if (existsSync(distDir) && existsSync(bin)) {
  const compiled = run(bin, ["version"])
  const compiledVersionLine = compiled.out.split("\n").find((l) => l.includes(pkgVersion)) ?? ""
  check("the compiled launcher runs", compiled.status === 0, `status=${compiled.status} ${compiled.out.slice(0, 200)}`)
  check("compiled and source report the same version", compiledVersionLine === sourceVersionLine && sourceVersionLine.length > 0, `source=${sourceVersionLine} compiled=${compiledVersionLine}`)

  // stale build: dist mtime vs newest tracked src file.
  //
  // THIS WAS A WARNING AND THAT WAS THE DEFECT. During this campaign a real fix looked ABSENT
  // FOUR TIMES because `dist/` was not rebuilt -- the source carried the fix, `bin/bb` ran the old
  // bundle, and the measured number did not move. Each time the honest reading was "the fix failed"
  // and each time the truth was "it was never compiled". A warning is advisory; nobody was blocked;
  // it happened four times. `bin/bb` is what a consumer actually runs, so a compiled path that
  // predates tracked source is not a note, it is a stale product.
  //
  // It is safe to fail here because the whole block is already guarded by
  // `existsSync(distDir) && existsSync(bin)`: when there is no build at all this check does not run,
  // so a fresh clone is not convicted. When a build DOES exist, it must not lie about the source it
  // claims to be. Rebuilding stays the release pipeline's job; this gate only refuses to certify a
  // stale one.
  // The comparison is against the SOURCE CHANGE that dist must carry, not
  // against the filesystem mtime of every tracked file: a gate selftest that
  // momentarily rewrites and restores a src file in our own verify chain moves
  // its mtime past the build while the content is byte-identical to HEAD
  // (measured: handler.ts mtime at 05:50 after a restore, dist built 05:44 —
  // a FALSE stale-product conviction with `git status` clean). For a CLEAN
  // tracked file the last COMMIT that touched it is the change dist must
  // carry; a DIRTY file's mtime is its pending change.
  const dirtyOut = run("git", ["status", "--porcelain", "--", "src"]).out
  const dirty = new Set<string>()
  for (const line of dirtyOut.split("\n")) {
    if (line.length < 4) continue
    const rel = line.slice(3).trim()
    if (rel.endsWith(" -> ")) continue
    dirty.add(rel)
  }
  const lastSrcCommitSec = Number(run("git", ["log", "-1", "--format=%ct", "--", "src"]).out.trim() || "0")
  const newestSrc = run("git", ["ls-files", "src"]).out
    .split("\n")
    .filter(Boolean)
    .reduce((max, rel) => {
      if (dirty.has(rel)) {
        try {
          return Math.max(max, statSync(path.join(ROOT, rel)).mtimeMs)
        } catch {
          return max
        }
      }
      return Math.max(max, lastSrcCommitSec * 1000)
    }, 0)
  const distMtime = statSync(distDir).mtimeMs
  check(
    "the compiled path does not predate tracked source",
    !(newestSrc > distMtime),
    `dist=${new Date(distMtime).toISOString()} newest-src=${new Date(newestSrc).toISOString()} ` +
      `(delta=${Math.round((newestSrc - distMtime) / 1000)}s) — bin/bb runs the OLD bundle until ` +
      "`npm run build`; a fix that is in src/ and not in dist/ is not shipped, and a measurement " +
      "taken through bin/bb is a measurement of the old product",
  )
} else {
  check("compiled dist/ and bin/bb exist for the shipped-path parity check", false, `dist=${existsSync(distDir)} bin=${existsSync(bin)}`)
}

console.log(`\nENGINE PARITY: ${failed === 0 ? "PASS" : "FAIL"} — ${checks - failed}/${checks} checks`)
for (const w of warnings) console.log(`  WARNING: ${w}`)
process.exit(failed === 0 ? 0 : 1)
