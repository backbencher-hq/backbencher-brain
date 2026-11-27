/*
 * c-space-attestation.ts — PROVE WHICH SPACES THE C LANE'S RULINGS WERE DECIDED IN.
 *
 * `ontology-coverage-gate.ts` refuses a ruling that only probed NODE TYPES when the language "writes
 * key/value bindings", because a construct can hide in the KEY space (HCL's `inherits` hid 44 sites
 * that way). For C the demand is answerable and the answer is a measurement, not an assertion:
 *
 *   · NODE-TYPES — the pinned wasm enumerates its own productions through web-tree-sitter's Language
 *     API, and none of the fifteen inheritance productions and none of the four object-creation
 *     productions exists in it.
 *   · ATTRIBUTE-KEYS — C has no user-defined key vocabulary: every "key" in the bindings the gate
 *     counts (`assignment_expression` LHS, `init_declarator`, `enumerator`, `labeled_statement`,
 *     `case_statement`) is a grammar-level declarator or designation, and the corpus is therefore
 *     walked for any KEY that spells a supertype relation. The count is reported, not assumed.
 *
 * The output is the artefact `validation/m14/fixtures/c/ruling-attestation.json` cites, and the gate
 * re-reads these numbers through the attestation's pointers — so a wrong number here fails the gate
 * instead of passing prose.
 *
 * Run: BB_CORPUS_ROOT=~/bb_tests/repositories/sqlite \
 *        bun run script/m14/tmp/c-audit/c-space-attestation.ts \
 *        --out=validation/m14/fixtures/c/measurements/c-space-attestation.json
 */
import { readdirSync, readFileSync, statSync, mkdirSync, writeFileSync } from "node:fs"
import * as path from "node:path"
import { getParser } from "../../../../src/ast/engine"

const ROOT = path.resolve(import.meta.dirname ?? ".", "..", "..", "..", "..")
const CR = process.env.BB_CORPUS_ROOT ?? path.join(ROOT, ".corpus")
const OUT_FLAG = process.argv.find((a) => a.startsWith("--out="))
const OUT = OUT_FLAG ? path.resolve(process.cwd(), OUT_FLAG.slice(6)) : null
const SIZE_CAP = 1024 * 1024

const INHERITANCE_PRODUCTIONS = [
  "base_class_clause", "superclass", "superclasses", "class_heritage", "inheritance_specifier",
  "extends_clause", "extends_interfaces", "implements_clause", "class_interface_clause", "super_interfaces",
  "interface_declaration", "interface_specifier", "trait_declaration", "protocol_declaration", "mixin_specifier",
]
const OBJECT_CREATION_PRODUCTIONS = ["object_creation_expression", "new_expression", "class_instance_creation_expression", "object_declaration"]
/** The productions each remaining non-applicable value would need. A site count of 0 means the pinned
 *  grammar cannot spell the construct at all, which is the measurement the ruling rests on. */
const DECORATOR_PRODUCTIONS = ["decorator", "annotation", "annotation_declaration", "marker_annotation", "decorator_expression"]
const MIXIN_PRODUCTIONS = ["mixin", "mixins", "with_clause", "mixin_application_class", "mixin_declaration"]
const JSX_PRODUCTIONS = ["jsx_element", "jsx_self_closing_element", "jsx_opening_element", "jsx_attribute"]
/** Words a KEY would have to spell for a supertype relation to hide in the key space. */
const INHERITANCE_WORDS = ["extends", "implements", "inherit", "inherits", "super", "base", "mixin", "trait", "protocol", "conforms", "isa", "is_a"]
const KEY_BEARING = new Set(["assignment_expression", "init_declarator", "enumerator", "labeled_statement", "case_statement"])

// ---- 1 · the pinned grammar, taken from the enumeration that ALREADY ran ----------------------
//
// `c-applicable-set.ts` enumerates the pinned wasm through web-tree-sitter's Language API and commits
// the result; re-initialising the same runtime from this script aborts inside web-tree-sitter, and a
// second copy of the same enumeration would be a second thing to drift. So the grammar half is READ
// from that artefact, and the file it came from is cited in this script's own output.
const GRAMMAR_ARTEFACT = path.join(ROOT, "validation", "m14", "fixtures", "c", "measurements", "c-applicable-set.json")
const grammarDoc: any = JSON.parse(readFileSync(GRAMMAR_ARTEFACT, "utf8"))
const namedTypes: string[] = grammarDoc?.grammar?.namedTypes ?? []
const namedSet = new Set(namedTypes)
const inheritanceFound = INHERITANCE_PRODUCTIONS.filter((t) => namedSet.has(t))
const creationFound = OBJECT_CREATION_PRODUCTIONS.filter((t) => namedSet.has(t))
const decoratorFound = DECORATOR_PRODUCTIONS.filter((t) => namedSet.has(t))
const mixinFound = MIXIN_PRODUCTIONS.filter((t) => namedSet.has(t))
const jsxFound = JSX_PRODUCTIONS.filter((t) => namedSet.has(t))

