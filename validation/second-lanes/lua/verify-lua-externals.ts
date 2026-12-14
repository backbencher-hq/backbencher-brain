// FALSIFIER for the lua HOST-API external claim. Proves, from the real analyzer over real files,
// that a call through a documented Neovim/LuaJIT host receiver (`vim`, `uv`, `jit`) is published as
// an EXTERNAL target on the key the store reads — and that the claim is withheld when the file
// declares the receiver itself.
//
// THREE CHECKS, each one falsifiable by the fix it guards:
//   1 a `vim.*` / `uv.*` / `jit.*` call whose chain the file never declares carries
//     `isExternalTarget = 1` (the key `brain_relationship.target_basis` tests), an
//     `externalKind` naming the host, and `externalReceiver`
//   2 the NESTED chain (`vim.loop.fs_open`, `vim.api.*`, `vim.fn.*`) is marked, which is the
//     population a receiver-only rule cannot reach — this is the check that fails if the chain
//     walk is removed and a head-only rule left in its place
//   3 the SHADOWING guard holds: a chain with a segment the file declares at or before the edge's
//     line is NOT marked. Paired with a non-vacuity requirement on BOTH populations in checks 1
//     and 3, so a run where nothing was marked (the un-fixed analyzer) FAILS rather than passes
//     for having found nothing to complain about — the failure mode that makes a green suite lie.
//
// exit 0 = all pass; exit 1 = a check failed.
import * as fs from "node:fs"
import * as path from "node:path"
import { ASTEngine } from "../../../src/ast/engine"

const root = process.argv[2]
if (!root) {
  console.error("usage: verify-lua-externals.ts <corpus root> [limit]")
  process.exit(1)
}
const limit = Number(process.argv[3] ?? 400)

const files: string[] = []
function walk(d: string) {
  if (files.length >= limit) return
  let es: fs.Dirent[]
  try { es = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
  for (const e of es) {
    if (files.length >= limit) return
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p)
    else if (e.name.endsWith(".lua")) files.push(p)
  }
}
walk(root)

const HOST = new Set(["vim", "uv", "jit"])
const KINDS = new Set(["neovim-api", "luv-api", "luajit-api"])

let hostMarked = 0
let nestedMarked = 0
let shadowedWithheld = 0
let shadowedSites = 0
const badKind: string[] = []
const wrongMark: string[] = []
// A host-API call site in the SOURCE TEXT whose chain the file never declares. Every such site
// must be marked, so this is the denominator check 1 is judged against — without it, check 1's
// "did anything get marked" half is satisfied by marking one row out of two hundred.
let unshadowedSites = 0
const unmarkedSites: string[] = []

// The oracle: a name the file declares BEFORE or ON a line, in any form that binds the name.
// It models the same one-sided rule the analyzer applies, so the test judges the analyzer's
// DECISION rather than re-deriving it — but it is built from the TEXT, independently of the
// analyzer's own `declaredAt`, so a broken guard cannot agree with a broken oracle.
function declaredAt(content: string): Map<string, number> {
  const out = new Map<string, number>()
  const re = /^\s*local\s+(?:function\s+)?([A-Za-z_][A-Za-z0-9_]*(?:\s*,\s*[A-Za-z_][A-Za-z0-9_]*)*)/gm
  let m: RegExpExecArray | null
  while ((m = re.exec(content))) {
    const line = content.slice(0, m.index).split("\n").length
    for (const part of m[1]!.split(",")) {
      const nm = part.trim()
      if (nm && !out.has(nm)) out.set(nm, line)
    }
  }
  return out
}

