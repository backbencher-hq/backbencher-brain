/**
 * PHP — WRITE THE DECLARATION'S RULINGS, AS ONE KEY SPACE THAT ANSWERS BOTH CLAUSES.
 *
 * ## The defect this instrument exists to avoid
 *
 * Clause 3 sums EVERY ruling whose `population` equals this run's fingerprint. Clause 6 reads the
 * rulings whose key begins with a syntactic kind plus a separator (`_`, `\u00b7`, `:` — R107). A lane
 * that writes an 8-CAUSE map AND a separate 14-KIND map therefore gets its residual counted TWICE:
 * the php lane measured 163,226 "declared ruled" against an 81,613 residual — **2.00x — and clause 3's
 * `<` test PASSED it**. A guard whose numerator it never bounded fails OPEN.
 *
 * The fix is not a second map. Every non-resolved edge has a KIND and a CAUSE, so the key
 * `kind\u00b7cause` carries BOTH facts:
 *   · clause 3 sums the cells                -> exactly the residual, no double count;
 *   · clause 6 reads the `kind\u00b7` prefix -> exactly that kind's residual, no extra entry.
 *
 * ## What it refuses
 *
 * It will not write a declaration whose cells do not sum to TABLE 1's own residual, and it will not
 * write one for a kind that TABLE 1 says holds edges while the cross-tab found no cell for it. A
 * declaration that does not close is the thing this file exists to prevent.
 *
 * ## Usage
 *   bun run script/m14/php-write-declaration.ts --crosstab <crosstab.json> --declaration <incoming-declaration.json>
 *
 * EXIT: 0 written · 3 the partition does not close · 2 usage
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs"
import { resolve } from "node:path"

const ROOT = resolve(import.meta.dir, "../..")
const argv = process.argv.slice(2)
const argOf = (n: string): string => {
  const hit = argv.find((a) => a === `--${n}` || a.startsWith(`--${n}=`))
  if (!hit) return ""
  return hit.includes("=") ? hit.slice(hit.indexOf("=") + 1) : (argv[argv.indexOf(hit) + 1] ?? "")
}
const CT = argOf("crosstab")
const DECL = argOf("declaration")
if (!CT || !DECL) { console.error("usage: bun run script/m14/php-write-declaration.ts --crosstab <json> --declaration <json>"); process.exit(2) }
if (!existsSync(resolve(ROOT, CT))) { console.error(`no such crosstab: ${CT}`); process.exit(2) }
if (!existsSync(resolve(ROOT, DECL))) { console.error(`no such declaration: ${DECL}`); process.exit(2) }

const crosstab = JSON.parse(readFileSync(resolve(ROOT, CT), "utf8"))
const decl = JSON.parse(readFileSync(resolve(ROOT, DECL), "utf8"))

const residual: number = crosstab.residual
const cells: Record<string, number> = crosstab.cells
const byKind: Record<string, number> = crosstab.byKind ?? {}
const tableByKind: Record<string, { edges: number }> = decl.types ?? {}

/**
 * THE CAUSE STATEMENTS. Each is a claim about what the row's TARGET is and what the analyzer can
 * know, which is what makes it checkable by a second reader. The text is per CAUSE, the key is per
 * (kind, cause), so one cause's reasoning is not retyped fourteen times.
 */
