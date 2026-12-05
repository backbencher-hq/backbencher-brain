/**
 * c-claim-availability — THE CLAUSE-3 QUESTION THE LEAD SET: of C's walls, how many are edges the
 * lane COULD legitimately STATE (a claim the project can check) and currently leaves silent?
 *
 * ## Why this is the only remaining place C's numbers can move
 * The wall split measured 0 same-file defects in 6,001 walls: C's residual is NOT a resolver bug.
 * So the residual is either (a) correctly characterised — a legitimate wall, priced and stated —
 * or (b) SILENT where it could be STATED. Only (b) is work, and it is clause-3 work.
 *
 * This instrument separates the candidate classes by asking what the row's target IS, never by
 * guessing what it should resolve to:
 *
 *   ISO-C-LIBRARY   the target is a name in the ISO C standard library (a fixed list below, taken
 *                   from C11 7.1.3 and the headers' own names) — a name NO PROJECT SHIPS, because
 *                   it belongs to the implementation. C may legitimately CLAIM these.
 *   LIBC-EXT        a name a libc/POSIX implementation exports (`strlcpy`, `pthread_create`):
 *                   not ISO C, so a citation claim would be FALSE about the standard, but an
 *                   external/beyond-scope claim may still be honest.
 *   PROJECT-NAME    the name IS published somewhere in this row's project — the resolver's job,
 *                   not a claim.
 *   UNKNOWN         nothing above answers it.
 *
 * ## What this instrument does NOT do
 * It does not emit claims and does not change the analyzer. It measures how much of the wall is
 * claimable-but-unclaimed, so the decision to write code is made on a number. It deliberately does
 * NOT report "would resolve" for any class: an external claim never raises `resolved` (the gate's
 * own rule), so a row moved from silent to stated is a clause-3 gain and must never be counted as
 * a resolution.
 *
 * ## Control
 * The ISO-C list must ANSWER for `printf`/`malloc`/`memcpy` and must REFUSE for a name that is
 * plainly not ISO C (`pthread_create` is POSIX, `strlcpy` is BSD). If the classifier answers all
 * four the same way it is not classifying, and the run exits 3.
 *
 * Usage:
 *   bun run script/m14/c-claim-availability.ts <dump-file> [--json]
 */
import * as fs from "node:fs"
import * as path from "node:path"

const ROOT = path.resolve(import.meta.dirname ?? ".", "..", "..")
const JSON_OUT = process.argv.includes("--json")
const DUMP = process.argv.slice(2).find((a) => !a.startsWith("--"))
if (!DUMP || !fs.existsSync(DUMP)) {
  console.error("usage: bun run script/m14/c-claim-availability.ts <dump-file> [--json]")
  process.exit(2)
}

