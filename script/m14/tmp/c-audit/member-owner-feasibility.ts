/*
 * member-owner-feasibility.ts — could the analyzer name the OWNER of a field read, and is it worth it?
 *
 * Every field read publishes `uses f -> <member>` with `metadata.accessedFrom` (the receiver as
 * written) and `reasonCode: field-access-receiver-type-unresolved`. The bare member name is why a
 * several-structs-share-a-name target lands in the census's `ambiguous` column (measured at the closing
 * commit: sqlite 1,315 rows, redis 1,353, jq 233 — `tmp/c-audit/declaration-model-impact.ts` prints the
 * kind sets). The obvious alternative is to publish `<Type>.<member>`, which WOULD resolve, so the
 * question is whether the analyzer can determine `<Type>` often enough to be worth the change and the
 * false-edge risk that comes with inference.
 *
 * THIS PROBE ANSWERS IT WITH AN UPPER BOUND. For each `field_access` row it asks whether the receiver
 * is a simple identifier (`p`, not `p->next` or `(*p)` — those are a different problem) and whether the
 * receiver's declared type is available from what the analyzer ALREADY holds: the enclosing function's
 * parameter list, a file-scope variable symbol, or a struct/union declaration in the same file. The
 * third test is a loose textual one, so the answer is optimistic by construction — a rate this probe
 * calls "resolvable" is the most the design could ever claim.
 *
 * Measured at the closing commit (60 files / 45 for jq):
 *   sqlite  field reads 7,936 · owner determinable 1,390 = 17.5%   (248 parameter · 0 file-scope · 1,142 local)
 *   redis   field reads 2,430 · owner determinable   252 = 10.4%   (156 · 0 · 96)
 *   jq      field reads 1,511 · owner determinable   623 = 41.2%   (211 · 0 · 412)
 *
 * RULED — DO NOT DO IT. The remaining 59-90% are NOT a gap in the analyzer: the receiver is usually a
 * pointer parameter whose struct is declared in a HEADER, and C's per-file model (C-D2) is exactly why
 * the type is not in hand. So the change would buy at most 10-41% of the class, would replace a pinned
 * contract (`c/field-read-single-edge`) with an inferred target, and would introduce false owners where
 * the receiver's declaration is ambiguous or comes from a macro. The measured trade is recorded here so
 * the next wave does not re-litigate it from memory.
 *
 * Run: BB_CORPUS_ROOT=~/bb_tests/repositories bun run script/m14/tmp/c-audit/member-owner-feasibility.ts sqlite [cap]
 */
import { readdirSync, readFileSync, statSync } from "node:fs"
import * as path from "node:path"
import { parseFile } from "../../../../src/ast/pool-worker"

const CORPUS_ROOT = process.env.BB_CORPUS_ROOT ?? path.join(process.env.HOME ?? "", "bb_tests/repositories")
const repo = process.argv[2]
if (!repo) {
  console.error("usage: member-owner-feasibility.ts <repo> [cap]")
  process.exit(2)
}
const cap = Number(process.argv[3] ?? 60)
const SIZE_CAP = 1024 * 1024

const files: string[] = []
const walk = (p: string): void => {
  for (const entry of readdirSync(p, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue
    const q = path.join(p, entry.name)
    if (entry.isDirectory()) walk(q)
    else if (q.endsWith(".c")) files.push(q)
  }
}
walk(path.join(CORPUS_ROOT, repo))
files.sort()

let inspected = 0
let rows = 0
let simpleReceiver = 0
let viaParam = 0
let viaGlobal = 0
let viaLocal = 0
let unresolvable = 0

const isIdentifier = (s: string): boolean => {
  if (s.length === 0) return false
  const first = s[0]
  if (!((first >= "A" && first <= "Z") || (first >= "a" && first <= "z") || first === "_")) return false
  for (let i = 1; i < s.length; i++) {
    const c = s[i]
    const ok = (c >= "A" && c <= "Z") || (c >= "a" && c <= "z") || (c >= "0" && c <= "9") || c === "_"
    if (!ok) return false
  }
  return true
}

for (const file of files) {
  if (inspected >= cap) break
  if (statSync(file).size > SIZE_CAP) continue
  inspected++
  const src = readFileSync(file, "utf8")
  const result: any = await parseFile(file, src)
  const fnParams = new Map<string, Map<string, string>>()
  const globals = new Map<string, string>()
  for (const s of result.symbols ?? []) {
    if (String(s.kind) === "function") {
      const m = new Map<string, string>()
      for (const p of s.parameters ?? []) if (p?.name) m.set(String(p.name), String(p.type ?? ""))
      fnParams.set(String(s.name), m)
    } else if (String(s.kind) === "variable") {
      globals.set(String(s.name), String(s.type ?? ""))
    }
  }
  for (const rel of result.relationships ?? []) {
    if (String(rel.type) !== "uses") continue
    if (rel.metadata?.relationshipType !== "field_access") continue
    rows++
    const receiver = String(rel.metadata?.accessedFrom ?? "").trim()
    if (!isIdentifier(receiver)) { unresolvable++; continue }
    simpleReceiver++
    const params = fnParams.get(String(rel.source))
    if (params?.has(receiver) && /struct|union/.test(params.get(receiver) ?? "")) { viaParam++; continue }
    if (globals.has(receiver) && /struct|union/.test(globals.get(receiver) ?? "")) { viaGlobal++; continue }
    if (new RegExp(`(struct|union)\\s+\\w+\\s*\\*?\\s*${receiver}\\b`).test(src)) { viaLocal++; continue }
    unresolvable++
  }
}

const determinable = viaParam + viaGlobal + viaLocal
console.log(
  `${repo}: files=${inspected} field reads=${rows} simple-receiver=${simpleReceiver} · owner determinable ${determinable} ` +
    `(${((100 * determinable) / Math.max(1, rows)).toFixed(1)}%: ${viaParam} parameter · ${viaGlobal} file-scope · ${viaLocal} local) · ` +
    `NOT determinable ${unresolvable} (${((100 * unresolvable) / Math.max(1, rows)).toFixed(1)}%) — the receiver's type is in a header (C-D2).`,
)
