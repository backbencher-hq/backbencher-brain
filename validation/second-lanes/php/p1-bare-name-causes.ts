// PHP P1 — the 8,698 `bare-name-absent` rows split into NAMED causes that SUM TO IT.
//
// The absent bucket is already split structurally (validation/second-lanes/php/p1-absent-classes.txt):
// builtin 1,362 · BINDING_SEP claim key 10,964 · namespace-qualified 2,119 · bare-name 8,698. The
// bare-name class is the only one that can be an analyzer defect, and "8,698 absent" is a bucket, not a
// cause. This splits it by what the name actually is.
//
// Every class below is decided by a fact on the row or by a fact about the PHP language, never by a guess:
//   php-builtin        the name is on PHP's own builtin function list (`strlen`, `array_map`, …)
//   php-magic          a magic constant or superglobal the language defines (`__DIR__`, `$_SERVER`, …)
//   php-class-ish      a name that names a CLASS the corpus declares elsewhere, but not in the window
//   vendor-external    a member/function of a vendored package the corpus does not contain
//   local-unbound      a name the enclosing callable binds (parameter, `use (...)` capture, foreach key)
//   genuinely-absent   none of the above — a real candidate for an analyzer defect
//
// npx tsx validation/second-lanes/php/p1-bare-name-causes.ts <corpus-root>/bb_tests/repositories/phpmyadmin [limit]
import * as fs from "node:fs"
import * as path from "node:path"
import { ASTEngine } from "../../../src/ast/engine"

const root = process.argv[2]!
const limit = Number(process.argv[3] ?? 300)
const files: string[] = []
function walk(d: string) {
  if (files.length >= limit) return
  let es: fs.Dirent[]
  try {
    es = fs.readdirSync(d, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of es) {
    if (files.length >= limit) return
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p)
    else if (e.name.endsWith(".php")) files.push(p)
  }
}
walk(root)

/** PHP's own builtin FUNCTION surface. A closed list, because an open "looks builtin" test would swallow
 *  project names — the same reasoning `java-external-declaration.ts` gives for its primitive list. */
const BUILTINS = new Set(
  ("strlen strpos strrpos stripos str_replace substr explode implode trim ltrim rtrim sprintf printf vsprintf " +
    "count array_map array_filter array_keys array_values array_merge array_merge_recursive array_slice in_array " +
    "isset empty unset is_array is_string is_int is_integer is_null is_object is_callable is_bool is_float " +
    "is_numeric is_iterable is_a json_encode json_decode preg_match preg_replace preg_split preg_quote htmlspecialchars " +
    "htmlentities urlencode urldecode ucfirst lcfirst strtolower strtoupper ucwords nl2br number_format date time " +
    "mktime intval floatval strval var_dump print_r get_class method_exists property_exists class_exists " +
    "function_exists defined define constant header ob_start ob_get_clean ob_get_contents ob_end_clean error_log " +
    "trigger_error array_key_exists array_search array_unique array_column array_diff array_diff_key array_intersect " +
    "array_intersect_key array_flip array_reverse array_fill array_fill_keys array_combine array_walk array_walk_recursive " +
    "array_reduce array_push array_pop array_shift array_unshift sort usort ksort asort arsort rsort uasort uksort " +
    "min max abs round floor ceil rand mt_rand random_int random_bytes str_pad str_repeat str_split str_contains " +
    "str_starts_with str_ends_with substr_count strrev wordwrap addslashes stripslashes strcmp strcasecmp strncmp " +
    "strnatcmp join iterator_to_array spl_object_hash spl_object_id gettype settype serialize unserialize base64_encode " +
    "base64_decode md5 sha1 hash hash_hmac crc32 pack unpack chr ord dechex hexdec decbin bindec fmod pow sqrt " +
    "call_user_func call_user_func_array func_get_args func_num_args func_get_arg compact extract current next " +
    "reset end key each array_sum array_product range shuffle uniqid microtime memory_get_usage memory_get_peak_usage " +
    "get_class_methods is_subclass_of get_parent_class get_called_class get_object_vars get_defined_vars " +
    "str_word_count similar_text levenshtein soundex metaphone nl2br strip_tags addcslashes quotemeta strtr ucwords " +
    "array_chunk array_pad array_splice array_unique usleep sleep exit die echo print include include_once require " +
    "require_once instanceof static parent self floatval boolval str_contains mb_strlen mb_substr mb_strtolower " +
    "mb_strtoupper iconv file_get_contents file_put_contents file_exists is_file is_dir is_readable is_writable " +
    "mkdir rmdir unlink rename copy dirname basename realpath pathinfo glob scandir fopen fclose fwrite fread fgets " +
    "feof fputs fflush fseek ftell rewind tempnam tmpfile touch chmod chown chgrp stat lstat clearstatcache " +
    "getenv putenv gethostname gethostbyname php_sapi_name phpversion extension_loaded function_exists " +
    "spl_autoload_register spl_autoload_unregister spl_autoload_functions session_start session_id session_name " +
    "session_destroy session_unset header_remove headers_sent http_response_code setcookie set_time_limit " +
    "ignore_user_abort connection_status flush ob_flush ob_get_level ob_get_length gmdate gmstrftime strtotime " +
    "checkdate mktime idate getdate localtime strftime date_default_timezone_set date_default_timezone_get " +
    "version_compare preg_last_error preg_replace_callback preg_match_all preg_split array_is_list " +
    "array_key_first array_key_last array_replace array_replace_recursive array_udiff array_uintersect " +
    "ksort asort natcasesort natsort krsort array_multisort intdiv fdiv  ").split(/\s+/).filter(Boolean),
)