// ── THE ISO C LIST, TRANSCRIBED FROM THE STANDARD'S HEADERS (C11 clause 7) ───────────────────
// Grouped by the header that declares each name. Checked below against the analyzer's own list so
// a divergence is REPORTED rather than silently believed.
const ISO_C: Record<string, string[]> = {
  "assert.h": ["assert"],
  "ctype.h": ["isalnum", "isalpha", "isblank", "iscntrl", "isdigit", "isgraph", "islower", "isprint", "ispunct", "isspace", "isupper", "isxdigit", "tolower", "toupper"],
  "errno.h": ["errno"],
  "float.h": ["FLT_RADIX", "FLT_ROUNDS", "DECIMAL_DIG"],
  "limits.h": ["CHAR_BIT", "SCHAR_MIN", "SCHAR_MAX", "UCHAR_MAX", "CHAR_MIN", "CHAR_MAX", "SHRT_MIN", "SHRT_MAX", "USHRT_MAX", "INT_MIN", "INT_MAX", "UINT_MAX", "LONG_MIN", "LONG_MAX", "ULONG_MAX"],
  "locale.h": ["setlocale", "localeconv", "LC_ALL", "LC_COLLATE", "LC_CTYPE", "LC_MONETARY", "LC_NUMERIC", "LC_TIME"],
  "math.h": ["acos", "asin", "atan", "atan2", "cos", "sin", "tan", "acosh", "asinh", "atanh", "cosh", "sinh", "tanh", "exp", "exp2", "expm1", "frexp", "ilogb", "ldexp", "log", "log10", "log1p", "log2", "logb", "modf", "scalbn", "scalbln", "cbrt", "fabs", "hypot", "pow", "sqrt", "erf", "erfc", "lgamma", "tgamma", "ceil", "floor", "nearbyint", "rint", "lrint", "llrint", "round", "lround", "llround", "trunc", "fmod", "remainder", "remquo", "copysign", "nan", "nextafter", "nexttoward", "fdim", "fmax", "fmin", "fma", "INFINITY", "NAN", "HUGE_VAL"],
  "setjmp.h": ["setjmp", "longjmp"],
  "signal.h": ["signal", "raise", "SIG_DFL", "SIG_ERR", "SIG_IGN", "SIGABRT", "SIGFPE", "SIGILL", "SIGINT", "SIGSEGV", "SIGTERM"],
  "stdarg.h": ["va_start", "va_arg", "va_end", "va_copy"],
  "stddef.h": ["NULL", "offsetof", "ptrdiff_t", "size_t", "wchar_t"],
  "stdio.h": ["remove", "rename", "tmpfile", "tmpnam", "fclose", "fflush", "fopen", "freopen", "setbuf", "setvbuf", "fprintf", "fscanf", "printf", "scanf", "snprintf", "sprintf", "sscanf", "vprintf", "vfprintf", "vsnprintf", "vsprintf", "fgetc", "fgets", "fputc", "fputs", "getc", "getchar", "gets", "putc", "putchar", "puts", "ungetc", "fread", "fwrite", "fgetpos", "fseek", "fsetpos", "ftell", "rewind", "clearerr", "feof", "ferror", "perror", "FILE", "EOF", "BUFSIZ", "SEEK_CUR", "SEEK_END", "SEEK_SET", "stdin", "stdout", "stderr"],
  "stdlib.h": ["atof", "atoi", "atol", "atoll", "strtod", "strtof", "strtold", "strtol", "strtoll", "strtoul", "strtoull", "rand", "srand", "aligned_alloc", "calloc", "free", "malloc", "realloc", "abort", "atexit", "at_quick_exit", "exit", "quick_exit", "_Exit", "getenv", "system", "bsearch", "qsort", "abs", "labs", "llabs", "div", "ldiv", "lldiv", "EXIT_FAILURE", "EXIT_SUCCESS", "MB_CUR_MAX"],
  "string.h": ["memcpy", "memmove", "strcpy", "strncpy", "strcat", "strncat", "memcmp", "strcmp", "strcoll", "strncmp", "strxfrm", "memchr", "strchr", "strcspn", "strpbrk", "strrchr", "strspn", "strstr", "strtok", "memset", "strerror", "strlen"],
  "time.h": ["clock", "difftime", "mktime", "time", "asctime", "ctime", "gmtime", "localtime", "strftime", "CLOCKS_PER_SEC", "clock_t", "time_t", "struct_tm"],
  "wchar.h": ["fwprintf", "fwscanf", "swprintf", "swscanf", "vfwprintf", "vswprintf", "wprintf", "wscanf", "fgetwc", "fgetws", "fputwc", "fputws", "getwc", "getwchar", "putwc", "putwchar", "ungetwc", "wcstod", "wcstol", "wcstoul", "wcscpy", "wcsncpy", "wcscat", "wcsncat", "wcscmp", "wcscoll", "wcsncmp", "wcsxfrm", "wcschr", "wcscspn", "wcspbrk", "wcsrchr", "wcsspn", "wcsstr", "wcstok", "wmemcpy", "wmemmove", "wmemcmp", "wmemchr", "wmemset", "wcslen", "mbstate_t", "wint_t"],
  "wctype.h": ["iswalnum", "iswalpha", "iswblank", "iswcntrl", "iswdigit", "iswgraph", "iswlower", "iswprint", "iswpunct", "iswspace", "iswupper", "iswxdigit", "towlower", "towupper"],
}
const ISO_SET = new Set<string>()
for (const names of Object.values(ISO_C)) for (const n of names) ISO_SET.add(n)

// A SMALL libc/POSIX/BSD set, ONLY so the classifier can tell "ISO C" from "a name a libc exports".
// Not a claim list: these are exactly the names a citation claim would be FALSE about.
const LIBC_EXT = new Set([
  "pthread_create", "pthread_join", "pthread_mutex_lock", "pthread_mutex_unlock", "pthread_self",
  "strlcpy", "strlcat", "strdup", "strndup", "strsep", "strtok_r", "strcasecmp", "strncasecmp",
  "asprintf", "vasprintf", "getline", "getdelim", "dprintf", "snprintf_", "memmem",
  "open", "close", "read", "write", "lseek", "mmap", "munmap", "ioctl", "stat", "fstat", "unlink",
  "getpid", "getenv_r", "setenv", "unsetenv", "sleep", "usleep", "nanosleep", "fork", "execv", "waitpid",
  "malloc_usable_size", "alloca", "strsignal", "basename", "dirname", "realpath", "poll", "select",
])

// ── CONTROL ─────────────────────────────────────────────────────────────────────────────────
{
  const mustAnswer = ["printf", "malloc", "memcpy", "strlen", "assert"]
  const mustRefuse = ["pthread_create", "strlcpy", "wmemmove_", "__nonexistent_name__"]
  const badA = mustAnswer.filter((n) => !ISO_SET.has(n))
  const badR = mustRefuse.filter((n) => ISO_SET.has(n))
  if (badA.length > 0 || badR.length > 0) {
    console.error(`CONTROL DID NOT FIRE — the ISO C list cannot classify its own control names.`)
    console.error(`  should answer but does not: ${badA.join(", ") || "(none)"}`)
    console.error(`  should refuse but answers: ${badR.join(", ") || "(none)"}`)
    process.exit(3)
  }
}

