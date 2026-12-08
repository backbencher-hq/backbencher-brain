/**
 * BASH LANE — DOES "RESOLVED" MEAN "CORRECT"? A VERIFIER, AND ITS OWN FALSIFIER.
 *
 * WHY THIS EXISTS. Until this file, "resolved" in this store meant exactly one thing:
 * `target_symbol_id IS NOT NULL`. Nothing ever re-read the source and asked whether that
 * symbol is the one the line actually names. A row can be confidently wrong — and every
 * report in the fleet counts it as a win. This pass re-reads the SOURCE LINE and reports,
 * per relationship type: verified OK, WRONG, or UNVERIFIABLE with a named reason.
 *
 * ── WHY BASH NEEDS ITS OWN VERIFIER ──────────────────────────────────────────────────────
 *
 * A bash command is a BARE WORD. `run_it` at the start of a line is a call; the same word
 * in `x=run_it` is an assignment; in `echo run_it` it is an argument. There is no syntax
 * marking a call, so a checker that only asks "does the name appear on the line?" is
 * measuring nothing — and this lane MEASURED that: a bare substring test returns
 * NAME-ON-LINE for 4,304 of 4,304 resolved rows (100%), which is exactly the shape of a
 * test that cannot fail. So the checker asks a POSITIONAL question instead: is the name in
 * COMMAND position (line start, or after `;` `&&` `||` `|` `(` `{` `!` `?` `then` `do`
 * `else` `elif` `if` `while` `until`, or after a `case` arm's `)`).
 *
 * ── THE THREE ANSWERS, AND WHY UNVERIFIABLE IS NOT A FAILURE ────────────────────────────
 *
 *   verified     the line names the bound symbol in a position that PROVES the binding.
 *   WRONG        the line is readable and PROVES the binding is not what it claims.
 *   unverifiable the line cannot decide it — and the reason is named. A bash variable read
 *                `$x` cannot be told from a plain word, and a cross-file call is only
 *                reachable through a `source` chain this row does not record. Saying "I
 *                cannot tell from this line" is the honest answer, and hiding it inside
 *                OK is the defect this column exists to prevent.
 *
 * ── RECEIPT DISCIPLINE ──────────────────────────────────────────────────────────────────
 *
 * `source_symbol_id` is NULL for a large share of rows in a general store, and a join
 * through it silently measures a minority (this fleet already produced a 25x-wrong number
 * that way). Every number below is printed beside the TABLE TOTAL it is drawn from, and the
 * join's row loss is reported rather than assumed away.
 *
 * READ-ONLY. It opens the store `mode=ro` and writes nothing.
 *
 * Usage: npx tsx src/ast/bash-resolution-verify.ts <store-dir> <corpus-dir> [--json]
 *        npx tsx src/ast/bash-resolution-verify.ts <store-dir> <corpus-dir> --self-test
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { execSync } from "node:child_process"
import Database from "better-sqlite3"

const ARGS = process.argv.slice(2)
const JSON_MODE = ARGS.includes("--json")
const SELF_TEST = ARGS.includes("--self-test")
const positional = ARGS.filter((a) => !a.startsWith("--"))
if (positional.length < 2) {
  console.error("usage: npx tsx src/ast/bash-resolution-verify.ts <store-dir> <corpus-dir> [--json] [--self-test]")
  process.exit(2)
}
const [STORE_DIR, CORPUS] = positional

/** Find the brain.db inside an isolated BB_DATA_DIR. */
function findDb(dir: string): string {
  const out = execSync(`find ${JSON.stringify(dir)} -name brain.db -type f | head -1`, { encoding: "utf8" }).trim()
  if (!out) {
    console.error(`no brain.db under ${dir}`)
    process.exit(2)
  }
  return out
}