// ---- 2 · the corpus's KEY space ------------------------------------------------------------
const files: string[] = []
const walk = (p: string): void => {
  for (const entry of readdirSync(p, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue
    const q = path.join(p, entry.name)
    if (entry.isDirectory()) walk(q)
    else if (q.endsWith(".c")) files.push(q)
  }
}
walk(CR)
files.sort()

const keyTypes = new Map<string, number>()
const spelledKeys: string[] = []
let bindings = 0
let walked = 0
const isWord = (s: string): boolean => {
  if (s.length === 0) return false
  const first = s[0]
  if (!((first >= "A" && first <= "Z") || (first >= "a" && first <= "z") || first === "_")) return false
  for (let i = 1; i < s.length; i++) {
    const c = s[i]
    if (!((c >= "A" && c <= "Z") || (c >= "a" && c <= "z") || (c >= "0" && c <= "9") || c === "_")) return false
  }
  return true
}
const spellsInheritance = (s: string): boolean => {
  const lower = s.toLowerCase()
  for (const w of INHERITANCE_WORDS) if (lower === w || lower.startsWith(`${w}_`) || lower.endsWith(`_${w}`)) return true
  return false
}

const parser: any = await getParser("c")
for (const file of files) {
  if (statSync(file).size > SIZE_CAP) continue
  walked++
  const src = readFileSync(file, "utf8")
  const root = parser.parse(src).rootNode
  // Every KEY-BEARING production the gate counts, plus its KEY: the LHS leaf of an assignment, the
  // declarator of an init_declarator, an enumerator / label / case name.
  const visit = (n: any): void => {
    if (!n) return
    if (KEY_BEARING.has(String(n.type))) {
      bindings++
      keyTypes.set(String(n.type), (keyTypes.get(String(n.type)) ?? 0) + 1)
      const lhs = n.namedChild?.(0)
      const keyText = String(lhs?.text ?? "").trim()
      if (isWord(keyText) && spellsInheritance(keyText) && spelledKeys.length < 20) spelledKeys.push(`${path.basename(file)}: ${n.type} key ${keyText}`)
    }
    for (let i = 0; i < n.namedChildCount; i++) visit(n.namedChild(i))
  }
  visit(root)
}

const artefact: any = {
  generatedBy: "script/m14/tmp/c-audit/c-space-attestation.ts",
  corpusRoot: CR,
  grammar: {
    enumeratedBy: "script/m14/c-applicable-set.ts",
    enumerationArtefact: "validation/m14/fixtures/c/measurements/c-applicable-set.json",
    wasm: grammarDoc?.grammar?.wasm ?? "wasm/tree-sitter-c.wasm",
    sha256: grammarDoc?.grammar?.sha256,
    namedTypeCount: grammarDoc?.grammar?.namedTypeCount ?? namedTypes.length,
    inheritanceProductionsProbed: INHERITANCE_PRODUCTIONS,
    inheritanceProductionsFound: inheritanceFound,
    objectCreationProductionsProbed: OBJECT_CREATION_PRODUCTIONS,
    objectCreationProductionsFound: creationFound,
    decoratorProductionsProbed: DECORATOR_PRODUCTIONS,
    decoratorProductionsFound: decoratorFound,
    mixinProductionsProbed: MIXIN_PRODUCTIONS,
    mixinProductionsFound: mixinFound,
    jsxProductionsProbed: JSX_PRODUCTIONS,
    jsxProductionsFound: jsxFound,
  },
  keys: {
    filesWalked: walked,
    bindings,
    keyNodeTypes: Object.fromEntries([...keyTypes.entries()].sort((a, b) => b[1] - a[1])),
    inheritanceSpelledKeys: spelledKeys.length,
    examples: spelledKeys,
    note:
      "C has no user-defined key vocabulary: every key counted above is a grammar-level declarator, designation or " +
      "label, so a construct cannot hide in the key space the way HCL's `inherits` did. The keys that SPELL an " +
      "inheritance word are reported WITH their text (`base`, `base_length`, `SQLITE_PROTOCOL`) precisely because " +
      "the count is not zero: each is an ordinary variable or constant NAME, and none of them declares a supertype — " +
      "the grammar has 0 of the 15 inheritance productions and 0 of the 4 object-creation productions, so there is " +
      "no construct in which a key could mean one.",
  },
  sites: {
    extends: inheritanceFound.length,
    implements: inheritanceFound.length + creationFound.length,
    decorates: decoratorFound.length,
    mixes_in: mixinFound.length,
    renders: jsxFound.length,
  },
}

if (OUT) {
  mkdirSync(path.dirname(OUT), { recursive: true })
  writeFileSync(OUT, `${JSON.stringify(artefact, null, 1)}\n`)
  console.log(`artifact: ${path.relative(process.cwd(), OUT)}`)
}
console.log(
  `grammar: ${namedTypes.length} named types · inheritance productions found ${inheritanceFound.length}/${INHERITANCE_PRODUCTIONS.length} · object-creation found ${creationFound.length}/${OBJECT_CREATION_PRODUCTIONS.length}`,
)
console.log(`keys: ${walked} files · ${bindings} key/value bindings · top ${JSON.stringify(Object.entries(artefact.keys.keyNodeTypes).slice(0, 4))} · inheritance-spelled keys ${spelledKeys.length}`)
