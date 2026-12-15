// erlang P3 — WHAT IS bare-name-undeclared, row by row? (ER-D52)
//
// The P0 baseline counts 319 rows (2.9% of GAP) as `bare-name-undeclared` and states the row
// "carries no key that decides WHY it is unresolved". That is an ADMITTED UNKNOWN, not a cause.
// This probe opens them and names each row's actual construct, re-deriving NOTHING from source
// text: every class is read from the row's own metadata keys, and the partition must SUM to 319.
//
// It answers the task's question directly: are these local calls that SHOULD have bound (a binder
// defect), BIFs (a wrong-key defect, the ER-D51 shape), or genuine externals?
//
// usage: npx tsx validation/second-lanes/erlang/p3-bare-name-classify.ts <brain.db> [--sample N]
import Database from "better-sqlite3"

const dbPath = process.argv[2]
const positional = process.argv.slice(2).filter((a) => !a.startsWith("--"))
if (!dbPath) {
  console.error("usage: p3-bare-name-classify.ts <brain.db> [--sample N]")
  process.exit(2)
}
const sampleIdx = process.argv.indexOf("--sample")
const SAMPLE = sampleIdx > 0 ? Number(process.argv[sampleIdx + 1]) : 20

// The Erlang prelude BIF names an UNQUALIFIED call can mean. Deliberately the same shape as
// ER-D51's BUILTIN_TYPES: auto-imported names the compiler defines for every module.
const BIFS = new Set(`abs apply atom_to_binary atom_to_list binary_part binary_to_atom
binary_to_float binary_to_integer binary_to_list bit_size byte_size ceil date error exit
float float_to_binary float_to_list floor function_exported get hd integer_to_binary
integer_to_list is_atom is_binary is_bitstring is_boolean is_float is_function is_integer
is_list is_map is_map_key is_number is_pid is_port is_reference is_tuple length link
list_to_atom list_to_binary list_to_float list_to_integer list_to_tuple make_ref map_get
map_size max min node nodes now put round self setelement size spawn spawn_link spawn_monitor
spawn_opt statistics term_to_binary throw time tl tuple_size tuple_to_list unlink whereis`.split(/\s+/))
const OTP_BEHAVIOURS = new Set(["gen_server", "gen_statem", "gen_event", "supervisor", "application"])

const db = new Database(dbPath, { readonly: true })
const rows = db.prepare(`
select r.id, r.relationship_type k, r.target_external tgt, r.line_number ln,
       r.metadata m, f.relative_path p, s.name src
from brain_relationship r
join brain_symbol s on s.id = r.source_symbol_id
join brain_file f on f.id = s.file_id
where f.language = 'erlang' and r.target_symbol_id is null
  and json_extract(r.metadata,'$.erlangSpecific') = 1
  and json_extract(r.metadata,'$.bindingPolicy') is null
  and json_extract(r.metadata,'$.isExternalTarget') is null
  and json_extract(r.metadata,'$.externalReason') is null
  and coalesce(json_extract(r.metadata,'$.context'),'') not in
      ('macro use','remote function call','type reference','record member read','record field update')
  and coalesce(json_extract(r.metadata,'$.macroModule'),0) <> 1
  and coalesce(json_extract(r.metadata,'$.isRecordExpr'),0) <> 1
  and coalesce(json_extract(r.metadata,'$.isRemoteRecord'),0) <> 1
  and coalesce(json_extract(r.metadata,'$.isRecordType'),0) <> 1
order by r.id`).all() as any[]

/** Classify ONE row from its own metadata. Returns the construct, never a guess. */
function classify(r: any): { cls: string; why: string } {
  const j = JSON.parse(r.m)
  const tgt = String(r.tgt ?? "")
  if (j.isFileInclusion === true)
    return { cls: "header-include-path", why: "isFileInclusion=1: an -include/-include_lib PATH, not a name" }
  if (j.context === "fun value reference" && tgt.includes(":"))
    return { cls: "remote-fun-value", why: "fun value reference spelled module:function/arity — external by construction" }
  if (r.k === "implements" && j.behaviour !== undefined)
    return {
      cls: OTP_BEHAVIOURS.has(tgt) ? "otp-behaviour-known" : "behaviour-unknown",
      why: `-behaviour(${tgt}) — a behaviour NAME; ER-D6 publishes no symbol for it, so no target can exist`,
    }
  if (r.k === "implements") return { cls: "behaviour-unknown", why: "implements edge, no behaviour key" }
  if (r.k === "calls" && j.callArity !== undefined)
    return BIFS.has(tgt)
      ? { cls: "bif", why: `bare '${tgt}' is an auto-imported BIF` }
      : { cls: "LOCAL-CALL-BINDER-DEFECT", why: `unqualified call '${tgt}' with arity — declared in this file?` }
  if (BIFS.has(tgt)) return { cls: "bif", why: `bare '${tgt}' is an auto-imported BIF` }
  return { cls: "LOCAL-CALL-BINDER-DEFECT", why: `local construct '${tgt}' — enquire: declared in this file?` }
}

const tally = new Map<string, number>()
const detail: any[] = []
for (const r of rows) {
  const c = classify(r)
  tally.set(c.cls, (tally.get(c.cls) ?? 0) + 1)
  detail.push({ ...r, ...c })
}
console.log(`bare-name-undeclared rows: ${rows.length}  (gate: must equal the P0 bucket)`)
for (const [k, v] of [...tally].sort((a, b) => b[1] - a[1]))
  console.log(`  ${k.padEnd(26)} ${String(v).padStart(4)}  ${((100 * v) / rows.length).toFixed(1)}%`)

console.log(`\n── ${SAMPLE}-row sample (deterministic, ordered by row id) ──`)
for (const d of detail.slice(0, SAMPLE))
  console.log(`  ${d.cls.padEnd(24)} ${String(d.tgt ?? "").padEnd(42)} ${d.p}:${d.ln}`)

const bif = tally.get("bif") ?? 0
console.log(`\nBIF share: ${bif}/${rows.length} = ${((100 * bif) / rows.length).toFixed(2)}%`)
console.log(bif / rows.length > 0.3 ? "VERDICT: BIF-DOMINATED -> wrong-key fix licensed" : "VERDICT: NOT BIF-dominated -> no BIF claim; report the real constructs")
process.exit(0)