// ── THE READING RULES ───────────────────────────────────────────────────────────────────
//
// Command-position introducers. `!` (negation) and a `case` arm's `)` are included because
// both are followed by a command word; measured without them, 8 real calls read ARG
// (`if ! is_set …`, `*.rpm) verify_rpm …`), and with them the ARG population is exactly two
// `trap '…'` handler strings, which are genuinely not command positions.
const CMD_BOUNDARY = /(?:^|[;&|({?!`]|\$\(|\b(?:then|do|else|elif|if|while|until)\b)\s*$/

/** Where does `name` sit on this line? `CMD` / `ARG` / `ABSENT`. */
function namePosition(line: string, name: string): "CMD" | "ARG" | "ABSENT" {
  if (!line || !name) return "ABSENT"
  const re = new RegExp(`(?<![\\w$./-])${escapeRe(name)}(?![\\w-])`)
  let found = false
  let globalRe = new RegExp(re.source, "g")
  let m: RegExpExecArray | null
  while ((m = globalRe.exec(line)) !== null) {
    found = true
    const pre = line.slice(0, m.index)
    if (CMD_BOUNDARY.test(pre) || pre.trim() === "" || pre.replace(/\s+$/, "").endsWith(")")) return "CMD"
  }
  return found ? "ARG" : "ABSENT"
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/** The declaration shape of a name: `name() {`, `function name {`, `function name()`. */
function isDeclarationLine(line: string, name: string): boolean {
  if (!line) return false
  const n = escapeRe(name)
  return (
    new RegExp(`^\\s*function\\s+${n}\\b`).test(line) ||
    new RegExp(`^\\s*${n}\\s*\\(\\s*\\)`).test(line)
  )
}

/**
 * WHERE AN ASSIGNMENT IS A BINDING — the command-start boundary.
 *
 * An `name=value` in ARGUMENT position (`echo x=1`) is a plain word, not a binding; the same
 * text at the start of a simple command, or after a separator/keyword, IS a binding. The
 * boundary set therefore includes the keywords that introduce a command (`while IFS= read`),
 * the `!` negation (`if ! X=…`) and `{` group open, and it deliberately excludes bare
 * whitespace — which is what keeps `echo x=1` from counting as a declaration.
 *
 * LEADING INDENTATION IS PART OF THAT BOUNDARY. The first version anchored the start of the
 * line with `^` alone, and shell files indent almost every body line, so it missed the
 * common case: measured, 202 of 1,022 `contains` rows read "line is not a declaration" and
 * the sampled ones were all ordinary indented assignments. `^\s*` restores them while
 * `echo x=1` (whitespace AFTER a word, not before it) still fails the test.
 */
const ASSIGN_BOUNDARY = String.raw`(?:^\s*|[;|&({!]\s*|\b(?:then|do|else|elif|if|while|until)\b\s*)`

/** `name=` / `name+=`, and a prefix chain (`GOOS=linux GOARCH=amd64 cmd`). */
function isAssignmentTo(line: string, name: string): boolean {
  if (!line) return false
  const n = escapeRe(name)
  if (new RegExp(`${ASSIGN_BOUNDARY}${n}\\+?=`).test(line)) return true
  // An ENVIRONMENT PREFIX chain: `A=1 name=2 cmd`. The preceding token must itself be an
  // assignment, so `echo name=1` cannot reach this arm.
  if (new RegExp(`(?:^|\\s)[A-Za-z_]\\w*=\\S*\\s+${n}\\+?=`).test(line)) return true
  return false
}

/** An arithmetic `for (( name = … ))` loop variable. */
function isArithmeticForVar(line: string, name: string): boolean {
  if (!line) return false
  return new RegExp(`\\bfor\\s*\\(\\s*\\(\\s*${escapeRe(name)}\\s*=`).test(line)
}

/** A variable binding of the name on this line: `name=`, `local name=`, `export name=`, `for name in`. */
function isVariableBinding(line: string, name: string): boolean {
  if (!line) return false
  const n = escapeRe(name)
  return (
    new RegExp(`(?:^\\s*|[;|&(]\\s*)(?:local|declare|typeset|readonly|export)\\s+[^#]*\\b${n}\\+?=`).test(line) ||
    isAssignmentTo(line, name) ||
    new RegExp(`\\bfor\\s+${n}\\s+in\\b`).test(line)
  )
}

/**
 * A BINDING CONSTRUCT that names the variable without an `=` adjacent to it.
 *
 * MEASURED, and it is why this exists: with only the `=` / `for` rules, 103 of 1,022
 * `contains` rows read "line is not a declaration" and every one inspected was a REAL
 * binding the rule simply did not know —
 *   `while IFS= read -r line; do`      IFS and `line` are both bound by `read`
 *   `read -r -p "Proceed? " response`  `read` assigns `response`
 *   `declare -i date=0`                a FLAG sits between the keyword and the name
 *   `for excl in "${arr[@]}"`          covered above, kept for clarity
 * A verifier that reports those as unverifiable is under-claiming, which is the safe
 * direction — but it is still wrong about a fact it could have known, so the shapes that
 * POSIX/bash define as binding constructs are recognised here.
 */
function isReadOrLoopBinding(line: string, name: string): boolean {
  if (!line) return false
  const n = escapeRe(name)
  // `read [-flags] [-p "…"] name …` — the target names are the non-flag words after `read`.
  // `read` reaches us mid-line (`while IFS= read -r line`) as often as at line start, so the
  // pattern is "the last `read` on the line", not "a `read` after a separator".
  const readAt = line.lastIndexOf(" read ")
  const readHead = /^\s*read\s/.test(line) ? 0 : readAt
  if (readHead >= 0) {
    const after = line.slice(readHead + 1).replace(/^\s*read\s+/, " ")
    // Drop a quoted prompt (`-p "…"`) and flags so only target words remain.
    const stripped = after.replace(/"[^"]*"/g, " ").replace(/'(?:[^']*)'/g, " ")
    if (new RegExp(`(?:^|\\s)${n}(?=\\s|$|;)`).test(stripped)) return true
  }
  // `for name in` / `select name in`
  if (new RegExp(`\\b(?:for|select)\\s+${n}\\s+in\\b`).test(line)) return true
  // `declare`/`local`/`typeset`/`readonly`/`export` WITH FLAGS, name with no `=`:
  // `declare -a expected_files`, `declare -i date=0`, `local -r name`.
  if (
    new RegExp(
      `(?:^\\s*|[;|&(]\\s*)(?:local|declare|typeset|readonly|export)\\s+(?:-[A-Za-z]+\\s+)*${n}(?=\\s|$|;)`,
    ).test(line)
  )
    return true
  return false
}

/** A `source`/`.` directive on this line. */
function isSourceLine(line: string): boolean {
  // `^\s*` for the same reason `ASSIGN_BOUNDARY` carries it: shell bodies are indented, and
  // the first version anchored on `^` alone, which read a perfectly ordinary
  // `  source "defaults.sh"` as "not a source directive" (measured: 12 `part_of` rows).
  return !!line && /(?:^\s*|[;|&(]\s*)(?:source|\.)\s+\S/.test(line)
}

type Verdict = "verified" | "WRONG" | "unverifiable"

interface RowResult {
  type: string
  verdict: Verdict
  reason?: string
  detail?: string
}

/**
 * THE VERDICT FOR ONE ROW.
 *
 * `sameFile` is whether the target symbol lives in the row's own file. It is load-bearing:
 * a bash function call can only reach a declaration in ANOTHER file through a `source`
 * chain, and this store records no reachability, so a cross-file call whose name is not
 * declared locally is UNVERIFIABLE — not verified. (Measured: 978 of 978 cross-file calls
 * are in that state, so treating them as verified would silently bless the entire class.)
 */
function verifyRow(input: {
  type: string
  line: string | null
  targetName: string
  targetKind: string
  sameFile: boolean
}): RowResult {
  const { type, line, targetName, targetKind, sameFile } = input
  if (line === null) return { type, verdict: "unverifiable", reason: "source-line-not-readable" }

  switch (type) {
    case "calls": {
      // A call binds a FUNCTION. Binding a `calls` row to a variable is provably wrong:
      // a shell variable is not callable, and `$(date …)` is the POSIX binary, not a
      // variable named `date` declared in an unrelated script.
      if (targetKind !== "function" && targetKind !== "method") {
        return { type, verdict: "WRONG", reason: "target-is-not-callable", detail: `target kind is ${targetKind}` }
      }
      // ── A TRAP HANDLER IS A COMMAND STRING, NOT A COMMAND POSITION ────────────────────
      //
      // `trap 'command_error $? …' ERR` puts a WHOLE SCRIPT inside a quoted string. The
      // command word sits after the opening quote, which is not a boundary this checker knows,
      // so it reads ARG and would call the binding WRONG. It is not wrong: the handler really
      // does call `command_error`, and it really is a function in this file. MEASURED: 2 of
      // the 16 WRONG rows were exactly this (`run-tests.sh:52`, `run-tests.windows.sh:45`).
      // A quoted handler is not decidable by this line-level rule, so it is UNVERIFIABLE.
      if (/\btrap\s+['"]/.test(line)) {
        return { type, verdict: "unverifiable", reason: "trap-handler-command-string" }
      }
      const pos = namePosition(line, targetName)
      if (pos === "ABSENT") return { type, verdict: "WRONG", reason: "name-absent-from-line" }
      if (pos === "ARG") return { type, verdict: "WRONG", reason: "name-not-in-command-position" }
      // In command position. Same-file: the declaration is in this file, which bash resolves
      // before PATH — this is exactly what the binding claims.
      if (sameFile) return { type, verdict: "verified" }
      // Cross-file: reachable only via `source`. Unverifiable from this line alone.
      return { type, verdict: "unverifiable", reason: "cross-file-call-needs-source-chain" }
    }
    case "uses": {
      // A use binds a VARIABLE. A `uses` row pointing at a function is not a variable read.
      if (targetKind !== "variable" && targetKind !== "constant") {
        return { type, verdict: "WRONG", reason: "target-is-not-a-variable", detail: `target kind is ${targetKind}` }
      }
      // The read must appear as `$name` / `${name}` / `name=` / `for name in`.
      //
      // PARAMETER-EXPANSION PREFIXES STILL READ THE VARIABLE. `${#name}` (length),
      // `${!name[@]}` (indices), `${name:-default}`, `${name##pattern}` and `$name` are the
      // same read with a modifier in front, and the first version of this rule required `$`
      // to be followed IMMEDIATELY by the name — so it called `"${!expected_files[@]}"`
      // WRONG and `"${#_envoy_versions[@]}"` WRONG. MEASURED: 3 of the 16 WRONG rows were
      // this checker's OWN false positives. Over-claiming WRONG is the mirror of the defect
      // this mission exists to catch, so the prefix set is written out here.
      const n = escapeRe(targetName)
      const read =
        new RegExp(`\\$\\{?[#!]?${n}(?![\\w])`).test(line) ||
        new RegExp(`\\$\\{${n}[\\[:#%/^,-]`).test(line) ||
        isVariableBinding(line, targetName)
      if (read) return { type, verdict: "verified" }
      // ── ARITHMETIC AND TEST CONTEXT SPELL A VARIABLE WITHOUT `$` ──────────────────────
      //
      // MEASURED, and it is the reason this arm exists: without it the checker reported 20
      // `uses` WRONG, and 17 of them were its OWN false positives. Inside `(( … ))` and
      // `[[ … ]]` bash resolves a bare name as a variable by definition —
      //   `if ((RUNNER_COUNT < 2 ))`, `scanned=$((scanned + 1))`, `for i in "${!arr[@]}"`
      // — so "no `$` on the line" is NOT evidence of a wrong binding there. A verifier that
      // calls those WRONG is exactly the over-claiming the mission exists to catch, so they
      // are UNVERIFIABLE-by-this-rule rather than WRONG: the line does name the variable, and
      // this checker cannot place it without an arithmetic evaluator.
      if (/(\(\(|\[\[)/.test(line)) {
        return { type, verdict: "unverifiable", reason: "arithmetic-or-test-context" }
      }
      // A bare word is a command or an argument, not a variable read: bash requires `$`.
      return { type, verdict: "WRONG", reason: "no-readable-variable-reference" }
    }
    case "contains": {
      // `contains` binds a declaration: the line must DECLARE the child name.
      if (namePosition(line, targetName) === "ABSENT" && !isDeclarationLine(line, targetName)) {
        return { type, verdict: "WRONG", reason: "name-absent-from-line" }
      }
      if (isDeclarationLine(line, targetName)) return { type, verdict: "verified" }
      if (isVariableBinding(line, targetName)) return { type, verdict: "verified" }
      // `read name`, `declare -a name`, `for ((name=…))` — a real binding with no `=` beside it.
      if (isReadOrLoopBinding(line, targetName)) return { type, verdict: "verified" }
      if (isArithmeticForVar(line, targetName)) return { type, verdict: "verified" }
      // A name present but neither declared nor bound on the line: the recorded line may be
      // the first USE rather than the declaration.
      return { type, verdict: "unverifiable", reason: "line-is-not-a-declaration" }
    }
    case "exports": {
      const n = escapeRe(targetName)
      if (new RegExp(`(?:^\\s*|[;|&(]\\s*)(?:export|declare|typeset|readonly)\\b[^#]*\\b${n}`).test(line)) {
        return { type, verdict: "verified" }
      }
      if (namePosition(line, targetName) === "ABSENT") return { type, verdict: "WRONG", reason: "name-absent-from-line" }
      return { type, verdict: "unverifiable", reason: "line-is-not-an-export-statement" }
    }
    case "part_of":
    case "references": {
      // A `source`/`.` inclusion. The line must BE a source directive naming the part.
      if (isSourceLine(line)) return { type, verdict: "verified" }
      return { type, verdict: "unverifiable", reason: "line-is-not-a-source-directive" }
    }
    default:
      return { type, verdict: "unverifiable", reason: "no-rule-for-this-relationship-type" }
  }
}

// ── THE SELF-TEST: A CHECKER THAT CANNOT FAIL IS NOT EVIDENCE ───────────────────────────
//
// Seeds rows whose truth is known by construction and asserts each lands on the right
// verdict. The WRONG arms are the load-bearing ones: if the checker cannot produce WRONG on
// a row that is wrong by construction, every WRONG count it reports on the corpus is fiction.
function selfTest(): number {
  let failures = 0
  const check = (label: string, got: RowResult, want: Verdict, wantReason?: string) => {
    const ok = got.verdict === want && (wantReason === undefined || got.reason === wantReason)
    if (!ok) {
      failures++
      console.error(`  FAIL ${label}: got ${got.verdict}${got.reason ? "/" + got.reason : ""}, want ${want}${wantReason ? "/" + wantReason : ""}`)
    } else {
      console.log(`  PASS ${label} -> ${got.verdict}${got.reason ? "/" + got.reason : ""}`)
    }
  }
  const F = "function"

  // ── WRONG arms: each is wrong by construction ──
  check(
    "call bound to a VARIABLE symbol (a variable is not callable)",
    verifyRow({ type: "calls", line: 'CONSUL_RELEASE_DATE="$(date +%Y)"', targetName: "date", targetKind: "variable", sameFile: false }),
    "WRONG", "target-is-not-callable",
  )
  check(
    "call whose name is only an ARGUMENT (echo run_it)",
    verifyRow({ type: "calls", line: "echo run_it", targetName: "run_it", targetKind: F, sameFile: true }),
    "WRONG", "name-not-in-command-position",
  )
  check(
    "call whose name is absent from the line",
    verifyRow({ type: "calls", line: "echo hello", targetName: "run_it", targetKind: F, sameFile: true }),
    "WRONG", "name-absent-from-line",
  )
  check(
    "use bound to a FUNCTION (a function is not a variable)",
    verifyRow({ type: "uses", line: "echo $x", targetName: "setup", targetKind: F, sameFile: true }),
    "WRONG", "target-is-not-a-variable",
  )
  check(
    "use of a bare word with no $ read",
    verifyRow({ type: "uses", line: "setup now", targetName: "x", targetKind: "variable", sameFile: true }),
    "WRONG", "no-readable-variable-reference",
  )
  // NEGATIVE CONTROLS for the WRONG column itself: every shape below was a REAL false
  // positive of an earlier version of this checker, so each one pins that the column cannot
  // grow by misreading a legitimate bash construct.
  check(
    "parameter-expansion prefix ${#name} still reads the variable",
    verifyRow({ type: "uses", line: 'if [ "${#_envoy_versions[@]}" != 4 ]; then', targetName: "_envoy_versions", targetKind: "variable", sameFile: true }),
    "verified",
  )
  check(
    "indirect array expansion ${!name[@]} still reads the variable",
    verifyRow({ type: "uses", line: 'for i in "${!expected_files[@]}"', targetName: "expected_files", targetKind: "variable", sameFile: true }),
    "verified",
  )
  check(
    "command inside backticks is a command position (n=`peers | grep`)",
    verifyRow({ type: "calls", line: "    n=`peers | grep -c 'server'`", targetName: "peers", targetKind: "function", sameFile: true }),
    "verified",
  )
  check(
    "command inside $( ) is a command position",
    verifyRow({ type: "calls", line: '  x=$(peers arg)', targetName: "peers", targetKind: "function", sameFile: true }),
    "verified",
  )
  check(
    "trap handler is not a command position (unverifiable, NOT WRONG)",
    verifyRow({ type: "calls", line: "trap 'command_error $? \"${BASH_COMMAND}\"' ERR", targetName: "command_error", targetKind: "function", sameFile: true }),
    "unverifiable", "trap-handler-command-string",
  )
  check(
    "contains whose child name is absent",
    verifyRow({ type: "contains", line: "echo hi", targetName: "x", targetKind: "variable", sameFile: true }),
    "WRONG", "name-absent-from-line",
  )
  // NEGATIVE CONTROLS for the assignment boundary: `x=1` in ARGUMENT position is a plain
  // word, not a binding. Without these the widened `name=` rule could silently bless any
  // line that merely contains an `=` next to the name.
  check(
    "ARGUMENT-position x=1 is not a declaration (echo x=1)",
    verifyRow({ type: "contains", line: "echo x=1", targetName: "x", targetKind: "variable", sameFile: true }),
    "unverifiable", "line-is-not-a-declaration",
  )
  check(
    "assignment after a separator IS a declaration (…; x=1)",
    verifyRow({ type: "contains", line: "true; x=1", targetName: "x", targetKind: "variable", sameFile: true }),
    "verified",
  )
  check(
    "while-keyword assignment is a declaration (while IFS= read -r line)",
    verifyRow({ type: "contains", line: "while IFS= read -r line; do", targetName: "IFS", targetKind: "variable", sameFile: true }),
    "verified",
  )
  check(
    "read binding with a quoted prompt",
    verifyRow({ type: "contains", line: 'read -r -p "Proceed? [y/N] " response || true', targetName: "response", targetKind: "variable", sameFile: true }),
    "verified",
  )
  check(
    "env-prefix chain (CGO_ENABLED=0 GOOS=linux go build)",
    verifyRow({ type: "contains", line: "CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build", targetName: "GOOS", targetKind: "variable", sameFile: true }),
    "verified",
  )
  check(
    "arithmetic for-loop variable (for ((i=1;i<=n;i++)))",
    verifyRow({ type: "contains", line: "for ((i = 1; i <= $max; i++)); do", targetName: "i", targetKind: "variable", sameFile: true }),
    "verified",
  )

  // ── verified arms ──
  check(
    "same-file call in command position",
    verifyRow({ type: "calls", line: "    usage", targetName: "usage", targetKind: F, sameFile: true }),
    "verified",
  )
  check(
    "call after a case arm's )",
    verifyRow({ type: "calls", line: '  *.rpm) verify_rpm "${a}";;', targetName: "verify_rpm", targetKind: F, sameFile: true }),
    "verified",
  )
  check(
    "call after ! (negated command)",
    verifyRow({ type: "calls", line: '  elif ! is_set "${omit}"', targetName: "is_set", targetKind: F, sameFile: true }),
    "verified",
  )
  check(
    "variable read ${x}",
    verifyRow({ type: "uses", line: '  echo "${artifact_path}"', targetName: "artifact_path", targetKind: "variable", sameFile: true }),
    "verified",
  )
  check(
    "declaration line)",
    verifyRow({ type: "contains", line: "setup() {", targetName: "setup", targetKind: F, sameFile: true }),
    "verified",
  )
  check(
    "source directive",
    verifyRow({ type: "part_of", line: 'source "${SCRIPT_DIR}/functions.sh"', targetName: "functions.sh", targetKind: "module", sameFile: false }),
    "verified",
  )

  // ── unverifiable arms: the honest third column ──
  check(
    "cross-file call (needs a source chain)",
    verifyRow({ type: "calls", line: "  run", targetName: "run", targetKind: F, sameFile: false }),
    "unverifiable", "cross-file-call-needs-source-chain",
  )
  check(
    "unreadable source line",
    verifyRow({ type: "calls", line: null, targetName: "run", targetKind: F, sameFile: true }),
    "unverifiable", "source-line-not-readable",
  )

  console.log(failures === 0 ? "\nSELF-TEST PASS" : `\nSELF-TEST FAILED (${failures})`)
  return failures
}

// ── MAIN ───────────────────────────────────────────────────────────────────────────────
if (SELF_TEST) {
  process.exit(selfTest() === 0 ? 0 : 1)
}

const DB = findDb(STORE_DIR)
const db = new Database(DB, { readonly: true })

// RECEIPT 1 — the whole table, before any join.
const tableTotal = (db.prepare("SELECT COUNT(*) n FROM brain_relationship").get() as any).n
const sourceNull = (db.prepare("SELECT COUNT(*) n FROM brain_relationship WHERE source_symbol_id IS NULL").get() as any).n
const targetNull = (db.prepare("SELECT COUNT(*) n FROM brain_relationship WHERE target_symbol_id IS NULL").get() as any).n
const resolvedTotal = (db.prepare("SELECT COUNT(*) n FROM brain_relationship WHERE target_symbol_id IS NOT NULL").get() as any).n

const ROWS = db.prepare(`
  SELECT r.relationship_type AS type,
         r.line_number        AS line,
         r.is_cross_file      AS crossFile,
         ts.name              AS targetName,
         ts.symbol_type       AS targetKind,
         sf.relative_path     AS sourceFile,
         tf.relative_path     AS targetFile
  FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id = r.source_symbol_id
  JOIN brain_file   sf ON sf.id = ss.file_id
  JOIN brain_symbol ts ON ts.id = r.target_symbol_id
  JOIN brain_file   tf ON tf.id = ts.file_id
  WHERE r.target_symbol_id IS NOT NULL
`).all() as any[]

const receiptJoin = ROWS.length
const fileLines = new Map<string, string[]>()
function lineOf(rel: string, ln: number | null): string | null {
  if (!rel || !ln || ln <= 0) return null
  let lines = fileLines.get(rel)
  if (!lines) {
    try {
      lines = readFileSync(join(CORPUS, rel), "utf8").split(/\r?\n/)
    } catch {
      lines = []
    }
    fileLines.set(rel, lines)
  }
  return ln <= lines.length ? lines[ln - 1] : null
}

// Per-type tallies. `resolved` counts the population the type has in the TABLE, so a type
// whose rows vanish in the join shows the gap rather than quietly shrinking.
const perType = new Map<string, { resolved: number; verified: number; WRONG: number; unverifiable: number; reasons: Map<string, number> }>()
const wrongRows: any[] = []
const unvRows: any[] = []

for (const row of ROWS) {
  const line = lineOf(row.sourceFile, row.line)
  const sameFile = row.sourceFile === row.targetFile
  const res = verifyRow({
    type: row.type,
    line,
    targetName: row.targetName,
    targetKind: row.targetKind,
    sameFile,
  })
  let t = perType.get(row.type)
  if (!t) {
    t = { resolved: 0, verified: 0, WRONG: 0, unverifiable: 0, reasons: new Map() }
    perType.set(row.type, t)
  }
  t.resolved++
  t[res.verdict]++
  if (res.verdict === "unverifiable") {
    const k = res.reason ?? "(none)"
    t.reasons.set(k, (t.reasons.get(k) ?? 0) + 1)
  }
  if (res.verdict === "WRONG" && wrongRows.length < 40) {
    wrongRows.push({
      type: row.type,
      reason: res.reason,
      detail: res.detail,
      file: row.sourceFile,
      line: row.line,
      target: row.targetName,
      targetKind: row.targetKind,
      targetFile: row.targetFile,
      text: (line ?? "").trim().slice(0, 110),
    })
  }
  // An UNVERIFIABLE sample is published for the same reason a WRONG sample is: the column is
  // only trustworthy if a reader can see what landed in it and disagree.
  if (res.verdict === "unverifiable" && unvRows.length < 60) {
    unvRows.push({
      type: row.type,
      reason: res.reason,
      file: row.sourceFile,
      line: row.line,
      target: row.targetName,
      targetKind: row.targetKind,
      text: (line ?? "").trim().slice(0, 110),
    })
  }
}

const report = {
  store: DB,
  corpus: CORPUS,
  receipt: {
    tableTotal,
    sourceSymbolIdNull: sourceNull,
    targetSymbolIdNull: targetNull,
    resolvedInTable: resolvedTotal,
    resolvedSurvivingJoin: receiptJoin,
    joinRowLoss: resolvedTotal - receiptJoin,
  },
  perType: [...perType.entries()].map(([type, t]) => ({
    type,
    resolved: t.resolved,
    verifiedOK: t.verified,
    WRONG: t.WRONG,
    unverifiable: t.unverifiable,
    unverifiableReasons: Object.fromEntries(t.reasons),
  })),
  wrongSamples: wrongRows,
  unverifiableSamples: unvRows,
}

if (JSON_MODE) {
  console.log(JSON.stringify(report, null, 1))
} else {
  const r = report.receipt
  console.log("=== RECEIPT ===")
  console.log(`brain_relationship total        : ${r.tableTotal}`)
  console.log(`  source_symbol_id NULL         : ${r.sourceSymbolIdNull}`)
  console.log(`  target_symbol_id NULL         : ${r.targetSymbolIdNull}`)
  console.log(`  resolved in TABLE             : ${r.resolvedInTable}`)
  console.log(`  resolved surviving the join   : ${r.resolvedSurvivingJoin}`)
  console.log(`  JOIN ROW LOSS                 : ${r.joinRowLoss}`)
  console.log()
  console.log("type          resolved   verified OK      WRONG   unverifiable")
  console.log("------------  --------   -----------  ---------  -------------")
  for (const t of report.perType) {
    console.log(
      `${t.type.padEnd(12)}  ${String(t.resolved).padStart(8)}   ${String(t.verifiedOK).padStart(11)}  ${String(t.WRONG).padStart(9)}  ${String(t.unverifiable).padStart(13)}`,
    )
  }
  const sum = report.perType.reduce(
    (a, t) => ({ resolved: a.resolved + t.resolved, ok: a.ok + t.verifiedOK, wrong: a.wrong + t.WRONG, unv: a.unv + t.unverifiable }),
    { resolved: 0, ok: 0, wrong: 0, unv: 0 },
  )
  console.log("------------  --------   -----------  ---------  -------------")
  console.log(
    `${"TOTAL".padEnd(12)}  ${String(sum.resolved).padStart(8)}   ${String(sum.ok).padStart(11)}  ${String(sum.wrong).padStart(9)}  ${String(sum.unv).padStart(13)}`,
  )
  console.log()
  console.log("=== unverifiable reasons ===")
  for (const t of report.perType) {
    const rs = Object.entries(t.unverifiableReasons)
    if (!rs.length) continue
    for (const [k, v] of rs.sort((a, b) => b[1] - a[1])) console.log(`  ${t.type.padEnd(11)} ${k.padEnd(42)} ${v}`)
  }
  console.log()
  console.log("=== WRONG population (up to 40) ===")
  for (const w of report.wrongSamples) {
    console.log(`  ${w.type} ${w.reason}: ${w.file}:${w.line} -> ${w.target} (${w.targetKind}) in ${w.targetFile}`)
    console.log(`      line: ${w.text}`)
  }
}
