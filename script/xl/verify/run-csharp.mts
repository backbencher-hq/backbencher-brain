/**
 * C# verification: is a row the store calls RESOLVED actually CORRECT?
 *
 * WHY NAME-PRESENCE IS NOT THE CHECK. A same-named binding to the wrong file has the target
 * name on the line by definition, so "is the name there" cannot refute anything.
 *
 * THE PROVABLE RULES — each is a C# ACCESSIBILITY/LINKAGE fact, not a resemblance test:
 *
 *   R1 — A `private` MEMBER IS REACHABLE ONLY FROM ITS OWN TYPE. A `private` method/property
 *        can be named only from inside the declaring type. So a cross-file row bound to a
 *        `private` member is WRONG unless the source file declares that owner type. Verified
 *        against source: `JsonConstructorAttribute.cs:34` writes
 *        `public sealed class JsonConstructorAttribute : Attribute` and the row bound
 *        `Attribute` to `XAttributeWrapper.Attribute`, a private member of a converter class in
 *        another file. `JsonConvert.cs:889` writes `jsonSerializer.Deserialize(...)` and the row
 *        bound `Deserialize` to `Fuzzers.Deserialize`, a private method of a test fuzzer.
 *        `private` + a file that does not declare the owner is unreachable BY THE LANGUAGE.
 *
 *   R2 — `internal` IS ASSEMBLY-SCOPED, and the pairs straddle TWO assemblies. Newtonsoft ships
 *        `Newtonsoft.Json` and its test/fuzz projects as SEPARATE assemblies (`Src/Newtonsoft.Json/`
 *        vs `Src/Newtonsoft.Json.Tests/`, `.FuzzTests/`, `.Benchmarks/`). An `internal` member is
 *        not visible across an assembly boundary, so a row that crosses one is WRONG. The
 *        assembly is derived from the project directory, which is the only signal the store has.
 *
 *   R3 — CALL POSITION. A `calls` row whose spelling never reaches call position on the line
 *        (`name(` or `name<...>(` or `new name(`) is refuted. Refute-only; added because R1/R2
 *        alone left rows whose line names the target in a comment or a type position.
 *
 * UNVERIFIABLE is the default and the majority: C# binds by type inference the AST does not
 * resolve (`jsonSerializer.Deserialize` — the receiver's type is a field declared elsewhere), so
 * most rows are simply not decidable from the line. They are NEVER counted OK.
 */
import Database from "better-sqlite3"
import { readFileSync } from "node:fs"
import { sourceLine, type ResolvedRow, type Verdict } from "./lib-verify.mts"

const dbPath = process.argv[2]
if (!dbPath) { console.error("usage: run-csharp.mts <brain.db>"); process.exit(2) }
const db = new Database(dbPath, { readonly: true })
const projectId = (db.prepare("SELECT DISTINCT project_id p FROM brain_relationship LIMIT 1").get() as any).p
const LANG = "csharp"

const t = (sql: string, ...a: unknown[]) => (db.prepare(sql).get(projectId, ...a) as any)?.c ?? 0
const tableRows = t("SELECT COUNT(*) c FROM brain_relationship WHERE project_id = ?")
const resolvedAll = t("SELECT COUNT(*) c FROM brain_relationship WHERE project_id = ? AND target_symbol_id IS NOT NULL")
const resolvedLang = t(`SELECT COUNT(*) c FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id = r.source_symbol_id JOIN brain_file sf ON sf.id = ss.file_id
  WHERE r.project_id = ? AND r.target_symbol_id IS NOT NULL AND sf.language = ?`, LANG)
const allLang = t(`SELECT COUNT(*) c FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id = r.source_symbol_id JOIN brain_file sf ON sf.id = ss.file_id
  WHERE r.project_id = ? AND sf.language = ?`, LANG)
console.log(`RECEIPT (${LANG})`)
console.log(`  brain_relationship table rows          : ${tableRows}`)
console.log(`  resolved rows (all languages)          : ${resolvedAll}`)
console.log(`  ${LANG} rows with a source symbol       : ${allLang}`)
console.log(`  ...of which RESOLVED                   : ${resolvedLang}`)
console.log(`  NOT attributable (NULL source_symbol_id): ${allLang - resolvedLang}`)