const CAUSE: Record<string, { what: string; run: string; wouldFail: string }> = {
  ambiguous: {
    what:
      "THE TARGET IS DECLARED IN THE PROJECT MORE THAN ONCE, so no name-keyed rule can choose between the " +
      "declarations without picking by a rule nobody chose. This is TABLE 1's amb(decl) column: a statement " +
      "about the CORPUS's name collisions inside ONE project, not about the analyzer.",
    run: "bun run script/m14/php-kind-cause-crosstab.ts --from validation/m14/measurements/php-r3/run3.log --json validation/m14/measurements/php-r3/crosstab3.json",
    wouldFail:
      "ANY row in this cell whose target has EXACTLY ONE declaration in the reporting project. The gate " +
      "resolves a bare name whose count in the project is exactly 1, so such a row could not have read " +
      "ambiguous; one refutes the cell by lookup, not by judgement.",
  },
  ambiguousMember: {
    what:
      "A DOTTED MEMBER TARGET whose owner has MORE THAN ONE candidate declaration in the project, so the " +
      "member name names several different members. The dot only says the resolver saw a receiver; the " +
      "ambiguity is the same corpus collision a bare name has.",
    run: "bun run script/m14/php-kind-cause-crosstab.ts --from validation/m14/measurements/php-r3/run3.log --json validation/m14/measurements/php-r3/crosstab3.json",
    wouldFail:
      "A row in this cell whose owner resolves to ONE declaration in its own project (then the member is " +
      "unqualified for a different reason), or whose target is not dotted at all.",
  },
  bareNameMultiRepo: {
    what:
      "A BARE NAME unresolved from TWO OR MORE repositories that NEITHER declares — the fleet's " +
      "external-evidence shape. The per-file analyzer cannot know whether a name is a vendor API or a " +
      "declaration it failed to publish, but two independent projects each failing to declare it is the " +
      "strongest evidence the corpus can provide that it belongs to neither.",
    run: "bun run script/m14/php-kind-cause-crosstab.ts --from validation/m14/measurements/php-r3/run3.log --json validation/m14/measurements/php-r3/crosstab3.json",
    wouldFail:
      "ANY row in this cell whose target IS declared in one of the repositories that reports it unresolved — " +
      "the gate resolves per project and the dump carries EVERY non-resolved row of that project, so a " +
      "same-project declaration would have left no row here.",
  },
  bareNameSingleRepo: {
    what:
      "A BARE NAME unresolved from exactly ONE repository — the HONEST REMAINDER. With one project " +
      "reporting it the corpus cannot distinguish a vendor/library name from a publication miss, so it is " +
      "carried as a counted class rather than assumed external.",
    run: "bun run script/m14/php-kind-cause-crosstab.ts --from validation/m14/measurements/php-r3/run3.log --json validation/m14/measurements/php-r3/crosstab3.json",
    wouldFail:
      "A target in this cell that its reporting repo's OWN key space declares (a qualified name in an " +
      "admitted file, or a bare name with exactly one declaration) — the gate resolves both, so the row " +
      "would not be unresolved.",
  },
  qualifiedNameNowhere: {
    what:
      "A BACKSLASH-QUALIFIED NAME naming no declaration in the project — `use Some\\Vendor\\Type;`-shaped " +
      "vendor dependencies. The gate's FIRST resolution strategy is an exact qualified_name match in the " +
      "project, so a declared FQN resolves; this class is a statement about the PROJECT's declarations, " +
      "not about the spelling.",
    run: "bun run script/m14/php-kind-cause-crosstab.ts --from validation/m14/measurements/php-r3/run3.log --json validation/m14/measurements/php-r3/crosstab3.json",
    wouldFail:
      "A declaration whose `metadata.fqn` (the published qualified name) equals one of these targets, " +
      "published by an admitted file of the reporting project. Strategy 1 resolves exactly that, so one " +
      "such declaration refutes the row.",
  },
  memberReceiverUnknown: {
    what:
      "A DOTTED MEMBER TARGET whose receiver's TYPE one file cannot state: `$value->member` where the value " +
      "was assigned, returned or passed in. The per-file analyzer knows a receiver's class only for " +
      "`$this->`, `self::`, `static::`, `parent::` and a NAMED receiver; for everything else the name " +
      "cannot say which declaration is meant.",
    run: "bun run script/m14/php-kind-cause-crosstab.ts --from validation/m14/measurements/php-r3/run3.log --json validation/m14/measurements/php-r3/crosstab3.json ; npx tsx validation/m14/fixtures/php/owner-resolution-gate.mts",
    wouldFail:
      "A row in this cell whose OWN FILE publishes the receiver's CLASS (so the type IS stated in the file) " +
      "— then the owner channel could have qualified the target and the row would resolve. Any such row is " +
      "a MISS of the qualification rule, not a boundary.",
  },
  partOfPathUnclaimed: {
    what:
      "A `part_of` PATH TARGET THE FILE CLAIM CANNOT PLACE: the row carries NO " +
      "`metadata.importProjectFile` claim. The claim guard composes `__DIR__`/`__FILE__`/" +
      "`dirname(__FILE__)` project-relative, refuses a path outside the project boundary, requires an " +
      "admitted extension and `statSync`s — so these name something the PROJECT cannot confirm.",
    run: "npx tsx validation/m14/fixtures/php/tools/include-claim-crosstab.mts ; bun run script/m14/php-kind-cause-crosstab.ts --from validation/m14/measurements/php-r3/run3.log --json validation/m14/measurements/php-r3/crosstab3.json",
    wouldFail:
      "ANY of these rows acquiring a VERIFIED projectFile claim on a re-run (the cross-tab's verify count " +
      "moving by one refutes that row's placement here), or a REFUTE count above zero, which indicts the " +
      "claim rule itself.",
  },
}

