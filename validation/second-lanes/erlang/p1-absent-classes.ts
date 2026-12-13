// erlang: classify the ABSENT-OR-EXTERNAL mass. Are the targets PREPROCESSOR MACROS (?MODULE/?LINE),
// BIFs (language builtins), or real project names the window missed?
//
// The distinction is a P1 CAUSE, and erlang's census named 20,660 rows "absent" without one.
import * as fs from "node:fs"
import * as path from "node:path"
import { ASTEngine } from "../../../src/ast/engine"

const root = process.argv[2]!
const limit = Number(process.argv[3] ?? 200)
const files: string[] = []
function walk(d: string) {
  if (files.length >= limit) return
  let es: fs.Dirent[]
  try { es = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
  for (const e of es) {
    if (files.length >= limit) return
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p)
    else if (/\.(erl|hrl)$/.test(e.name)) files.push(p)
  }
}
walk(root)

const byName = new Map<string, Set<string>>()
const byFile = new Map<string, Set<string>>()
const relsPerFile = new Map<string, any[]>()
const macroNames = new Set<string>()

for (const f of files) {
  let content: string
  try { content = fs.readFileSync(f, "utf8") } catch { continue }
  // macros DECLARED in this corpus: `-define(NAME, ...)` — the language's own declaration form
  for (const m of content.matchAll(/-\s*define\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)/g)) macroNames.add(m[1]!)
  let out: any
  try { out = await ASTEngine.parseFile(f, content) } catch { continue }
  relsPerFile.set(f, out?.relationships ?? [])
  const names = new Set<string>()
  for (const s of out?.symbols ?? []) {
    const n = String(s.name ?? "")
    if (n) { names.add(n); const set = byName.get(n) ?? new Set<string>(); set.add(f); byName.set(n, set) }
  }
  byFile.set(f, names)
}

// The preprocessor's OWN macros — defined by the language, not by any file
const BUILTIN_MACROS = new Set(["MODULE", "MODULE_STRING", "FILE", "LINE", "MACHINE", "FUNCTION_NAME", "FUNCTION_ARITY", "OTP_RELEASE"])
// erlang's auto-imported BIF surface (no module qualification needed)
const BIFS = new Set(
  ("self spawn spawn_link spawn_monitor send exit kill link unlink monitor demonitor register unregister whereis " +
    "processes process_info is_process_alive length hd tl tuple_size element setelement append_to_list " +
    "atom_to_list list_to_atom integer_to_list list_to_integer float_to_list list_to_float abs max min round " +
    "trunc float size byte_size bit_size binary_to_list list_to_binary binary_to_atom atom_to_binary " +
    "binary_to_term term_to_binary is_atom is_integer is_float is_number is_binary is_list is_tuple is_map " +
    "is_function is_pid is_port is_reference is_record is_boolean andalso orelse not error throw exit " +
    "apply put get erase make_ref now date time node nodes check_process_code garbage_collect " +
    "atom_to_binary binary_to_atom bitstring_to_list list_to_bitstring list_to_pid pid_to_list " +
    "port_to_list list_to_port ref_to_list list_to_ref term_to_binary statistics system_info " +
    "start_timer read_timer cancel_timer send_after start_timer open_port port_close port_command " +
    "float_to_binary binary_to_float list_to_tuple tuple_to_list integer_to_binary binary_to_integer " +
    "list_to_existing_atom iolist_to_binary iolist_size display halt unique_integer").split(" "),
)

const byClass = new Map<string, number>()
const sample = new Map<string, string[]>()
let absent = 0
for (const [f, rels] of relsPerFile) {
  const local = byFile.get(f) ?? new Set<string>()
  // AN ERLANG TARGET IS OFTEN AN MFA — `io:format/2`, `erl_ddll:load_driver/2`. The name to look for is
  // the FUNCTION, so the arity suffix and the module qualifier are stripped BEFORE the declaration test.
  // Without this the probe reported 96.7% "bare-name-absent" and every sample was a remote call.
  const nameOf = (x: string): string => {
    const noArity = x.replace(/\/\d+$/, "")
    const last = noArity.includes(":") ? noArity.slice(noArity.lastIndexOf(":") + 1) : noArity
    return last.includes(".") ? last.slice(last.lastIndexOf(".") + 1) : last
  }
  for (const r of rels) {
    const raw = String(r.target ?? "")
    if (!raw || /[\s[\]{}()"']/.test(raw)) continue
    if (/^\.{1,2}\//.test(raw)) continue
    const t = nameOf(raw)
    if (local.has(t) || local.has(raw)) continue
    const cands = byName.get(t) ?? byName.get(raw)
    if (cands && cands.size > 0) continue
    // a REMOTE call names its module, so it is external by construction, not absent by accident
    if (raw.includes(":")) { byClass.set("remote-call (module-qualified)", (byClass.get("remote-call (module-qualified)") ?? 0) + 1); absent++; continue }
    absent++
    let cls: string
    if (BUILTIN_MACROS.has(t)) cls = "preprocessor-builtin-macro"
    else if (macroNames.has(t)) cls = "corpus-declared-macro"
    else if (BIFS.has(t)) cls = "language-bif"
    else if (/^[A-Z_][A-Z0-9_]*$/.test(t)) cls = "unresolved-ALL-CAPS (macro-shaped, undeclared)"
    else cls = "bare-name-absent"
    byClass.set(cls, (byClass.get(cls) ?? 0) + 1)
    const s = sample.get(cls) ?? []
    if (s.length < 4) s.push(`${path.basename(f)} ${r.type} -> ${t}`)
    sample.set(cls, s)
  }
}
console.log(`absent targets ${absent}`)
for (const [k, n] of [...byClass.entries()].sort((a, b) => b[1] - a[1]))
  console.log(`  ${k.padEnd(42)} ${String(n).padStart(6)}  ${((n / absent) * 100).toFixed(1)}%`)
console.log("\nsamples:")
for (const [k, v] of sample) for (const s of v) console.log(`  [${k}] ${s}`)