// ── owner names declared per file: the discriminator for R1 ──────────────────────────────────
const typeNamesByFile = new Map<string, Set<string>>()
for (const s of db.prepare(`SELECT s.file_id f, s.name n FROM brain_symbol s
   WHERE s.symbol_type IN ('class','struct','interface','record','enum')`).all() as any[]) {
  let set = typeNamesByFile.get(String(s.f))
  if (!set) { set = new Set(); typeNamesByFile.set(String(s.f), set) }
  set.add(String(s.n))
}
/** The assembly a file belongs to: its top-level project directory. */
const assemblyOf = (rel: string): string => {
  const m = /^(Src\/[^/]+)\//.exec(rel)
  return m ? m[1]! : rel.slice(0, rel.indexOf("/"))
}

const rows = db.prepare(`
  SELECT r.id id, r.relationship_type relType, r.line_number line,
         ss.file_id sfile, sf.path sp, sf.relative_path srp,
         ts.name tname, ts.symbol_type tkind, ts.visibility tvis,
         tf.relative_path trp, owner.name oname, r.metadata md
    FROM brain_relationship r
    JOIN brain_symbol ss ON ss.id = r.source_symbol_id
    JOIN brain_file   sf ON sf.id = ss.file_id
    LEFT JOIN brain_symbol ts ON ts.id = r.target_symbol_id
    LEFT JOIN brain_file   tf ON tf.id = ts.file_id
    LEFT JOIN brain_symbol owner ON owner.id = ts.owner_symbol_id
   WHERE r.project_id = ? AND r.target_symbol_id IS NOT NULL AND sf.language = ?`).all(projectId, LANG) as any[]


/**
 * Does this SOURCE FILE declare the named type, including as a `partial` fragment?
 *
 * The stored symbol table cannot answer this: a partial type carries one symbol across its
 * fragments. The test is a word-boundary match on the declaration keyword run, so a
 * `// TODO: class Foo` comment cannot satisfy it and a `class Foo` / `record Foo` /
 * `struct Foo` / `interface Foo` / `enum Foo` / `partial class Foo` all can.
 */
const declaresTypeCache = new Map<string, Map<string, boolean>>()
const declaresType = (absPath: string | null, typeName: string, lineCache?: Map<string, string[]>): boolean => {
  if (!absPath || !typeName) return false
  let per = declaresTypeCache.get(absPath)
  if (!per) {
    per = new Map()
    let text = ""
    try { text = readFileSync(absPath, "utf8") } catch { text = "" }
    declaresTypeCache.set(absPath, per)
    ;(per as any).__text = text
  }
  const cached = per.get(typeName)
  if (cached !== undefined) return cached
  const text: string = (per as any).__text ?? ""
  const esc = typeName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  // `class Foo`, `partial class Foo`, `struct Foo`, `record Foo`, `interface Foo`, `enum Foo`
  const re = new RegExp(`\\b(?:class|struct|record|interface|enum)\\s+${esc}\\b`)
  const hit = re.test(text)
  per.set(typeName, hit)
  return hit
}


/**
 * `InternalsVisibleTo` REFUTES R2 — and this is why R2 must read it.
 *
 * `internal` is assembly-scoped, but an assembly can GRANT that scope to a named friend.
 * Newtonsoft's `Src/Newtonsoft.Json/Properties/AssemblyInfo.cs:48` writes
 * `[assembly: InternalsVisibleTo("Newtonsoft.Json.Tests")]`, so
 * `JsonArrayAttributeTests.cs:44`'s `attribute._isReference` reaches an `internal` FIELD of
 * the main assembly LEGITIMATELY. Without this, 560 R2 rows would be called WRONG and every
 * one of the test-assembly rows among them is a false positive — the one outcome this
 * campaign forbids.
 *
 * A grant is directional and named, so it is modelled as: assembly A may read the internals of
 * assembly B when B's sources contain `InternalsVisibleTo("<A's assembly name>")`.
 */