const fp: string = crosstab.population
if (typeof fp !== "string" || !fp) { console.error("the crosstab carries no `population` string — it is required, clause 3 judges on it"); process.exit(3) }

// ── THE KIND·CAUSE CELLS ────────────────────────────────────────────────────
const rulings: Record<string, unknown> = {}
let sum = 0
for (const [cell, n] of Object.entries(cells).sort((a, b) => a[0].localeCompare(b[0]))) {
  const cut = cell.indexOf("\u00b7")
  if (cut <= 0) { console.error(`cell "${cell}" is not spelled kind\\u00b7cause`); process.exit(3) }
  const kind = cell.slice(0, cut)
  const cause = cell.slice(cut + 1)
  const C = CAUSE[cause]
  if (!C) { console.error(`cell "${cell}" names cause "${cause}", which has no statement in this writer`); process.exit(3) }
  rulings[cell] = {
    population: fp,
    count: n,
    statement: `[${kind}] ${C.what}`,
    falsifier: { run: C.run, wouldFail: C.wouldFail },
  }
  sum += n
}

// ── THE KINDS WITH ZERO RESIDUAL ────────────────────────────────────────────
// A kind that HOLDS edges and a kind MEASURED at zero are different facts, and a kind with 0 residual
// needs a stated zero rather than silence (R98: an absent count is the html defect). `renders` is the
// one kind a genuine notExpressible ruling was argued for, and it was MEASURED FALSE instead.
const ZERO: Record<string, { note: string }> = {
  contains: {
    note:
      "`contains` is STRUCTURAL and fully resolved: every containment row names a declaration in its own " +
      "file, so the project key space answers it by construction. It holds real edges and ZERO residual, " +
      "which is a measured zero and not a silence.",
  },
  exports: {
    note:
      "`exports` fires on `define('NAME', ...)` and fires ZERO times at this corpus. It is PRODUCED — the " +
      "fixture php/define-exports pins both resolution shapes including the absolute-FQ `\\define(...)` — " +
      "so this is a measured zero over a population that contains no such call, not an absent kind.",
  },
  renders: {
    note:
      "★ `renders` is the ONE kind where a genuine `notExpressible` ruling was argued (PHP echoes; it has " +
      "no component-rendering construct) — AND IT WAS MEASURED FALSE RATHER THAN ASSUMED. PHP's own " +
      "405-node grammar vocabulary carries `element` (inside `property_element`, `const_element`) and " +
      "`tag` (inside `php_tag`), so the grammar refuter REFUTES a notExpressible claim for this kind. The " +
      "honest state is therefore PRODUCED-MEASURED-ZERO, recorded with the reason the stronger claim " +
      "could not be made — NOT a notExpressible ruling that would pass only by the refuter's blind spot.",
  },
}
for (const [kind, z] of Object.entries(ZERO)) {
  const edges = tableByKind[kind]?.edges ?? 0
  const kindResidual = byKind[kind] ?? 0
  if (kindResidual !== 0) { console.error(`kind "${kind}" is in the zero set but the cross-tab gives it residual ${kindResidual}`); process.exit(3) }
  rulings[kind] = {
    population: fp,
    count: 0,
    edges,
    expressibility: { verdict: "produced" },
    statement: z.note,
    falsifier: {
      run: "bun run script/m14/php-kind-cause-crosstab.ts --from validation/m14/measurements/php-r3/run3.log --json validation/m14/measurements/php-r3/crosstab3.json ; bun run validation/m14/fixtures/php/mutant-check.mts",
      wouldFail:
        `A non-zero residual for \`${kind}\` in the cross-tab (then this row is NOT a zero and must be priced ` +
        `as its own cause), or the kind disappearing from TABLE 1 (then it is absent, not measured).`,
    },
  }
}