for (const f of files) {
  let content: string
  try { content = fs.readFileSync(f, "utf8") } catch { continue }
  let out: any
  try { out = await ASTEngine.parseFile(f, content) } catch { continue }
  const decl = declaredAt(content)
  const rows = out?.relationships ?? []
  const byLine = new Map<number, any[]>()
  for (const r of rows) {
    const ln = Number(r.line_number ?? 0)
    if (!byLine.has(ln)) byLine.set(ln, [])
    byLine.get(ln)!.push(r)
  }
  for (const r of rows) {
    const md = r.metadata ?? {}
    const chain: string[] | undefined = md.externalReceiverChain
      ? String(md.externalReceiverChain).split(".")
      : md.externalReceiver ? [String(md.externalReceiver)] : undefined
    if (!chain) continue
    const head = String(chain[0])
    if (!HOST.has(head)) {
      // a chain that is not a host chain has no business carrying this claim
      if (md.external && String(md.externalKind ?? "").endsWith("-api")) {
        badKind.push(`${path.basename(f)}:${r.line_number} ${chain.join(".")} kind=${md.externalKind}`)
      }
      continue
    }
    const line = Number(r.line_number ?? 0)
    // § 3 oracle: withheld iff ANY segment of the chain is declared at or before the edge.
    const shadowed = chain.some(seg => {
      const at = decl.get(seg)
      return at !== undefined && (at <= 0 || (line > 0 && at <= line))
    })
    const marked = md.isExternalTarget === 1 || md.isExternalTarget === true
    if (marked) {
      // nested = a receiver SPINE longer than the head identifier (`vim.loop`,
      // `vim.api`, `vim.fn`); direct = the host table itself (`vim.inspect`).
      if (chain.length > 1) nestedMarked++
      else hostMarked++
      if (!KINDS.has(String(md.externalKind))) {
        badKind.push(`${path.basename(f)}:${line} ${chain.join(".")} kind=${md.externalKind}`)
      }
      if (shadowed) wrongMark.push(`${path.basename(f)}:${line} ${chain.join(".")}`)
    }
  }
  // § 3, the WITHDRAWN side. A withheld row publishes no chain on purpose (the claim was not
  // made), so it cannot be found by looking for one — the population is located in the SOURCE
  // TEXT and then the analyzer's own rows on those lines are asked what they decided. A site is
  // shadowed when the head of its chain is declared at or before it; the analyzer must then carry
  // NO external claim on that line's rows for that callee.
  const lines = content.split("\n")
  for (let i = 0; i < lines.length; i++) {
    const site = lines[i]!.match(/\b(vim|uv|jit)\s*[.:]\s*([A-Za-z_][A-Za-z0-9_]*)/)
    if (!site) continue
    const head = site[1]!
    const callee = site[2]!
    const at = decl.get(head)
    const shadowedHere = at !== undefined && (at <= 0 || at <= i + 1)
    const rowsHere = (byLine.get(i + 1) ?? []).filter(
      (r: any) => String(r.target ?? "") === callee && String(r.type) === "calls",
    )
    if (shadowedHere) {
      shadowedSites++
      for (const r of rowsHere) {
        const md = r.metadata ?? {}
        if (md.isExternalTarget === 1 || md.isExternalTarget === true) {
          wrongMark.push(`${path.basename(f)}:${i + 1} ${head}.${callee} SHADOWED-BUT-MARKED`)
        } else {
          shadowedWithheld++
        }
      }
    } else {
      unshadowedSites++
      for (const r of rowsHere) {
        const md = r.metadata ?? {}
        if (!(md.isExternalTarget === 1 || md.isExternalTarget === true)) {
          if (unmarkedSites.length < 5) unmarkedSites.push(`${path.basename(f)}:${i + 1} ${head}.${callee}`)
        }
      }
    }
  }
}

let failed = 0
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`)
  if (!ok) failed++
}
console.log(`corpus ${files.length} files (${root})`)
check(
  "1 host-API calls carry isExternalTarget + a host externalKind",
  hostMarked > 0 && badKind.length === 0 && unshadowedSites > 0 && unmarkedSites.length === 0,
  `${hostMarked} marked of ${unshadowedSites} unshadowed call sites in source` +
    (unmarkedSites.length ? `; UNMARKED ${unmarkedSites.join("; ")}` : "") +
    (badKind.length ? `; bad-kind ${badKind.slice(0, 3).join("; ")}` : ""),
)
check(
  "2 NESTED chains are marked (not just the head identifier)",
  nestedMarked > 0,
  `${nestedMarked} nested (e.g. vim.loop.fs_open, vim.api.*)`,
)
check(
  "3 a declared receiver is WITHHELD, and the withheld population is non-empty",
  shadowedWithheld > 0 && wrongMark.length === 0,
  `${shadowedWithheld} withheld` + (wrongMark.length ? `; WRONGLY MARKED ${wrongMark.slice(0, 3).join("; ")}` : ""),
)
console.log(failed === 0 ? "\nPASS (3/3)" : `\nFAIL (${failed}/3)`)
process.exit(failed === 0 ? 0 : 1)