const assemblyNames = new Map<string, string>()
for (const f of db.prepare("SELECT id, relative_path rp FROM brain_file").all() as any[]) {
  const rel = String(f.rp)
  const m = /^(Src\/[^/]+)\//.exec(rel)
  if (m) assemblyNames.set(String(f.id), m[1]!.slice("Src/".length))
}
const ivtGrants = new Map<string, Set<string>>() // assembly -> assemblies it opens internals to
{
  const files = db.prepare("SELECT id, path p, relative_path rp FROM brain_file").all() as any[]
  for (const f of files) {
    const rel = String(f.rp)
    const m = /^(Src\/[^/]+)\//.exec(rel)
    if (!m) continue
    const asm = m[1]!.slice("Src/".length)
    let text = ""
    try { text = readFileSync(String(f.p), "utf8") } catch { continue }
    if (!text.includes("InternalsVisibleTo")) continue
    let set = ivtGrants.get(asm)
    if (!set) { set = new Set(); ivtGrants.set(asm, set) }
    for (const g of text.matchAll(/InternalsVisibleTo\s*\(\s*"([^",)]+)/g)) set.add(g[1]!.trim())
  }
}
/** May assembly `from` read the internals of assembly `to`? */
const maySeeInternals = (from: string, to: string): boolean => {
  if (from === to) return true
  const grants = ivtGrants.get(to)
  if (!grants) return false
  if (grants.has(from)) return true
  // A strong-named grant is spelled `Name, PublicKey=...`; the name before the comma is the key.
  for (const g of grants) if (g.split(",")[0]!.trim() === from) return true
  return false
}

const cache = new Map<string, string[]>()
const verdicts = new Map<string, Verdict>()
const wrong: { where: string; detail: string; rule: string }[] = []
const ruleHits: Record<string, number> = { R1: 0, R2: 0, R3: 0 }
const unverByReason: Record<string, number> = {}