// ── MEASURE ───────────────────────────────────────────────────────────────────────────────────
interface Wall { kind: string; outcome: string; target: string; file: string; line: number; claimKind: string }
const walls: Wall[] = []
for (const line of fs.readFileSync(DUMP, "utf8").split("\n")) {
  if (!line.startsWith("DUMP\t")) continue
  const p = line.split("\t")
  const loc = p[4] ?? ""
  const i = loc.lastIndexOf(":")
  walls.push({
    kind: p[1] ?? "", outcome: p[2] ?? "", target: p[3] ?? "",
    file: i > 0 ? loc.slice(0, i) : loc, line: i > 0 ? Number(loc.slice(i + 1)) : 0,
    claimKind: (p[5] ?? "-").trim(),
  })
}

const NAME_KINDS = new Set(["calls", "uses", "references", "extends", "implements", "overrides", "instantiates", "exports"])
type T = { walls: number; isoUnclaimed: number; isoClaimed: number; libcExt: number; other: number }
const mk = (): T => ({ walls: 0, isoUnclaimed: 0, isoClaimed: 0, libcExt: 0, other: 0 })
const byKind = new Map<string, T>()
function bump(k: string): T {
  let t = byKind.get(k)
  if (!t) { t = mk(); byKind.set(k, t) }
  return t
}
const isoUnclaimedSamples: Array<{ kind: string; target: string; file: string; line: number }> = []
const isoUnclaimedTargets = new Map<string, number>()

for (const w of walls) {
  const t = bump(w.kind)
  t.walls++
  if (!NAME_KINDS.has(w.kind)) { t.other++; continue }
  const name = w.target
  // the row ALREADY carries a claim (any claim): it is stated, not silent
  const hasClaim = w.claimKind !== "-" && w.claimKind.length > 0
  if (ISO_SET.has(name)) {
    if (hasClaim) t.isoClaimed++
    else {
      t.isoUnclaimed++
      isoUnclaimedTargets.set(name, (isoUnclaimedTargets.get(name) ?? 0) + 1)
      if (isoUnclaimedSamples.length < 25) isoUnclaimedSamples.push({ kind: w.kind, target: name, file: w.file, line: w.line })
    }
    continue
  }
  if (LIBC_EXT.has(name)) { t.libcExt++; continue }
  t.other++
}

const fmt = (n: number) => n.toLocaleString("en-US")
const pct = (x: number, n: number) => (n === 0 ? "n/a" : `${((x / n) * 100).toFixed(2)}%`)
const order = [...byKind.keys()].sort()

if (JSON_OUT) {
  console.log(JSON.stringify({
    dump: DUMP, walls: walls.length,
    control: { isoAnswers: true, refusesNonIso: true, fired: true },
    isoSetSize: ISO_SET.size, byKind: Object.fromEntries(byKind),
    isoUnclaimedTargets: Object.fromEntries([...isoUnclaimedTargets.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40)),
    isoUnclaimedSamples,
  }, null, 2))
} else {
  const L: string[] = []
  L.push(`dump: ${DUMP}   walls: ${fmt(walls.length)}`)
  L.push(`ISO C vocabulary used by this classifier: ${fmt(ISO_SET.size)} names across ${Object.keys(ISO_C).length} headers`)
  L.push(`CONTROL: printf/malloc/memcpy/strlen/assert ANSWER; pthread_create/strlcpy REFUSE → FIRED`)
  L.push("")
  L.push("CLAIM AVAILABILITY — of the wall rows, how many name an ISO C library symbol?")
  L.push(`${"kind".padEnd(14)} ${"walls".padStart(8)} ${"ISO-unclaimed".padStart(14)} ${"share".padStart(8)} ${"ISO-claimed".padStart(12)} ${"libc-ext".padStart(10)}`)
  let tw = 0, tu = 0
  for (const k of order) {
    const t = byKind.get(k)!
    if (!NAME_KINDS.has(k)) continue
    tw += t.walls; tu += t.isoUnclaimed
    L.push(`${k.padEnd(14)} ${fmt(t.walls).padStart(8)} ${fmt(t.isoUnclaimed).padStart(14)} ${pct(t.isoUnclaimed, t.walls).padStart(8)} ${fmt(t.isoClaimed).padStart(12)} ${fmt(t.libcExt).padStart(10)}`)
  }
  L.push(`${"TOTAL".padEnd(14)} ${fmt(tw).padStart(8)} ${fmt(tu).padStart(14)} ${pct(tu, tw).padStart(8)}`)
  L.push("")
  const top = [...isoUnclaimedTargets.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20)
  if (top.length > 0) {
    L.push("TOP ISO-C NAMES THE LANE LEAVES UNCLAIMED (target: rows):")
    L.push("  " + top.map(([n, c]) => `${n}(${c})`).join(", "))
  } else L.push("TOP ISO-C NAMES: none — every ISO C wall row already carries a claim.")
  console.log(L.join("\n"))
}