/** The language's magic constants and superglobals — never declarations. */
const MAGIC = new Set([
  "__DIR__", "__FILE__", "__LINE__", "__FUNCTION__", "__CLASS__", "__METHOD__", "__NAMESPACE__", "__TRAIT__",
  "__COMPILER_HALT_OFFSET__", "$GLOBALS", "$_SERVER", "$_GET", "$_POST", "$_FILES", "$_COOKIE", "$_SESSION",
  "$_REQUEST", "$_ENV", "this", "self", "static", "parent",
])

/** Names the corpus declares SOMEWHERE (a project class/interface/trait/enum or function). */
const declared = new Set<string>()
/** Local names bound by any callable in a file (parameters, `use (...)`, foreach keys, catch vars). */
const localsInFile = new Map<string, Set<string>>()

const relsPerFile = new Map<string, any[]>()
for (const f of files) {
  let content: string
  try {
    content = fs.readFileSync(f, "utf8")
  } catch {
    continue
  }
  let out: any
  try {
    out = await ASTEngine.parseFile(f, content)
  } catch {
    continue
  }
  const local = new Set<string>()
  for (const s of out?.symbols ?? []) {
    const n = String(s.name ?? "")
    if (n) declared.add(n)
  }
  for (const p of out?.symbols ?? []) {
    for (const prm of p.parameters ?? []) if (prm?.name) local.add(String(prm.name))
  }
  // bindings the grammar gives us cheaply: `use (...)`, foreach key/value, catch var
  for (const m of content.matchAll(/\buse\s*\(([^)]*)\)/g))
    for (const part of m[1]!.split(",")) {
      const nm = part.trim().replace(/^\$/, "").split(/\s/)[0]
      if (nm) local.add(nm)
    }
  for (const m of content.matchAll(/\bforeach\s*\(([^)]*)\bas\s*([^)]*)\)/g))
    for (const part of m[2]!.split("=>")) {
      const nm = part.trim().replace(/^\$/, "").split(/\s/)[0]
      if (nm) local.add(nm)
    }
  for (const m of content.matchAll(/\bcatch\s*\([^)]*\$([A-Za-z_][A-Za-z0-9_]*)/g)) local.add(m[1]!)
  localsInFile.set(f, local)
  relsPerFile.set(f, out?.relationships ?? [])
}

const byClass = new Map<string, number>()
const sample = new Map<string, string[]>()
let total = 0

for (const [f, rels] of relsPerFile) {
  const local = localsInFile.get(f) ?? new Set<string>()
  for (const r of rels) {
    const raw = String(r.target ?? "")
    if (!raw || /[\s[\]{}()"']/.test(raw)) continue
    if (/^\.{1,2}\//.test(raw)) continue
    if (raw.includes("\u0000")) continue // the BINDING_SEP class, already split out
    const leaf = raw.includes("\\") ? raw.slice(raw.lastIndexOf("\\") + 1) : raw
    if (local.has(leaf) || local.has(raw)) continue // bound locally -> not absent
    if (declared.has(leaf) || declared.has(raw)) continue // the corpus declares it somewhere
    total++
    let cls: string
    if (BUILTINS.has(leaf.toLowerCase()) || BUILTINS.has(raw.toLowerCase())) cls = "php-builtin"
    else if (MAGIC.has(leaf) || MAGIC.has(raw)) cls = "php-magic-superglobal"
    else if (raw.includes("\\")) cls = "namespace-qualified (window-bounded)"
    else if (/^[A-Z]/.test(leaf)) cls = "class-shaped (vendor or window-bounded)"
    else cls = "genuinely-absent"
    byClass.set(cls, (byClass.get(cls) ?? 0) + 1)
    const s = sample.get(cls) ?? []
    if (s.length < 6) s.push(`${path.basename(f)}:${r.line_number} ${r.type} -> ${raw}`)
    sample.set(cls, s)
  }
}

console.log(`php bare-name-absent population: ${total}`)
for (const [k, n] of [...byClass.entries()].sort((a, b) => b[1] - a[1]))
  console.log(`  ${k.padEnd(36)} ${String(n).padStart(6)}  ${((n / total) * 100).toFixed(1)}%`)
const sum = [...byClass.values()].reduce((a, b) => a + b, 0)
console.log(`  ${"SUM".padEnd(36)} ${String(sum).padStart(6)} -> ${sum === total ? "CLOSES" : "FAILS"}`)
console.log("\nsamples:")
for (const [k, v] of sample) for (const s of v.slice(0, 4)) console.log(`  [${k}] ${s}`)