// ── CLOSURE, CHECKED BEFORE THE FILE IS WRITTEN ─────────────────────────────
const problems: string[] = []
if (sum !== residual) problems.push(`cells sum ${sum} != crosstab residual ${residual}`)
// every kind TABLE 1 says holds residual must have at least one cell
for (const [kind, n] of Object.entries(byKind)) {
  if (n > 0 && !Object.keys(cells).some((k) => k.startsWith(kind + "\u00b7"))) problems.push(`kind ${kind} holds ${n} residual but has no cell`)
}
// every kind in TABLE 1 must be answered (a cell, or a stated zero)
const KINDS = ["calls", "imports", "extends", "implements", "uses", "references", "contains", "instantiates", "overrides", "exports", "decorates", "renders", "mixes_in", "part_of"]
for (const k of KINDS) {
  const answered = Object.keys(rulings).some((key) => key === k || key.startsWith(k + "\u00b7"))
  if (!answered) problems.push(`kind ${k} is NOT ANSWERED FOR`)
}
if (problems.length > 0) {
  for (const p of problems) console.error(`  PROBLEM: ${p}`)
  console.error(`php-write-declaration: REFUSED — the partition does not close; nothing written.`)
  process.exit(3)
}

decl.causeRulings = rulings
decl.meta = { ...(decl.meta ?? {}) }
decl.meta.causeRulingsNote =
  "EVERY RULING IS KEYED `kind\u00b7cause` SO THE SAME 14-EDGE MAP ANSWERS BOTH CLAUSES WITHOUT BEING COUNTED TWICE. " +
  "Clause 3 sums the cells (exactly the residual); clause 6 reads the `kind\u00b7` prefix (exactly that kind's residual). " +
  "A SEPARATE 8-cause map beside a 14-kind map is the defect the previous round measured: clause 3 summed both and read " +
  "163,226 of an 81,613 residual — 2.00x — while its `<` test PASSED. Written by script/m14/php-write-declaration.ts, " +
  "which REFUSES a partition that does not close."
decl.meta.rulingsSummary = {
  residual,
  cells: Object.keys(cells).length,
  kindsAnswered: KINDS.length,
  kindsProduced: 11,
  kindsMeasuredZero: 3,
  kindsNotExpressible: 0,
  note:
    "NO KIND IS RULED notExpressible. MEASURED: php's own 405-node grammar vocabulary refutes a notExpressible " +
    "claim for 13 of the 14 kinds (every one except `exports`, whose refuter sees no `export`/`package` node — " +
    "and `exports` IS produced anyway). `renders` was the one claim expected to survive and it does not: the " +
    "vocabulary carries `element` inside `property_element` and `tag` inside `php_tag`, so the refuter refutes it. " +
    "A notExpressible ruling here would pass only by the refuter's blind spot, which is the hollow pass this " +
    "programme has already produced five times.",
}

writeFileSync(resolve(ROOT, DECL), JSON.stringify(decl, null, 2) + "\n")
console.log(`php-write-declaration: WROTE ${Object.keys(rulings).length} ruling(s) covering ${sum} edge(s) of a ${residual}-edge residual — EXACT`)
console.log(`  cells: ${Object.keys(cells).length} · kinds answered: ${KINDS.length}/14 · population: ${fp}`)