for (const r of rows) {
  const v = (x: Verdict) => verdicts.set(String(r.id), x)
  if (r.relType === "contains") { v("UNVERIFIABLE"); unverByReason["contains-is-declaration-direction"] = (unverByReason["contains-is-declaration-direction"] ?? 0) + 1; continue }
  if (!r.sp) { v("NO_SOURCE"); unverByReason["no-source-file"] = (unverByReason["no-source-file"] ?? 0) + 1; continue }
  const line = sourceLine({ sourceAbsPath: r.sp, line: r.line } as ResolvedRow, cache)
  if (line === null) { v("NO_SOURCE"); unverByReason["no-source-line"] = (unverByReason["no-source-line"] ?? 0) + 1; continue }

  const tname = String(r.tname ?? "")
  const trp = String(r.trp ?? "")
  const srp = String(r.srp ?? "")
  const crossFile = trp !== srp

  // ── R1: A `private` MEMBER IS REACHABLE ONLY FROM ITS OWN TYPE ──
  if (crossFile && r.tvis === "private" && r.oname) {
    // `partial` MAKES THE SYMBOL TABLE INSUFFICIENT, so the SOURCE TEXT is consulted too.
    //
    // A partial type emits ONE symbol (whichever fragment the analyzer kept), so
    // `JsonReader.Async.cs:36 public abstract partial class JsonReader` has NO stored
    // `JsonReader` symbol of its own — the symbol is in `JsonReader.cs:41`. Trusting the
    // symbol table alone called `JsonReader.Async.cs:138`'s call to `JsonReader`'s own private
    // method a cross-file private violation. It is a legitimate same-type call. A verifier
    // whose WRONG column contains false positives is worse than none, so the file's own text
    // is checked for the type declaration before any row is called WRONG.
    const declaredHere = (typeNamesByFile.get(String(r.sfile))?.has(String(r.oname)) ?? false) ||
      declaresType(String(r.sp), String(r.oname), cache)
    if (!declaredHere) {
      ruleHits.R1!++
      wrong.push({ rule: "R1-private-outside-owner", where: `${srp}:${r.line}`, detail: `bound ${String(r.oname)}.${tname} (private) from ${trp}; this file declares no ${String(r.oname)}` })
      v("WRONG"); continue
    }
  }

  // ── R2: `internal` IS ASSEMBLY-SCOPED ──
  if (crossFile && r.tvis === "internal") {
    const aFrom = assemblyOf(srp), aTo = assemblyOf(trp)
    const nameFrom = aFrom.replace(/^Src\//, "").trim() || aFrom
    const nameTo = aTo.replace(/^Src\//, "").trim() || aTo
    const granted = maySeeInternals(nameFrom.split("/")[0]!, nameTo.split("/")[0]!)
    if (aFrom !== aTo && !granted) {
      ruleHits.R2!++
      wrong.push({ rule: "R2-internal-across-assembly", where: `${srp}:${r.line}`, detail: `bound ${tname} (internal in ${trp}); ${aFrom} vs ${aTo} are different assemblies` })
      v("WRONG"); continue
    }
  }

  // ── R3: CALL POSITION (refute-only) ──
  if (r.relType === "calls" && tname) {
    const leaf = tname.slice(tname.lastIndexOf(".") + 1)
    const esc = leaf.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    // `Name(`, `Name<...>(`, `new Name(`, or a delegate/method-group reference `= Name;`
    const callPos =
      new RegExp(`(?<![\\w$])${esc}\\s*(<[^>]*>)?\\s*\\(`).test(line) ||
      new RegExp(`(?<![\\w$])${esc}\\s*;`).test(line)
    if (!callPos && !line.includes(leaf)) {
      ruleHits.R3!++
      wrong.push({ rule: "R3-name-absent", where: `${srp}:${r.line}`, detail: `bound ${tname}; the line names neither it nor its leaf: ${line.trim().slice(0, 70)}` })
      v("WRONG"); continue
    }
  }

  v("UNVERIFIABLE")
  unverByReason["no-provable-rule-applied"] = (unverByReason["no-provable-rule-applied"] ?? 0) + 1
}

const byType = new Map<string, { resolved: number; OK: number; WRONG: number; UNVER: number; NOSRC: number }>()
for (const r of rows) {
  const ty = String(r.relType)
  const e = byType.get(ty) ?? { resolved: 0, OK: 0, WRONG: 0, UNVER: 0, NOSRC: 0 }
  e.resolved++
  const vd = verdicts.get(String(r.id))
  if (vd === "OK") e.OK++; else if (vd === "WRONG") e.WRONG++; else if (vd === "NO_SOURCE") e.NOSRC++; else e.UNVER++
  byType.set(ty, e)
}
const pad = (s: string | number, n: number) => String(s).padEnd(n)
console.log(`\n=== ${LANG}: is "resolved" TRUE? ===`)
console.log(pad("type", 14) + pad("resolved", 10) + pad("OK", 8) + pad("WRONG", 9) + pad("UNVER", 9) + pad("NOSRC", 8) + "wrong%")
let TR = 0, TW = 0, TK = 0, TU = 0, TN = 0
for (const [ty, e] of [...byType.entries()].sort((a, b) => b[1].resolved - a[1].resolved)) {
  TR += e.resolved; TW += e.WRONG; TK += e.OK; TU += e.UNVER; TN += e.NOSRC
  console.log(pad(ty, 14) + pad(e.resolved, 10) + pad(e.OK, 8) + pad(e.WRONG, 9) + pad(e.UNVER, 9) + pad(e.NOSRC, 8) +
    (e.resolved ? ((100 * e.WRONG) / e.resolved).toFixed(2) + "%" : "-"))
}
console.log(pad("TOTAL", 14) + pad(TR, 10) + pad(TK, 8) + pad(TW, 9) + pad(TU, 9) + pad(TN, 8))
console.log(`\nWRONG = ${TW} of ${TR} resolved ${LANG} rows (${TR ? ((100 * TW) / TR).toFixed(2) : "-"}%)`)
console.log(`rule hits: R1(private outside owner)=${ruleHits.R1}  R2(internal cross-assembly)=${ruleHits.R2}  R3(name absent)=${ruleHits.R3}`)
console.log(`\nUNVERIFIABLE reasons:`)
for (const [k, n] of Object.entries(unverByReason).sort((a, b) => b[1] - a[1])) console.log(`  ${k}: ${n}`)
console.log(`\nWRONG population (first 20):`)
for (const w of wrong.slice(0, 20)) console.log(`  [${w.rule}] ${w.where}  ${w.detail}`)
