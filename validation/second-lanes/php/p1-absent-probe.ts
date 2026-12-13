// php: are the ABSENT-OR-EXTERNAL targets PHP BUILTINS (should be external) or project names the window
// missed? The distinction decides whether the 66.7% bucket is a defect or a corpus artifact.
import * as fs from "node:fs"
import * as path from "node:path"
import { ASTEngine } from "../../../src/ast/engine"

const root = process.argv[2]!
const limit = Number(process.argv[3] ?? 300)
const files: string[] = []
function walk(d: string) {
  if (files.length >= limit) return
  let es: fs.Dirent[]
  try { es = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
  for (const e of es) {
    if (files.length >= limit) return
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p)
    else if (e.name.endsWith(".php")) files.push(p)
  }
}
walk(root)

// pass 1: declarations
const byName = new Map<string, Set<string>>()
const byFile = new Map<string, Set<string>>()
const relsPerFile = new Map<string, any[]>()
for (const f of files) {
  let content: string
  try { content = fs.readFileSync(f, "utf8") } catch { continue }
  let out: any
  try { out = await ASTEngine.parseFile(f, content) } catch { continue }
  relsPerFile.set(f, out?.relationships ?? [])
  const names = new Set<string>()
  for (const s of out?.symbols ?? []) {
    const n = String(s.name ?? "")
    if (!n) continue
    names.add(n)
    const set = byName.get(n) ?? new Set<string>()
    set.add(f)
    byName.set(n, set)
  }
  byFile.set(f, names)
}

// PHP's builtin surface, as the LANGUAGE defines it (a fixed list, not a guess)
const BUILTINS = new Set(
  ("strlen strpos str_replace substr explode implode trim ltrim rtrim sprintf printf count array_map " +
    "array_filter array_keys array_values array_merge array_slice in_array isset empty unset is_array " +
    "is_string is_int is_null is_object is_callable json_encode json_decode file_get_contents file_put_contents " +
    "preg_match preg_replace preg_split htmlspecialchars htmlentities urlencode urldecode ucfirst lcfirst " +
    "strtolower strtoupper ucwords nl2br number_format date time mktime intval floatval strval var_dump print_r " +
    "get_class method_exists property_exists class_exists function_exists defined define constant header " +
    "ob_start ob_get_clean ob_end_clean error_log trigger_error array_key_exists array_search array_unique " +
    "array_column sort usort ksort asort rsort min max abs round floor ceil rand mt_rand array_shift " +
    "array_unshift array_push array_pop array_slice str_pad str_repeat str_split str_contains str_starts_with " +
    "str_ends_with substr_count strrev wordwrap addslashes stripslashes strcmp strcasecmp strncmp join " +
    "iterator_to_array spl_object_hash spl_object_id gettype settype serialize unserialize base64_encode " +
    "base64_decode md5 sha1 hash crc32 pack unpack chr ord dechex hexdec decbin bindec fmod pow sqrt " +
    "call_user_func call_user_func_array func_get_args func_num_args compact extract list each " +
    "array_diff array_intersect array_flip array_reverse array_fill array_combine array_walk array_reduce " +
    "range shuffle uniqid microtime memory_get_usage get_class_methods is_subclass_of get_parent_class " +
    "is_a instanceof static parent self").split(" "),
)

let absent = 0
let absentBuiltin = 0
let absentProject = 0
const projectSample: string[] = []
const byClass = new Map<string, number>()
for (const [f, rels] of relsPerFile) {
  const local = byFile.get(f) ?? new Set<string>()
  for (const r of rels) {
    const t = String(r.target ?? "")
    if (!t || /[\s[\]{}()"']/.test(t)) continue
    if (/^\.{1,2}\//.test(t)) continue
    const leaf = t.includes("\\") ? t.slice(t.lastIndexOf("\\") + 1) : t.includes(".") ? t.slice(t.lastIndexOf(".") + 1) : t
    if (local.has(leaf) || local.has(t)) continue
    const files_ = byName.get(leaf) ?? byName.get(t)
    if (files_ && files_.size > 0) continue
    absent++
    // Classify the "other" mass into STRUCTURAL classes, because "94% other" is not a cause.
    if (BUILTINS.has(leaf) || BUILTINS.has(t)) { absentBuiltin++; continue }
    // 1. a BINDING_SEP claim key (types.ts:335) - the fleet's local-binding mechanism, not a name
    if (t.includes("\u0000")) { byClass.set("binding-sep-claim-key", (byClass.get("binding-sep-claim-key") ?? 0) + 1); continue }
    // 2. a NAMESPACE-QUALIFIED name: the class may simply be outside the sampled window
    if (t.includes("\\") || t.includes(".")) { byClass.set("namespace-qualified", (byClass.get("namespace-qualified") ?? 0) + 1); continue }
    // 3. a CONSTANT-FOLDED path: a target that embeds a constant name inside a path
    if (/^[A-Z_]+\//.test(t) || /[A-Z_]{3,}[a-z]/.test(t) && t.includes("/")) { byClass.set("constant-folded-path", (byClass.get("constant-folded-path") ?? 0) + 1); continue }
    byClass.set("bare-name-absent", (byClass.get("bare-name-absent") ?? 0) + 1)
    absentProject++
    if (projectSample.length < 10) projectSample.push(`${path.basename(f)} ${r.type} -> ${t}`)
  }
}
console.log(`absent targets ${absent}`)
console.log(`  PHP BUILTIN (should be external)   ${absentBuiltin}  ${((absentBuiltin / absent) * 100).toFixed(1)}%`)
console.log(`  other / project-shaped             ${absentProject}  ${((absentProject / absent) * 100).toFixed(1)}%`)
console.log(`  structural classes of the "other" mass:`)
for (const [k, n] of [...byClass.entries()].sort((a, b) => b[1] - a[1])) console.log(`    ${k.padEnd(24)} ${String(n).padStart(6)}`)
console.log(`  sample of the BARE-NAME class (the only fixable one):`)
for (const s of projectSample) console.log(`    ${s}`)
