# Protobuf Analyzer

Real tree-sitter extraction for `.proto` files, against a **vendored, patched,
pinned** grammar.

| | |
|---|---|
| Analyzer | `src/ast/real-protobuf-analyzer.ts` (1,906 lines, re-measured 2026-12-15 — was 1,885 on 2026-11-01) |
| Grammar | `grammars/tree-sitter-proto/` — `amaanq/tree-sitter-proto` @ `e9f6b43f`, 8 patches |
| Wired WASM | `wasm/tree-sitter-protobuf.wasm` — 81,735 B, sha256 `4624eb6d4b7830dd…` |
| Replaced WASM | 72,342 B, sha256 `dbbde8a8f047b6b6…` — **not a stored artifact.** `ensureBaseline()` in `script/m14/tmp/protobuf/paths.mts:93` rebuilds it from `.upstream-revision` and checks the sha. *(This cell previously named `<fixture-root>/graphql/baseline/tree-sitter-proto-UPSTREAM.wasm`; that directory was deleted, and the header kept naming a path with nothing behind it while the body had already recorded the relocation.)* |
| Probes | `script/m14/tmp/protobuf/` — `run-all.sh` runs every gate. `probe/store-binding.mts` indexes a scratch project through the real store (pass 5). `probe/protoc-oracle.py` adjudicates every `uses` target against `protoc` (pass 8) |
| Review | `reviews/protobuf/master-review.md` |

## Measured state, 2026-12-14 — ALL SEVEN criteria met

```
edges 9,162 = resolved 9,152 + external 10 + by_design 0 + gap 0
coverage 99.9% RAW (every emitted edge)  ·  100.0% net of external (denominator 9,152)
contract: closes    cross-check: agrees    store: 805/805 files, quick_check ok
GAP: 0 — no unaccounted rows
per kind: contains 7,635/7,635 · references 1,433/1,433 · imports 0 GAP · exports 4/4
```

**Criterion 4 (wrong-rate) — 946 decided, 0 wrong, 0.000%**, measured by
`validation/second-lanes/protobuf/oracle-protoc-free.ts`, a source-reading oracle that shares no code with
this analyzer (`protoc` is not installed):

```
ARM 1 plant-target :  80 decided · 0 NOT bound to their corpus file
ARM 2 plant-plant  : 619 decided · 0 declared-but-unbound references
ARM 3 control-open : 247 decided · 0 WRONGLY bound to a project symbol
undecidable (excluded, not folded in): 170,735
```

**Falsification triad (D12) — PASS** (`validation/second-lanes/protobuf/falsify-protoc-free.ts`, artifact
`validation/second-lanes/protobuf/FALSIFICATION.json`): plant-target **699/699 caught as WRONG** (0 refused,
0 false passes), plant-text **946/946 stopped reading OK** (0 false passes), control-open **946/946 verdicts
identical**. All three arms fired. The falsifier re-runs this oracle via `--verdicts` on copies of the store
and corpus; verdict mode also checks the bound symbol's identity and the row's cited line, with the printed
aggregates unchanged.

**The oracle caught a defect in this lane's own fix before it shipped**: a first attempt stamped
`isExternalTarget` on every `option`-modified feature import, and the oracle showed `cpp_options.proto`,
`cpp_features.proto` and `unittest_custom_options.proto` are IN the corpus and were binding correctly —
**9 rows declared external while resolvable**. The claim moved from the analyzer (which sees one file and
cannot know what the corpus holds) to `src/ast/protobuf-external-declaration.ts`, a resolver pass with a
refutation arm that re-checks the file table on every run.

## Why this grammar is unusual

**No protobuf grammar is published on npm.** `tree-sitter-protobuf`,
`tree-sitter-proto` and `tree-sitter-protocolbuffers` are all absent from the
registry, and neither `ProtocolBuffers/tree-sitter-proto` nor
`tree-sitter-grammars/tree-sitter-protobuf` exists. Nine of the sixteen
grammars vendored in this repository are registry packages; this one is a local
build because it had to be. Two consequences are load-bearing:

- `tree-sitter.json` had to be **written**, because upstream has none, and
  without it the CLI silently falls back to ABI 14 and `tree-sitter build
  --wasm` refuses outright.
- The source is 0 stars, 0 forks, created and last pushed on the same day. Its
  README says *"The grammar should be complete. I've tested the grammar against
  some really large and nasty proto files and it passes."* Measured against
  protobuf's own 108-file reference corpus, upstream carried **62 files with 527
  error nodes** — including 70 error nodes in `descriptor.proto`, the file every
  protobuf tool reads.

## The eight patches

Each is anchored in `grammars/tree-sitter-proto/grammar.js`, each has its own
case in the gaps battery, and **each is proven necessary** — the pre-patch
grammar fails its case.

| # | Construct | Why it was missing |
|---|---|---|
| 1 | `edition = "2023"` | The editions file option *replaces* `syntax`; upstream's root accepted only `optional(syntax)`. **52 of the reference corpus's 108 files declare an edition.** |
| 2 | Negative field numbers | `field_number` was a bare `int_lit`. The number space is signed 32-bit, with 19000–19999 reserved and negatives legal. |
| 3 | `import option "…"` | Editions' option-import, the mechanism behind `features`. Most of `descriptor.proto`'s damage. |
| 4 | Option list on `extensions` | Upstream ended at `;`, so `extensions 536000000 [declaration = {…}];` — how `descriptor.proto` declares its own range — was an ERROR, and the aggregate inside it failed too. |
| 5 | proto2 `group` | Absent entirely. A field whose type is the keyword `group` and whose body is a nested message. **12 of 108 reference files use it.** |
| 6 | Parenthesised `(fullIdent)` as a *later* dotted option segment | Upstream allowed it only in first position, so `features.(pb.cpp).repeated_type` was an ERROR. |
| 7 | Leading dot on an `extend` target | Upstream's `extend` used `full_ident` while `message_or_enum_type` had the dot, so `extend .google.protobuf.FieldOptions` was an ERROR. |
| 8 | `local` declaration modifier | An editions top-level modifier, used by the reference implementation's own `cpp_file_options.proto`. |

Patches 1, 3, 4, 5 and 6 also **added grammar fields** this analyzer depends on:
`name` on a group, `path` on an import, `value` on an edition.

### One ruled construct

**`any { … }` — the proto2 MessageSet form — is ruled out**, with its
consequence measured rather than asserted: **9 error nodes in 1 file of 293**
(`unittest_custom_options.proto`, the reference implementation's deliberate
parser-breaking torture test). MessageSet is deprecated by the specification.
Every other construct in that file parses correctly in isolation, so the errors
tree-sitter reports on nearby lines are *recovery* misattributing damage from
the `any { }` further down, not separate defects. A file using MessageSet loses
that construct's fields — not the file, and not its neighbours.

## Language

- Analyzer file: `src/ast/real-protobuf-analyzer.ts` (1,906 lines, re-measured 2026-12-15)
- Parser: `tree-sitter-proto` — `grammars/tree-sitter-proto/`, `amaanq/tree-sitter-proto`
  @ `e9f6b43f`, plus **eight local patches** (each proven necessary in "The eight patches"
  below). **No protobuf grammar is published on npm** — `tree-sitter-protobuf`,
  `tree-sitter-proto` and `tree-sitter-protocolbuffers` are all absent from the registry —
  so the grammar is vendored and built locally rather than installed.
- Wired bytes: `wasm/tree-sitter-protobuf.wasm`, 81,735 B, sha256 `4624eb6d4b7830dd…`.
  The engine's grammar-name map carries `protobuf: "tree-sitter-protobuf"`
  (`src/ast/engine.ts`). The served build's own node-type inventory is published at
  `validation/m14/measurements/protobuf-grammar-nodes.json`: **50 named types over 132
  ids**, served digest `4624eb6d4b78`.
- Language detection: the bare `proto` extension maps to `protobuf` in
  `src/ast/language-detection.ts` (the router admits `.proto` for this lane).
- Wired in: `engine.ts getAnalyzer` → `case "protobuf"` → `RealProtobufAnalyzer`
  (`src/ast/engine.ts`).
- Pure AST — symbols and relationships derive from Tree-sitter nodes and fields, never
  from source-text scanning, and this analyzer carries **zero regular expressions**
  (see "Regex inventory").
- Corpus: the m14 whole-population gate admits **907 `.proto` files across 22
  repositories** — the gate's own line is `admitted files [0, 1) of 907` — walked as a
  **working tree, not `git ls-files`**: three of the corpora are sparse checkouts where
  `git ls-files` lists tracked paths that are not on disk. Earlier passes recorded 847
  files/21 repositories and 821 files/18 repositories as the corpus grew; every count in
  this page keeps the population it was measured on.

## Symbol contract

Declaration nodes become symbols; usages become relationships.

| Protobuf construct | Kind | Owner |
|---|---|---|
| `message` | `class` | enclosing message, or the package at top level |
| `enum` | `enum` | enclosing message |
| `service` | `interface` | package |
| `rpc` | `method` | service; request is its single `parameter`, response its `returnType` |
| `field`, `map_field`, `oneof_field` | `property` | enclosing message |
| `oneof` | `union` | enclosing message |
| `enum_field` | `enum_member` | enum |
| `package` | `namespace` | — |
| `syntax`, `edition` | file metadata | — |
| `option`, `reserved`, `extensions` | metadata | the file, or the owning message |

Ids are dotted and package-qualified: `demo.v1.User.Address`.

### Symbol fields, field by field

| Field | Supported? | How extracted (AST node/field) |
| --- | --- | --- |
| name | yes | `message_name` / `enum_name` / `service_name` / `rpc_name` nodes; a field's `identifier`; a package's `full_ident` |
| kind | yes | `message`→`class`, `enum`→`enum`, `service`→`interface`, `rpc`→`method`, field / `map_field` / `oneof_field`→`property`, `oneof`→`union`, `enum_field`→`enum_member`, `package`→`namespace` |
| qualified/container name | yes | dotted, package-qualified ids (`demo.v1.User.Address`); a proto2 group's type and field get `pkg.M.G` and `pkg.M.G#property` (`#` cannot occur in a protobuf identifier, so no real name forges it) |
| ownerName / ownerKind | yes | enclosing message for nested declarations, the package for top-level ones; an extension member's symbol id stays in its DECLARING scope while its `ownerName` is the EXTENDED type's id |
| range (start/end line + column) | yes | the declaration node (`nodeToRange`) |
| parameters | yes (rpc only) | the rpc's request type is its single `parameter`; the response is the `returnType` |
| returnType / type | yes | rpc response → `returnType`; a field's type text → `metadata.type`, with `metadata.scalar: true` when the `type` node holds no `message_or_enum_type` child |
| documentation/comments | yes | the comment node directly above a declaration (the `docComments` map) becomes the symbol's `comments` |
| complexity metrics | n/a | protobuf declarations carry no complexity metric; none is computed |
| syntax errors | yes | ERROR/MISSING nodes surface through the pipeline's own error list — see "Corpus validation" for the measured counts |
| decorators/attributes | no | options are descriptor metadata, not applied callables; they are counted and ruled in "Relationship ontology" and never published as a `decorates` edge |


### Relationship ontology

- **`contains`** — declaration → member: message→field, message→nested type,
  message→oneof, enum→enum_value, service→rpc, extended
  type→extension field. There is deliberately **no oneof→field edge**: the message
  owns the field and the oneof is a sibling grouping, and one edge meaning both
  membership and grouping would make one edge mean two things. The grouping travels
  as `metadata.oneof` on the field. *(This line said `oneof→field` until pass 16.
  It was false — pass 2 had already measured and written down the opposite, and the
  header was never corrected. Measured now: `amb.v1.Audit -> amb.v1.Audit.source`
  carries `member: "field"` and `amb.v1.Audit -> amb.v1.Audit.body` carries
  `member: "oneof"`; there is no edge from `body` to `source`.)*
- **`references`** — declaration → referenced type: a field's declared type, a map
  *value* type, a `oneof_field` type, **both** of an rpc's request and response, and a
  proto2 group's type. A **scalar type produces no edge** — `string` and `int32` are
  keywords, not references. *(The label was `uses` until 2026-10-27; that label is
  retired — its 13,275 type-position edges moved 1:1 to `references` and the analyzer
  no longer emits `uses`. The canonical table is `## Relationship ontology` below.)*
- **`extends` is deliberately unused.** `extend Foo { … }` does not make the
  block a subclass of `Foo`; it adds *fields* to `Foo`. The honest edge is
  `Foo -contains-> field` with `metadata.member = "field"` and
  `metadata.viaExtension = true`, and the field's `ownerName` is the extended
  type. Protobuf has no inheritance and none is invented.

### Three rulings worth stating

**An extension's members belong to the extended type, and the block emits no
symbol of its own.** A type already has a declaration in the file that owns it;
a second one here would be a phantom.

**A `oneof` is a symbol; its fields still belong to the message.** A field
number lives in the *message's* space and `msg.field` is how every protobuf tool
refers to them, so reassigning ownership to the oneof would be wrong. The oneof
is a `union` with a `contains` edge to each member, and each member carries
`metadata.oneof`.

**A proto2 `group` declares both a type and a field, and they need two ids.**
`optional group G = 4 { … }` declares a nested type `G` *and* a field `G` of
that type. Emitting either alone misrepresents the language; emitting both on one
id produced a self-loop. The type takes `pkg.M.G` and the field is
disambiguated to `pkg.M.G#property` — `#` cannot occur in a protobuf identifier
(`[A-Za-z_][A-Za-z0-9_]*`), so no real name can forge it. On the reference
corpus this is not a theoretical fix: it accounts for all 39 ownership changes
the A/B below reports.

## Relationship ontology

Every row is a relationship type the engine's enum defines, plus the two Protobuf-specific
mappings. The verdict class for each ruled type is the coverage block's own class
(`script/m14/spec/protobuf-completeness.json` → `coverage`), which the coverage-block gate
reads: **5 implemented / 5 applicable / 9 excluded, 0 problems** — i.e. 5/5 of the
applicable set. The detailed per-pass reasoning is in "Verdict per type" and the
rulings `PB-REL-1`…`PB-REL-16` in the spec.

| Relationship type | Emitted? | How resolved | Confidence model |
| --- | --- | --- | --- |
| calls | no | Ruled grammar-absence: protobuf declares `rpc` operations and never invokes one — the language has no call site. 0 edges over the whole admitted population. | n/a — the construct cannot occur |
| extends | no | Ruled grammar-absence: there is no supertype clause. proto2 `extend Foo { … }` adds FIELDS to an existing message (`contains{viaExtension}`), which is not inheritance; protobuf has no inheritance to invent. | n/a — the construct cannot occur |
| implements | no | Ruled grammar-absence: no conformance clause exists in the language; a `service` is mapped to `interface` as a symbol KIND only and names no contract. | n/a — the construct cannot occur |
| instantiates | no | Ruled grammar-absence: a .proto declares types; it constructs nothing. The grammar's 1,909 `block_lit` nodes are every one an option value (`aggregateLiteralsByParentNode = { constant: 1909 }`), so 0 constructions. | n/a — the construct cannot occur |
| uses | no | RETIRED 2026-10-27 by the 1:1 relabel: the label's 13,275 type-position edges moved to `references` (no edge gained or lost). The construct — a name READ AS A VALUE — has no site in a language with no expression, and the served grammar's 50 named types carry no expression/variable/value-use family. | n/a — the label is retired and the construct cannot occur |
| imports | yes | the `import` statement, source = the file's own `package` namespace, target = the WRITTEN PATH as a module load. `metadata.moduleOwner` (`package` / `basename`), `modulePath`, `filePath`; `import public` also emits `exports`; `import option` (editions feature import) carries `isFeatureImport`. **The import IS resolvable and now resolves** (PB-IMPORT, 2026-12-13): 88 of 89 rows carry `metadata.importProjectFile`, and the target is the FILE-LEVEL entity of the `.proto` the specifier names. This cell previously read "a path is not a symbol, so no target resolution is attempted" — true of a symbol and wrong about the entity: protobuf's file-level symbol is **`namespace`, not `module`** (measured: 106 `namespace`, **0** `module`), and the fleet's file-dependency arm was keyed on `"module"` alone, so protobuf's entire import population was unbindable by construction. The arm now accepts `["module", "namespace"]` with `module` winning. | confidence 1.0, evidenceClass `import_based`; resolved against the file-level entity, 89/89 on a store copy |
| exports | yes | `import public "x.proto"` — a RE-EXPORT: one `imports` edge and one `exports` edge to the same path, both carrying `metadata.viaPublicImport: true`. 4 measured sites, 4/4 naming an admitted file through the file-claim arm. | confidence 1.0, structural; the claim's price is measured (0 refuted) |
| overrides | yes | two declarations in ONE message claiming the same `field_number`: the later one states what that slot holds. Direction is DOCUMENT order (read off the range, not visit order); the edge's line is the SOURCE declaration's. 1 measured edge in the whole population — `nvim-treesitter/tests/query/highlights/proto/test.proto`, a file `protoc` rejects, so the edge states a fact about the text, not about a compiling schema. | confidence 1.0, structural; `metadata.role: "fieldSlot"` plus `fieldNumber`; both endpoints are published symbols disambiguated by `uniqueId` |
| references | yes | the type position: a field's declared message/enum type, a map VALUE type, a `oneof_field` type, an rpc's request and response, and a group's type. Resolution is protobuf's own rule: a leading dot is absolute; otherwise walk the innermost enclosing scope outward; then fall back to `<package>.<name>`. A SCALAR produces no edge, decided structurally (a `type` node with no `message_or_enum_type` child is a keyword). | confidence 1.0, structural; measured over the whole 821-file pass: 13,275 edges, 9,670 target a SAME-file declaration (72.84 %, a parse fact), 3,605 are the qualified derivation (27.16 %); corpus-wide both-ends resolution 96.72 % |
| contains | yes | declaration → member: package → top-level declaration (7,166 edges at 821 files), message → field / nested type / oneof / rpc, enum → enum_value, service → rpc, and extended type → extension field. `metadata.member` names the member kind (`field`, `nestedType`, `oneof`, `rpc`, `enumValue`, `groupType`) and `viaExtension` marks an extension member on BOTH the edge and the symbol. The package is a member-producing namespace; 11 of 821 files declare no package and their 46 top-level declarations get no ownership edge (declared, not smoothed). | confidence 1.0, structural; ids are unique (`uniqueId`) and direction is owner → member |
| decorates | no | Ruled ontological: an option application (`[deprecated = true]`, a custom `[(x.y) = …]`, a message/method-level `option`) is PASSIVE DESCRIPTOR METADATA. MEASURED: 8,536 applications over 790 of 907 files (3,399 custom, 5,137 builtin) and **0 of 8,536 names a callable declared in its file**; what a custom name resolves to is an `extend google.protobuf.*Options` FIELD (84 same-file), i.e. the passive metadata slot itself. The csharp attribute precedent. | n/a — an option is a metadata KEY, not an applied callable |
| renders | no | Ruled grammar-absence: the language declares types and operations; it has no component, element or output construct. The counted near miss is the `google.api.*` annotation family — 1,220 applications over 81 of 907 files, of which 314 are `google.api.http` with 445 HTTP binding keys — but an HTTP route is a TRANSPORT binding, not a rendered component; 0 components rendered. | n/a — the construct cannot occur |
| mixes_in | no | Ruled (adjudication — grammar-absence does NOT apply): the proto2 `extend` block composes FIELDS into an existing message with no conformance, which is the fleet's near miss. MEASURED: 218 extend blocks in 64 of 907 files (89 same-file targets, 124 `google.protobuf.*` runtime options — all 218 targets symbol-shaped). Not the contract because it composes into a FIELD-NUMBER RANGE, not a supertype chain (protobuf has none: PB-REL-1's intersection is 0), the extended message's own declaration never names the extension, and the block emits no symbol by design — so the composer side cannot be populated without inventing a source. | n/a — the near miss is counted, the relation cannot be asserted |
| part_of | no | Ruled ontological: `import "x.proto"` is a MODULE LOAD in its own namespace. MEASURED: 1,708 import sites in 611 of 907 files; 1,659 (97.1 %) name an admitted file — but each .proto keeps its own `package` scope and is compiled separately (no shared scope), and the only thing an import names is a PATH. The fleet's measured rule is that a `part_of`/`mixes_in` TARGET must be symbol-shaped (cpp: 0 of 4,612 path targets resolved), and no file/module symbol exists to receive it — minting one is the fabricated-symbol defect PB-REL-12 refuses. | n/a — a path target resolves 0 rows and the scope is not shared |
| extension-membership (proto2 `extend`) | yes, as `contains` + `references` | the extended type → each extension field: `contains` with `metadata.member = "field"` and `metadata.viaExtension = true`; the field's symbol id lives in its DECLARING scope (`idOwner` = `ctx.scope` when `viaExtension`), while `ownerName` is the extended type. The block emits no symbol of its own (a second declaration of the extended type would be a phantom). A type written INSIDE the block resolves from where it is WRITTEN — `extend` opens no scope. | confidence 1.0, structural; direction extended type → member, consistent with every other `contains` row |
| proto2 `group` | yes, as `contains` + `references` | `optional group G = 4 { … }` declares a nested TYPE `G` AND a field `G` of it: the type takes `pkg.M.G`, the field `pkg.M.G#property`, the message contains the type with `metadata.member = "groupType"` and the field references it with `metadata.role = "groupType"`. Only the field claims a slot. | confidence 1.0, structural; the `#<kind>` suffix keeps the pair from colliding into a self-loop |

## Supported constructs

Everything below is exercised by a fixture pair (`<name>.proto` + `<name>.expectation.json`)
under `validation/m14/fixtures/protobuf/`; the suite is **14 pass / 0 fail**
(`bun script/m14/run-fixtures.ts --lang protobuf`).

- **messages** — top-level, nested (two levels in `message-tree-contains`), dotted names,
  empty bodies; the message OWNS its fields and nested messages (`contains{member:
  "nestedType"}`), and the tree is exactly parent-to-child (`payload-and-ontology`,
  `message-tree-contains`).
- **fields** — proto3 and proto2 labels (`optional` / `required` / `repeated`), negative
  field numbers, `json_name`-style options, defaulted fields; a scalar type produces no
  reference edge (`declaration-lines`, `payload-and-ontology`).
- **map fields** — `map<key, value>`: the value type is a reference, the key type is
  never one (`payload-and-ontology`).
- **oneofs** — a `union` symbol owned by the message; its fields stay members of the
  MESSAGE and carry `metadata.oneof` (the oneof's RESOLVED id); no oneof→field edge
  (`payload-and-ontology`, `slot-and-grouping`).
- **enums and enum values** — `enum` symbols, `enum_member` values, `allow_alias`
  (`payload-and-ontology`, `declaration-lines`).
- **services and rpcs** — unary and all four streaming shapes (`rpc`, `rpc … returns`,
  `stream`), request = `parameter`, response = `returnType` (`streaming-and-forward-refs`,
  `payload-and-ontology`).
- **proto2 `group`** — nested type + field with two ids, including a group declared
  inside an `extend` block (`extend-and-group`, `group-in-extend-scope`).
- **proto2 `extend` blocks** — top-level and nested, the extended type resolved through
  the scope it is written in, `metadata.viaExtension` on edge and symbol
  (`extend-and-group`, `nested-extend-scope`).
- **imports** — plain, `import public` (also an `exports`), `import weak`, and the
  editions `import option` feature import (`imports-and-editions`).
- **packages** — dotted packages, sibling packages, a file with NO package
  (`module-edge-source-fallback`), and the package as the module-edge source
  (`dotted-relative-sibling-package`, `ancestor-scope-resolution`).
- **name resolution** — leading-dot absolute names, the innermost-scope walk, the
  ancestor-package climb from imported directories, and the deliberate decline when no
  scope satisfies a name (`absolute-and-scope-resolution`, `ancestor-scope-resolution`,
  `unqualified-ancestor-scope`).
- **forward references** — a field naming a message declared later in the file; the
  two-pass walk makes resolution independent of visit order (`streaming-and-forward-refs`).
- **editions** — `edition = "2023"` instead of `syntax`, the aggregate option form, and
  the `local` declaration modifier (the eight patches below).
- **options and reserved ranges** — file/message/enum/service/method `option`
  statements, field option lists, `reserved` names and ranges, `extensions` ranges with
  option lists (`extend-and-group`, `payload-and-ontology`).
- **documentation comments** — a comment directly above a declaration is attached to
  the symbol's `comments`.

One construct is ruled OUT rather than parsed, with its consequence measured: the proto2
MessageSet `any { … }` form — see "One ruled construct" above (9 ERROR nodes in 1 file of
293, a deliberate reference-implementation torture test).

## Regex inventory

The analyzer is **regex-free**: `src/ast/real-protobuf-analyzer.ts` contains no regular
expression, and the repository's regex census carries **0 rows** for this lane. The census only
globs `real-*-analyzer.ts`, so it does not see the lane's helper files: `src/ast/protobuf-external-declaration.ts`
carried one literal (`.replace(/^\\.\\//, "")`) added in `d02cc46cf`, and it was replaced with a string
slice on 2026-12-15 — no protobuf helper carries a regex now.

| Line | Regex | Receiver category | Classification | Justification |
| --- | --- | --- | --- | --- |
| — | (none) | — | — | the analyzer has no regex usage; `npx tsx script/m12/verify-regex-census.ts \| grep -c protobuf` → **0 rows**, and `validation/m12/results/regex-census.json` carries no protobuf entry (0 regex usages, 0 unclassified) |

Two regular expressions belonged to this lane's own INSTRUMENTS and are recorded, with
their removal, in "The lane's last two regular expressions": `protobuf-adversarial.mts:375`
(testing a relationship-type name against a closed four-value set) and
`protobuf-ruling-table-proof.mts:118` (filtering the harness's own log lines). Neither
matched `.proto` source, and both were replaced with a `Set` membership test and with
`startsWith` / `includes` — the lane's rule is that the ban covers census scripts and
oracles too, because a pattern over text breaks silently when the text changes.

## Complexity envelope

**UNMEASURED as a template row — declared, not fabricated.** The template's artifact
`validation/m12/results/protobuf-complexity.json` does **not exist** for this analyzer,
and no wall-clock / symbols-per-second / peak-RSS row was ever produced for this lane.
What IS measured is the whole-corpus size at 821 files, through the production entry
point (`parseFile` in `src/ast/pool-worker.ts`, pass 2):

| Run | files | symbols | relationships | wall ms | symbols/s | relationships/s | peak RSS |
| --- | --- | --- | --- | --- | --- | --- | --- |
| whole-corpus pass 2 | 821 ok / 0 fail | 41,956 analyzer-direct (41,938 through `parseFile`) | 55,941 analyzer-direct (54,939 through `parseFile`) | not recorded | not recorded | not recorded | not recorded |

Hot-path audit (read from source; NOT a benchmark): the walk is an explicit LIFO worklist,
never recursive descent — a previous recursive version overflowed Node's stack on a
5,000-level message nest and took the process down, and the iterative form is the fix for
that measured crash. The analyzer makes **two passes over the same declaration list**
(declarations first, facts second) so name resolution does not depend on visit order, and
its lookup structures are Maps/Sets (`declaredIds`, `usedIds`, `metaOf`, `docComments`,
`slotClaims`). There is no O(n²) scan and no per-symbol scan of the corpus: a parse is
per-file, and the only corpus-scale traversal is the arm's own file walk.

## Differential ground truth

**There is NO in-tree differential oracle for protobuf, and that absence is measured, not
assumed.** `protobuf` is not a key of `LANGS` in `script/m14/differential.ts`, and
`script/m14/oracles/` carries no `protobuf-*.ts` oracle — recorded in "Coverage, reported
as applicable" and "Declared limitations". Consequently there is no
`validation/m12/results/protobuf-differential.json`, and no precision/recall/FP/FN row is
quoted: those rates are **UNMEASURED for this lane** and must not be borrowed from another
language.

The independent implementation this lane uses instead is **`protoc`, the reference
compiler**: `script/m14/tmp/protobuf/probe/protoc-oracle.py` adjudicates every `uses`
target against it. Pass 8 measured **11,250 edges judged, 11,208 agree — 99.627 %** — with
all 42 disagreements named and all 42 traced to ONE defect (the dotted-name fallback that
prefixed the package to an absolute name; fixed in pass 8, and the target-relabel work
keeps the same adjudication). The protoc oracle is an authority for TARGET correctness
only: it cannot confirm the analyzer's symbol shapes or its containment facts.

The behavioural instruments that stand in for a differential are:

- **fixtures** — 14 fixture pairs, **14 pass / 0 fail**, each authored BEFORE the run it
  judges, with fire rows AND forbid rows (a forbid row pins an absence the analyzer must
  not widen);
- **mutants** — `bun script/m14/mutate-analyzer.ts --lang protobuf` → **35 caught / 0
  survived**. The battery is re-pointed whenever a label moves: a mutant keyed on a label
  the analyzer no longer emits is inert, so a relabel that does not re-point its mutants
  reads live edges as dead ones (measured once: 10 inert survivors after the
  `uses`→`references` relabel, then 35/0 after re-pointing).

## Corpus validation

- **Population, current** — the m14 whole-population gate admits **907 `.proto` files
  across 22 repositories** (`admitted files [0, 1) of 907`), walked as a working tree. The
  run behind that line was a width-1 chunk (1 of 907 measured), so any statement about the
  WHOLE 907-file set must come from the arm (`incoming-gate.ts protobuf 0`), not from the
  chunk.
- **Population, pass 2/8** — 821 files in 18 repositories, the whole corpus walked rather
  than sampled; revisions in `script/m14/tmp/protobuf/corpus-manifest.json`. Corpus
  composition: kubernetes 135, pb-googleapis 128, docker 109, pb-reference 108, pb-grpc 45,
  kong 39, consul 33, vault 24, waypoint 21, dart-sdk 18, terraform 17, nomad 10, gh-cli 3,
  plus five single-file repositories.
- **Files / symbols / relationships / errors / timeouts, pass 2 at 821 files** —
  821 ok / 0 fail; **41,956** symbols analyzer-direct (**41,938** through `parseFile`);
  **55,941** relationships analyzer-direct (**54,939** through `parseFile`); 0 symbols with
  an empty name; 0 unknown `SymbolKind` values; 0 relationship endpoints equal to the
  literal `unknown`; 0 self-looping relationships; 0 duplicate analyzer symbol ids;
  `imports[]` 1,561 entries in 557 files. 1,002 edges are produced by the analyzer and not
  kept by production, in the same two `pb-reference` files
  (`test_protos/tctable_long_name_test.proto` and its companion). Timeouts: none recorded
  — the corpus-error artifact records `crashFiles: 0`.
- **Per-type firing at 821 files** (all five implemented in the pre-relabel label set):
  `contains` 40,098 · `references` 13,275 (emitted as `uses` then; relabeled 1:1 on
  2026-10-27) · `imports` 1,561 · `exports` 4 · `overrides` 1.
- **The persistent error class** — the ruled MessageSet `any { … }` form: **9 ERROR nodes
  in 1 file of 293** (`src/google/protobuf/unittest_custom_options.proto`, the reference
  implementation's deliberate parser-breaking torture test); the pipeline reports **13
  error entries** for the same file because recovery reports one span more than once. Every
  other construct in that file parses correctly in isolation, so nearby errors are recovery
  misattributing damage from the `any { }` further down, not separate defects.
- **Corpus-error artifact** — `validation/m12/results/protobuf-corpus-errors.json`,
  corpus `pb-reference` @ `1eafbdec535cec3ef74a35e5900204895f1eb9b8`: 108 files measured,
  7,744 symbols, 9,073 relationships, **1 error file** (9 nodes / 13 entries), 0 crash
  files. The grammar's own inventory over the same walk: **94 distinct node types across
  821 files, 13 ERROR and 2 MISSING nodes in 1 file**.
- **Tracked vs on-disk** — the lane's rule is the working-tree walk: the historical
  file-claim work recorded **821 on disk of 8,524 tracked** (7,703 tracked-but-absent,
  0 over the 1 MB cap), and an earlier arm recorded **847 admitted / 21 repositories**.
  Each number keeps the basis it was measured on, because `git ls-files` and the working
  tree disagree on these sparse checkouts.

## Measured results

Four pinned corpora, 293 files. Revisions in
`script/m14/tmp/protobuf/corpus-manifest.json`.

| Corpus | rev | Files | Clean | Lines | Symbols | Rels | Imports |
|---|---|---|---|---|---|---|---|
| `pb-reference` (protocolbuffers/protobuf) | `1eafbdec` | 108 | 107 | 17,213 | 7,744 | 9,073 | 90 |
| `pb-googleapis` (googleapis/googleapis) | `9c085b2e` | 128 | 128 | 27,413 | 3,598 | 4,629 | 368 |
| `pb-grpc` (grpc/grpc) | `9702cf94` | 45 | 45 | 3,126 | 880 | 1,214 | 28 |
| `pb-etcd` (etcd-io/etcd) | `7583cc6e` | 12 | 12 | 1,952 | 581 | 804 | 17 |
| **TOTAL** | | **293** | **292** | **49,704** | **12,803** | **15,720** | **503** |

Integrity, all four corpora:

- **0 self-looping relationships** across these four staged corpora. This is
  scoped to them: the wider 627-file corpus sweep in the section below found 9,
  all of one shape, and they are fixed there. The narrower corpus was never
  evidence that the analyzer could not produce one.
- **0 duplicate symbol ids**
- **1 phantom symbol** — a symbol overlapping an ERROR node, and it is the ruled
  MessageSet construct
- **3 unresolved relationship endpoints of 17,411** (0.017%), each naming a type
  declared outside the staged corpora: `xds.data.orca.v3.OrcaLoadReport` twice
  (lives in envoy/xds) and `raftpb.ConfState` (lives in etcd's raft repo). The
  other 16,892 resolve same-file and 516 cross-file.

### Against the grammar it replaced

Same analyzer, both WASMs, same 293 files. This is the number that matters: a
parser that understands more of the language is worth nothing if the extractor does
not read the new nodes.

| | upstream | wired | |
|---|---|---|---|
| ERROR nodes | 254 | 9 | **−96.5%** |
| **Phantom symbols** | **82** | **1** | **−98.8%** |
| Symbols | 12,568 | 12,803 | +235, **−0** |
| Relationships | 15,441 | 15,720 | +322, −43 |
| Files with fewer errors | — | 62 | |
| Files with **more** errors | — | **0** | |

The direction is uniform, and **every** delta is adjudicated rather than
averaged:

- **0 symbols lost.** Losses are keyed on *declaration identity* (kind, name,
  line), not on the resolved id.
- **0 relationships genuinely lost** — all 43 had an endpoint moved.
- **39 owner changes, all correct.** A field inside a `group` body is attributed
  by upstream to the enclosing message (it cannot see the `group` wrapper) and by
  this build to the group type, which is what `protoc` does:
  `…TestAllTypesProto2.group_int32` → `…TestAllTypesProto2.Data.group_int32`.

An earlier version of this comparison keyed on the id and reported 39
"regressions" that were not regressions; it is recorded in the review because
that is the more useful number to see.

### The rest of the gates

| Gate | Result |
|---|---|
| Grammar battery | 34 cases — **26/26 valid accepted, 7/7 invalid rejected**, 10/10 patch cases proven necessary, 1 semantic rule documented |
| Grammar census | 117 declared node types, 93 observed, **all 50 classified** and consistent with the analyzer |
| Contract battery | 6 hand-derived cases — 47 symbols, 58 relationships, 4 imports; **8/8 mutations caught** |
| Production path | `ASTEngine.detectLanguage(".proto")` returns `protobuf`; `ASTEngine.parseFile` on 293 files: **293/293 byte-identical** to a direct analyzer call; 2,605/2,605 ranges span their own name; 657 doc-comment anchors verified not stolen |
| Robustness | 32 degenerate fixtures, **5,000-level nest**, no throw, no self-loop, no duplicate id, every run idempotent, linearity ratio 0.94× |
| No regex / no text scan | **0 regular expressions**; 35 `.text` reads, all classified as leaf values; 0 structural whole-node reads |

## Two properties that are easy to get wrong

**The walk is iterative, and that is load-bearing.** It was recursive at first,
under a comment that already claimed otherwise; the robustness gate caught it
because a 5,000-level message nest overflowed Node's stack and took the process
down. Nesting depth is not theoretical for a schema language, and an indexer
that dies on a deeply nested file is a denial of service on any repository
containing one.

**Name resolution is order-independent, via a declaration pre-pass.** The walk
runs twice over one code path: once to collect declarations, once to publish
facts. This is not belt-and-braces — protobuf permits a **forward reference**
(a field may name a message declared further down the file), and the LIFO
worklist makes visit order neither document order nor anything a reader could
reason about. When the walk was converted from recursion to a stack, resolution
silently regressed: `n.Outer.i → n.Outer.Inner` became `n.Outer.i → n.Inner`,
because `Inner` was popped after `i`. The contract battery caught it against its
hand-derived truth.

## Boundaries, stated rather than hidden

- **Reference resolution is per-file.** The specification's rule is implemented
  — a leading dot is absolute, anything else resolves from the innermost scope
  outward — but against the symbols *this file* declares. A dotted reference whose
  owner lives in another file falls back to the name as written, which is correct
  for fully qualified names (how real schemas write them) and is the 3 unresolved
  endpoints above.
- **Option values are read positionally**, not by dispatching on `constant`.
  Per-field and per-enum-value options are *not* extracted; the grammar census
  records that as `grammarOnly` rather than pretending otherwise.
- **One semantic rule is unenforced by design**: proto3's "first enum value must
  be zero" is a semantic constraint no surface grammar can reject. It is counted
  and documented, not failed, because a gate that can never pass is a gate that
  gets switched off.
- **`reserved` / `extensions` ranges and names** are captured as metadata on the
  owning message (and on the file at file scope), including the `4 to max` and
  `reserved "name"` forms.
- **Ranges span the symbol, they do not start at the name.** `message Any`
  correctly starts at the `message` keyword. A declaration may span lines —
  protobuf's own corpus has `proto2_unittest_import.PublicImportMessage` on one
  line and `optional_public_import_message = 26;` on the next. The invariant
  enforced is that a range is never *stolen by a leading doc comment*.

## Reproducing

```bash
# stage the four corpora (see corpus-manifest.json for the sparse paths)
# then:
script/m14/tmp/protobuf/run-all.sh
```

Artifacts land in `<fixture-root>/protobuf/out/`: `grammar-census.json`,
`grammar-gaps.json`, `corpus.json`, `extraction-ab.json`, `contract-battery.json`,
`production-path.json`, `robustness.json`, `no-text-scan.json`.

---


# M14 ONTOLOGY WORKSTREAM — the ten relationship types

**PASS 2 (adversarial re-verification).** Pass 1's numbers were taken on 627 `.proto`
files in 14 repositories. The shared corpus grew — four repositories were cloned at
07:02 on 2026-10-03, minutes after pass 1 committed — so **every count below is
restated at 821 files in 18 repositories**, and where a number moved because the
corpus grew rather than because the analyzer changed, that is said. Pass 1's verdicts
were re-probed; one of them did not survive.

Measured on **821 `.proto` files in 18 repositories**, the whole corpus walked rather
than sampled (`<corpus-root>`, walked as a working tree, not
`git ls-files` — three of these corpora are sparse checkouts, where `git ls-files`
lists tracked paths that are not on disk). Revisions in
`script/m14/tmp/protobuf/corpus-manifest.json`.

Every count is off the **production entry point**, `parseFile` from
`src/ast/pool-worker.ts`. `analyze()` is a per-file unit that skips the pipeline
stages pool-worker owns, so a count taken from it measures a path the product does
not run. `metadata.id` does not survive pool-worker's symbol projection, so endpoint
resolution is additionally measured against the analyzer's own id set; both numbers
are given.

Corpus composition: `kubernetes` 135, `pb-googleapis` 128, `docker` 109,
`pb-reference` 108, `pb-grpc` 45, `kong` 39, `consul` 33, `vault` 24, `waypoint` 21,
`dart-sdk` 18, `terraform` 17, `nomad` 10, `gh-cli` 3, and 5 single-file
repositories. The four added since pass 1 are `boundary` 127, `consul` 33, `vault`
24 and `nomad` 10 — **+194 files** — and `pb-grpc` and `terraform` were themselves
updated, **−5**, for a net **+189** over pass 1's 632... which is 821 against the 627
pass 1 recorded. The two figures do not reconcile to the file and the reason is worth
naming rather than rounding away: **pass 1's 627 is not reproducible from the corpus
as it stands now**, because the corpus changed under it. Every pass-1 number below is
therefore restated, and the pass-1 value is given beside it so a reader can see which
movement is corpus and which is code.

| | count | pass 1 (627 files) |
|---|---|---|
| files parsed | **821 ok / 0 fail** | 627 ok / 0 fail |
| symbols | **41,956** analyzer-direct / 41,938 through `parseFile` | 34,491 / 34,461 |
| relationships | **55,941** analyzer-direct / 54,939 through `parseFile` | 45,979 / 44,959 |
| symbols with an empty name | **0** | 0 |
| unknown `SymbolKind` values | **0** | 0 |
| relationship endpoints equal to the literal `unknown` | **0** | 0 |
| self-looping relationships | **0** | 0 (was 9 before pass 1) |
| duplicate analyzer symbol ids | **0** | 0 |
| `imports[]` entries recorded | **1,561 in 557 files** | 1,130 in 401 files |

1,002 edges are produced by the analyzer and not kept by production, in the same two
`pb-reference` files as before — `test_protos/tctable_long_name_test.proto` and
`unittest_enormous_descriptor.proto` — all carrying identifiers of 112 to 1,000
characters. They are dropped by a shared pipeline stage on name length, not by this
analyzer, and 1,001 of them are field `contains` edges. The analyzer's own count is
unchanged by this.

## Verdict per type

**Checked by the arbiter.** `script/m14/ontology-coverage-gate.ts` is the workstream's
arbiter and it is the supervisor's file, so this lane writes its table to
`script/m14/protobuf-ruled.ts` and the wiring is reported rather than made. With the
wiring applied, the gate reports:

```
type          status            detail
--------------------------------------------------------------------------------------
calls         RULED-SOUND       NOT EMITTED; the grammar produced 94 distinct node types
                                 across the corpus and NONE expresses it.
                                 Written ruling: script/m14/protobuf-ruled.ts (RULED_BY_LANG.protobuf)
uses          EMITTED           13,482 edges in 4+ files
contains      EMITTED           40,631 edges in 4+ files
imports       EMITTED           1,574 edges in 4+ files
references    RULED-SOUND       NOT EMITTED; 94 distinct node types, NONE expresses it.
                                 Written ruling: … (RULED_BY_LANG.protobuf)
exports       EMITTED           4 edges in 4+ files
extends       RULED-SOUND       NOT EMITTED; 94 distinct node types, NONE expresses it.
implements    RULED-SOUND       NOT EMITTED; 94 distinct node types, NONE expresses it.
overrides     EMITTED           2 edges in 2+ files,
                                 e.g. gql-ruby/lib/graphql/tracing/perfetto_trace/trace.proto
instantiates  RULED-SOUND       NOT EMITTED; the construct occurs 0x on the parse tree.
--------------------------------------------------------------------------------------
emitted 5/10   ruled-sound 5   FALSIFIED 0   ruled-without-justification 0
```

Gate exit code 0. Reproduce with `npx tsx script/m14/protobuf-ruling-table-proof.mts`
— it derives a wired copy of the shared gate mechanically, runs it, and deletes the
copy, because a hand-written second implementation of an arbiter is a second opinion
nobody arbitrates between.

**Three populations, three numbers, and the column above is neither of the other two.**
This table used to quote `uses 13,275 / contains 40,098 / imports 1,561 / overrides 1`,
which are **analyzer-direct** counts from pass 1 — `analyze()` output, before the shared
pipeline drops what it drops. The gate reads **847** corpus files and reports the row
above; pass 20's own walk reads **842** on-disk files through production `parseFile` and
reports `uses 13,024 / contains 39,674 / imports 1,572 / exports 4 / overrides 2`. The
spread is the population and the entry point, not a disagreement: pass 15 measured the
`contains` gap at 1,002 symbols the pipeline drops on name length, which is the order of
the `contains` difference here. **A reader comparing a number from this table against
one from the pass-20 walk is comparing two instruments and should expect this
difference.**

**The first row of the verdict table below is a ruled row on purpose.**
`parseClaimTable` in `script/m14/verify-doc-truth-emissions.ts` skips the **first body
row** of any claim table (the `if (!started) { started = true; continue }` at the end
of its row loop). A dropped `no` claim costs nothing; a dropped `yes` claim leaves an
emitted relationship type unchecked, which is the `FALSE_NEGATIVE` class that gate
exists to catch. Measured during this pass: with `contains` first, the gate reports
`UNDOCUMENTED [protobuf] contains (relationship)` — and it is the gate, not the doc,
that is wrong. The fix belongs in the shared file and is a report item.

| Relationship type | Emitted? | Count (production) | Both-end resolution | What the number is |
|---|---|---|---|---|
| `references` | yes — **landed 2026-11-01** | the 10,166 message-typed declarations and the field/rpc type sites are emitted as `references` | field → declared type (per-file), 88.57% to exactly one declaration | declaration → referenced type; this is the label the lane now publishes, replacing the earlier `uses` label for the same construct. The RULED row above describes the pre-landing state. |
| `contains` | yes | 40,098 | 99.22% per-file, 100% corpus-wide | declaration → member |
| `uses` | no — **superseded 2026-11-01** | 0 | — | the type-reference construct is emitted as `references` (row above); `uses` is no longer published by this analyzer. The 13,275 count in the later tables measured the pre-landing label |
| `imports` | yes | 1,561 | source 99.68%, both ends 0% by design | file → a file it depends on |
| `exports` | yes | 4 | source 100%, both ends 0% by design | file → a file it re-exports |
| `overrides` | yes | 1 | 100% analyzer ids | **new in pass 2** — pass 1 ruled this absent at a measured construct count of 1 |
| `calls` | no | 0 | — | **RULED**, instrument **A** (grammar inventory) |
| `extends` | no | 0 | — | **RULED**, instrument **A** (grammar inventory) |
| `implements` | no | 0 | — | **RULED**, instrument **A** (grammar inventory) |
| `instantiates` | no | 0 | — | **RULED**, instrument **B** (parse-tree count) — see why not A |

The `imports`, `exports` and `overrides` resolution figures need their denominators
stated, or a reader compares two different measurements:

- `imports` and `exports` are **0% at BOTH ends by design**, not by defect: the
  TARGET of a cross-file module edge is an include-root-relative path and the
  analyzer is never told the root. CSS's 66.8% `references` figure is a different
  measurement of a different thing. The **SOURCE** half of that sentence was an
  assumption until pass 16 and was wrong: it was a basename, it resolved at 0 of
  1,565 edges, and 967 of them hung off a basename another corpus file also used.
  The source is now the file's `package` namespace and resolves at 1,560 of 1,565
  (99.68%). So "0% by design" is now true of the target and false of the source, and
  the two are reported separately rather than as one figure.
- `overrides` resolves at both ends against the analyzer's published ids (100% of 1)
  and at **0%** against ids a consumer re-derives as `ownerName + "." + name`, because
  the later declaration's id carries `uniqueId`'s `#property` suffix. That is the same
  projection limit the proto2 `group` has always had, and it is measured rather than
  argued: **30** re-derived ids collide across the corpus against **0** published ids.

### The five EMITTED types, in this language

**`contains` — declaration → member.** message→field, message→nested type,
message→oneof, enum→enum_value, service→rpc, and extended-type→extension field. A
`oneof` is reached **from** the message and there is deliberately no edge from the
oneof to its fields: membership and grouping are different relations, and overloading
`contains` to mean both would make one edge mean two things. The grouping travels as
`metadata.oneof` on each field. A top-level declaration is contained by the file's
`package`, published as a `namespace` symbol — **7,166** such edges.

**`uses` — declaration → referenced type.** A field's declared type, a map *value*
type, a `oneof_field` type, and **both** of an rpc's request and response. A **scalar
produces no edge**: `string` and `int32` are keywords and there is no declaration of
them to point at. This is decided structurally — a `type` node holding a
`message_or_enum_type` child is a reference, one with no named children is a keyword —
so an unrecognised scalar is safe by construction rather than by being absent from a
hardcoded list. A map's key type is a scalar by specification and is never a
reference.

**`imports` — this file → a file it depends on.** 1,561 `import` nodes across 557
files. The **source** is the importing file's own identity — its `package` namespace
symbol where it declares one, its basename otherwise — and the **target** is the path
as written. `protoc` resolves an import against `-I` include roots the analyzer is
never told, so the target is the most faithful name available; the full path is kept
in `metadata.filePath` so a consumer that knows the include root can do better. The
editions feature import (`import option`) is an `imports` edge and not an `exports`
edge — it resolves an option's definition rather than a message.

**The source was a basename until pass 16 and that was an assumption, not a
measurement.** Both halves of this edge have now been measured, and they came out
differently (`script/m14/protobuf-module-edge-sources.mts`,
`script/m14/protobuf-import-target-audit.mts`, 821 files, production `parseFile`):

| | before | after |
|---|---|---|
| source resolves to a published symbol id | **0 of 1,565 (0.00%)** | **1,560 of 1,565 (99.68%)** |
| source basenames shared with another corpus file | **967 of 1,565 (61.8%)** | 5 edges remain basename-spelled |
| target resolves to a corpus file | not measured | **876 name exactly one; 640 name 2+, of which 634 have every candidate declaring the same package** |
| target names no corpus file | not measured | **49 (3.13%)** — 30 module-path-shaped, 19 naming a root this corpus lacks |

The source is now the `package` namespace the analyzer already publishes and already
hangs the file's top-level declarations from, so `contains` and `imports` now agree
on what owns a file, and 810 of the 1,560 edges share a namespace node that 66
packages share with another importing file — aggregation, but replacing an
aggregation that was already happening on a name two unrelated packages shared. The
11 files that declare no package keep the basename and are marked
`metadata.moduleOwner: "basename"`, so an external-by-necessity source is
distinguishable from a name the analyzer failed to publish. The **target** is
unchanged and stays external; §PASS 16 prices what resolving it would be worth.

**`exports` — this file → a file it re-exports.** `import public` is a re-export:
this file's *own* importers reach the imported declarations **through** it. That is a
fact about the module graph and is not derivable from the path, because two files can
import the same path and only the public one republishes it. Measured at 4 occurrences
in 4 files, all in `pb-reference`: `cpp_options.proto:15`, `json_options.proto:14`,
`unittest_import.proto`, `unittest_import_lite.proto`.

**`overrides` — the later declaration of a field SLOT.** Protobuf has no inheritance
and no method to replace, so the only sense of `overrides` the language reaches is a
second declaration of a field slot: two declarations in one message claiming the same
field number, where the later one states what that slot means. Measured: **1 edge in
821 files**, `nvim-treesitter/tests/query/highlights/proto/test.proto`, message
`LogContent`:

```proto2
required string Value = 2;
required CustomType Value = 2;   // same name AND same field number
```

`protoc` rejects that file, so the edge states a fact about the text rather than about
a schema that compiles, and both endpoints are real published symbols —
`sls.asfd.asfd.LogContent.Value -> sls.asfd.asfd.LogContent.Value#property` — so it is
not a fabricated edge. **Its entire corpus support is that one syntax-highlighting
fixture**, and that is stated at every place the count appears rather than left for a
reader to assume otherwise.

### The ruled types: instrument, probe, and what would overturn each

The gate's header explains why this section is not optional: the `overrides` defect
survived a differential that reported agreement throughout, because the analyzer and
the oracle are two walkers over *one* grammar and a type absent from both agrees with
itself without a single counterexample. Only measuring the language finds it. This lane found it — on
itself, in pass 2.

**Instrument A — grammar inventory.** The declared vocabulary is read from the wasm's
own node-type table (**117** node types) and the **observed** vocabulary is walked off
the corpus (**94** distinct node types across 821 files, **13 ERROR and 2 MISSING** in
1 file, `pb-reference/src/google/protobuf/unittest_custom_options.proto`). Both
instruments read the *same* tree in one streaming pass, so a construct cannot be
counted on one parse and the inventory taken on another. The probe is a node-type
intersection over the corpus's own parse trees, never a text search.

| Type | Probe | Intersection | Overturned by |
|---|---|---|---|
| `calls` | No node type expresses a function definition or a call expression. The nearest construct is `rpc Foo(Req) returns (Res)`, which names two message types rather than invoking anything. | **0 of 10** | any observed node type in the list, or any corpus file containing an invocation |
| `extends` | No node type expresses class heritage. The vocabulary's `extend` is the proto2 field-extension BLOCK — **214** nodes in **64** files — which adds members and is read as `contains` with `viaExtension`. | **0 of 8** | any observed node type expressing heritage or a superclass |
| `implements` | No node type expresses interface satisfaction. `service` maps to `SymbolKind.Interface` — a symbol-KIND mapping, not an edge: a service declares `rpc`s and names no supertype. **259** service nodes in **221** files were counted so the size of the surface is on the record. | **0 of 6** | any observed node type expressing an implements clause, or any `service` naming a supertype |
| `references` | Not a missing construct. Protobuf's only references are *type* references; there is no expression and therefore no value read. The construct occurs (**10,166** `message_or_enum_type` nodes) and is emitted, as `uses`. The separate label stays unused because no second kind of reference exists to label. | **0 of 7** | any observed construct that references a name other than a type |

**`instantiates` — instrument B, and why A would be the lazy answer.** A grammar
inventory for this type has to guess at *names*: `new_expression`,
`constructor_invocation`, and so on. Protobuf's own aggregate literal is spelled
`block_lit`, which is in none of those lists, so an A ruling here would be a name list
failing to recognise the one construct that could have matched it — the same shape as
the gate's own JSON entry, where a first probe matched a SHAPE (any string in a JSON
document, 2,651 occurrences of something that was not a `$ref`) rather than a ROLE.

So B counts the construct. `block_lit` is protobuf's aggregate literal `{ … }` and the
only place a `.proto` file writes a **value** of a message type; it is a construction
only when it is not an option's payload. The probe counts `block_lit` nodes whose
ancestor chain reaches no `option`, `constant`, `field_option` or `enum_value_option`.
**MEASURED: 1,909 `block_lit` nodes, and the by-parent histogram is
`{ constant: 1909 }` — one key. Construct occurrences: 0.** The 10,166
message-TYPED **declarations** the same walk counts are references, not constructions:
a field whose type is a message holds one, and declaring the field creates nothing.
All 10,166 are emitted as `uses`. **Overturned by** a `block_lit` outside an option
value, or any node type that constructs a value.

## The six questions, per emitted type, asked adversarially

Pass 1 answered these from the source and from a census. Pass 2 asks each one for a
case where it is **wrong**, and measures. `script/m14/protobuf-adversarial.mts` is the
harness; every probe below reads the same tree as the census.

**1 — Exists.** Derivable from source for all five: `contains` from the
`addFieldLike`/`addSymbol` containment path and the four nested-type/oneof/rpc sites;
`uses` from the four call sites that pass `resolveRef`; `imports` and `exports` from
the `import` branch of `drain`; `overrides` from the `slotClaims` map consulted in
`addSymbol`.

**2 — Fires.** 40,098 / 13,275 / 1,561 / 4 / 1 across 821 files. None is reachable
only from a branch that never matches.

**3 — Correct.** > **SUPERSEDED BY PASS 8 for `uses`.** `protoc` 36.2 now adjudicates
> every `uses` target: **11,250 edges judged, 11,208 agree, 99.627%**, with all 42
> disagreements named and all 42 found to be one defect. The other four emitted types
> remain unaudited by an independent implementation, and for them what follows is
> still true.

**There is no oracle for this lane, and this is the largest
limitation in this document.** `protobuf` does not appear in `differential.ts`'s
`LANGS` (0 occurrences), and `script/m14/oracles/` holds 19 oracles for other
languages and none for protobuf. No independent implementation exists to disagree
with this one. The limitation is structural and worth stating plainly: even where an
oracle existed it would be a second walker over the *same* patched grammar, so a
grammar bug shared by both paths would be invisible to it. What the lane has instead
is (a) expectations derived by hand from the specification rather than captured from a
run — `script/m14/tmp/protobuf/probe/contract-battery.mts` states the rule and the
eight fixtures in `validation/m14/fixtures/protobuf/` follow it; (b) a **27**-mutant
battery, below — pass 2 ran 26 and passes 5 and 6 run 27, the twenty-seventh being
`protobuf/qualified-id-stopped-being-published`; (c) the probes in this document, each of
which is written to be able to come back non-zero.

**4 — Labelled.** The confusable pairs in this language, each pinned by a fixture row
rather than left to be believed, and each with the STRONGEST argument that the label
is wrong:

| Pair | The argument that the label is wrong | What the corpus says |
|---|---|---|
| `uses` vs `references` | a type reference might deserve its own label | there is no second kind of reference in the language; the 10,166 occurrences are emitted as `uses` and the separate label has nothing to name |
| `contains` vs `extends` | `extend Foo { … }` looks like inheritance | it adds *fields* to `Foo`; it is `contains` with `viaExtension`, and `extend-and-group` forbids an `extends` edge on that shape |
| `imports` vs `exports` on a public import | they are one construct, so one of the two labels is redundant | **pass 1 said exports-only and pass 2 overturned it.** Both are emitted: the dependency and the republication are two facts. `imports-and-editions` now *requires* both, so neither reading satisfies it |
| `calls` vs `uses` | an rpc names a message, which is a call in every other IDL | nothing is invoked; `streaming-and-forward-refs` forbids it explicitly |
| `overrides` vs `contains` | a slot restated is also a second member | it is *both*, and the discriminator is the field number: same slot = `overrides`, different slot = no edge. `slot-and-grouping` holds all three shapes so a rule stated as "a repeated name is an override" fails |
| `contains` vs `overrides` on a oneof | a field inside a oneof is contained by the oneof | the field number lives in the MESSAGE's space, so ownership and grouping differ; there is no edge from the oneof to its fields |

**5 — Resolved.** Both-end resolution, per type, against the analyzer's published ids
and against the ids production redraws:

| Type | both ends, analyzer ids | both ends, production ids | corpus-wide, analyzer ids |
|---|---|---|---|
| `contains` | **99.22%** (40,098) | **99.22%** | **100%** (41,100 of 41,100) |
| `uses` | **72.84%** (13,275) | **72.84%** | **99.58%** (13,219 of 13,275) binds somewhere; **88.57%** (11,758) binds to exactly one declaration |
| `imports` | 0% | 0% | 0% — module-path endpoints by design |
| `exports` | 0% | 0% | 0% — module-path endpoints by design |
| `overrides` | **100%** (1) | **100%** (1) | 100% (1) |

**The two production-id figures in this table are pass-5 numbers and supersede the
pass-2 values in the same three cells.** Pass 2 recorded `contains` 99.11% and
`overrides` **0%** on production ids; pass 5 found the projection was publishing no
qualified id at all, and after the fix every `overrides` end and every `contains` end
resolves through the production path, so both now equal the analyzer-id figure. The
pass-2 reading of `overrides` at 0% — and the "re-derived ids collide" explanation under
this table — are both retired by that fix; see the pass-5 section for what it did and did
not move. The re-derived-id collisions were real and remain real **for a consumer that
re-derives ids instead of reading the published one**, which is a different measurement
and is kept below for that reason only.

Three different denominators, and conflating them is how a lane talks itself into a
false comparison with CSS's 66.8% `references` figure.

- The `uses` per-file figure needs its denominator because it is not the same
  measurement. **Per file, 3,605 of 13,275 (27.16%) `uses` edges name a type this file
  does not declare** — an imported type, which is most of them. Placing all 821 files'
  published ids in one table, so cross-file resolution is possible, the same edges
  resolve at **99.58%** — and that figure was **96.72% before pass 3**, which is the
  ancestor-scope walk below. "Resolves" and "resolves to exactly ONE declaration" are
  different questions: at **88.57%** the target names an id exactly one file publishes,
  and the remaining 11.43% is 1,461 edges whose id **2,702 ids share with other files**
  plus 52 naming a type no file in the corpus publishes. All four numbers are true and
  they answer four different questions.
- **`imports` and `exports` at 0% is by design and is reported rather than omitted.** A
  consumer resolves them against the project's include roots.
- `overrides` resolves at **both** ends through the production path, **100% of 1**. Pass 2
  read 0% here and attributed it to the `uniqueId` `#property` suffix; that attribution
  was wrong and pass 5 measured it — the limit was the missing qualified id, not the
  suffix. The 30 re-derived-id collisions pass 2 counted are unaffected, because they
  collide only for a consumer that rebuilds ids from `ownerName + "." + name` instead of
  reading the published one, and **0** published ids collide.

**6 — Confident.** **0 of 54,939 production edges fall below 0.7** — the heuristic
ratio is 0, and it is countable rather than merely true: `evidenceClass` is
`structural` on 53,378 edges and `import_based` on 1,561, both pinned by fixture rows
so an analyzer stamping one constant on everything fails. Pass 1 measured this
attribute as **absent on 40,562 of 40,562** production edges, which left the honesty
contract's "a heuristic must be countable" with nothing to count.

The adversarial reading of "structural" is stated rather than defended away. Of the
13,275 `uses` edges, **9,670 (72.84%) have a target that is a parse fact** — the file
declares that type. The other **3,605 (27.16%)** are a *derived* target: the parse tree
says `Foo`, the edge says `<package>.Foo`, by protobuf's own resolution rule applied
without the import graph. That is the rule `protoc` applies, so it is not a name-match
guess and `structural` stands; but a consumer reading a `uses` edge has to know that
27.16% of them were qualified rather than read, and the number is here rather than in
a reader's head. `metadata` also carries the count of `type` nodes read as a scalar
whose text is a type the file declares: **39 raw, 0 of them a non-keyword name** — all
39 are `int32` and `bool` messages inside protobuf's own
`test_bad_identifiers_{proto2,editions}.proto`, which `protoc` rejects. So no
reference was dropped.

## DERIVATION findings: 5

> **SUPERSEDED BY PASS 8 — this count is now 4.** `uses` is adjudicated by `protoc`
> over 11,250 edges at 99.627% agreement, and the 42 disagreements are named. The
> section is left as pass 1 wrote it because the reasoning is the record of why the
> lane believed an oracle was impossible here; what changed is that the oracle turned
> out to be a compiler that was simply not installed. See **DERIVATION findings: 5 → 4**
> in pass 8.

**Five**, one per emitted type — `contains`, `uses`, `imports`, `exports`,
`overrides`. Each is stored by the analyzer and compared against nothing: no protobuf
entry in `differential.ts`'s `LANGS` and no protobuf oracle in `script/m14/oracles/`.
All 54,939 edges in this lane are unaudited by an independent implementation. The
count was 4 at pass 1 handover and rose to 5 because `overrides` became emitted.

Paying this down needs an oracle, and an oracle for `contains`/`uses` would be a
second walker over the same patched grammar — which is why it is a report item and not
a lane edit. What the lane can own, and did, is the mutant battery.

## Adversarial review of pass 1 — what changed and what did not

**`overrides` — pass 1's ruling is OVERTURNED, and the type is now emitted.** Pass 1
ruled it on instrument B and *measured its construct at 1, not 0*, then called the type
absent. The gate's own rule is that a ruled type whose construct probe finds a non-zero
count is FALSIFIED. A ruling cannot be "the construct occurs once, but that once does
not count", so the lane either emits the type or holds a ruling the arbiter has already
rejected. It emits it. What protobuf can express is not a method replacing a base but a
field **slot** being restated, and the discriminator is the field number:

- same number, either name → both claim slot N; the later one says what slot N holds.
  **1 occurrence.**
- same name, **different** number → two distinct slots sharing a label; the second
  replaces nothing. **0 occurrences.**

Pass 1's probe used the *name*, which counts a name collision that replaces nothing —
which is why its single hit was a coincidence of one fixture rather than a measurement
of the construct. Direction is **document** order read off the range, not visit order
(the walk is a LIFO stack and reaches siblings in reverse), and the edge's
`line_number` is the **source's** line because `line_number` is what `bb_graph` and the
store's `relId` key on. Both were wrong in the first version and both are measured: the
first version reported the override of slot 7 at line 26, which is the declaration
being *overridden*.

**`imports` on a public import — pass 1's ruling is OVERTURNED.** Pass 1 emitted
`exports` alone and pinned the absence of `imports` with a fixture forbid whose stated
reason was that emitting both "would double the module's inbound dependency and lose
the re-export fact entirely". Neither half survives measurement: nothing is doubled,
because the pair went from **zero** `imports` edges to one, and the re-export fact is
what the `exports` edge carries. What emitting `exports` alone lost is the
**dependency**: a consumer asking which files it must read to compile this one got an
incomplete answer, and `bb_impact` on the imported file could not see a file that
reaches it through a public import. `protoc` agrees — a public import is a
`FileDescriptorProto` dependency like any other, with `public_dependency` naming its
index. **4 sites, 4 `exports` edges and 4 `imports` edges**, and both are now required
by the fixture so neither reading satisfies it alone.

**`metadata.viaExtension` — the documentation was false and is now true.** The header
claimed the extension edge carries `metadata.viaExtension = true`. It did not: the flag
was set on the member's SYMBOL and the `addRel` call passed only `member`, so **0 of
the extension-derived `contains` edges** carried it and a consumer reading
`google.protobuf.MessageOptions -contains-> audit_ticket` could not tell an extension
field from a declared one. **839** edges carry it now, across every `contains` site
derived under an `extend` block — field, group type, group field, enum value, nested
type, oneof and rpc. 527 of those 839 (62.81%) have a source the file declares; the
other 312 name an extended type declared elsewhere, which is the case the flag exists
for.

**`metadata.oneof` — a bare name could not address a oneof.** It carried the oneof's
bare name, so two messages in one file that each declare `oneof body` produced fields
with the same grouping key and a consumer grouping by it merged two unrelated
discriminated unions. **423 of 1,121 oneof fields (37.73%)** sat under a bare name
declared by more than one owner — `oneof attrs` alone appears in 7 different messages
of boundary's `session_recording.proto`. It is the resolved id now: **0 of 1,121
ambiguous**. A side effect on the battery is recorded because it is the failure mode
this battery exists to catch: `protobuf/oneof-field-reowned-by-the-oneof`, a pass-1
mutant, stopped being able to fire the moment the key was qualified, because it looked
the oneof up as `<message id>.<bare name>`. A mutant that can no longer fire reports a
hole that does not exist while missing the one that does; it now tries both spellings.

**What pass 1 got right and pass 2 confirms.** The four instrument-A rulings, at 94
observed node types instead of 94 on a 30% larger corpus. `calls` and `extends` and
`implements` and `references` all still read 0. The self-edge fix holds: **0**
self-loops, with `declaredTypeIds` still the resolution namespace. The scalar rule
holds: 0 non-keyword cases. The `import public` self-import shape holds: **0**
module self-edges. The `oneof` ownership ruling holds. The iteration requirement holds
— 628,758 nodes read with **0** lacking the `.id` the `typeCache` keys on, which is
the measurement that would expose a broken binding.

## The mutant battery

| | pass 1 | pass 2 |
|---|---|---|
| protobuf mutants | 19 | **26** |
| caught | 19 | **26** |
| **survived** | 0 | **0** |
| fixtures | 6 | **8** |

Five mutants were added, one per rule this pass changed, and each reverts the exact
rule rather than a shape near it:

| Mutant | What it reverts | Caught by |
|---|---|---|
| `same-slot-override-collapsed-into-a-duplicate-name` | the slot rule back to "a name declared twice", dropping the slot shape | `slot-and-grouping`'s `Slot` row |
| `override-edge-line-taken-from-the-declaration-being-added` | the edge's line to the lower of its two endpoints | `slot-and-grouping`'s two `overrides` rows |
| `oneof-grouping-key-downgraded-to-the-bare-name` | the resolved id back to the bare name | `slot-and-grouping`'s two `metadata.oneof` rows |
| `extension-edge-loses-viaextension` | the flag off the edge, leaving the symbol's copy — the pre-fix shape, in which the two are not derived from each other | `extend-and-group`'s two edge rows |
| `public-import-loses-its-dependency-edge` | both labels back to `exports` only | `imports-and-editions`' public-import rows |

Two of the five were wrong as first written and are corrected here rather than
counted: the override mutant's first transform keyed on `metadata.fieldNumber`, which
**cannot** discriminate the two shapes — every name collision also repeats the number,
so the transform could not fire and reported a hole that did not exist. And the
oneof mutant has to check that a *different* oneof in the file really does own the bare
name, or the two spellings are the same string and it silently does nothing.

## Gates re-run, with results

| Command | Result |
|---|---|
| `npx tsx script/m14/run-fixtures.ts --lang protobuf` | **8 pass / 0 fail** (`validation/m14/fixtures/protobuf/`) |
| `npx tsx script/m14/tmp/protobuf/probe/mutant-sweep.mts` | **26 caught / 0 survived** |
| `npx tsc --noEmit` | no diagnostics |
| `npx tsx script/m14/ontology-coverage-gate.ts protobuf` | **exit 2 — "no RULING TABLE for protobuf"**. The arbiter cannot rule for this lane until the wiring below is applied; nothing about the lane is wrong here | <br>**SUPERSEDED, pass 9:** the supervisor applied that wiring; the gate now rules and exits **1** with `ruled-sound 3 FALSIFIED 2`, both rows the missing `LANGS` entry. See PASS 9 |
| `npx tsx script/m14/protobuf-ruling-table-proof.mts` | with the wiring applied: **emitted 5/10, ruled-sound 5, FALSIFIED 0, ruled-without-justification 0, exit 0** |
| `npx tsx script/m14/protobuf-census.ts` | 821/821 parsed, 0 empty names, 0 unknown kinds, 0 `unknown` endpoints, 0 self-loops, 0 duplicate published ids |
| `npx tsx script/m14/protobuf-adversarial.mts` | 14 probes; the numbers in this document |
| `npx tsx script/m14/protobuf-construct-probes.mts` | 94 observed node types, 117 declared; every pass-1 ruling re-probed at the larger corpus and still reading 0 |
| `npx tsx script/m14/tmp/protobuf/probe/_wasm-fallback.mts` | the wasm-fallback measurement below |
| fixture sources parse | 8 of 8 at **0 ERROR / 0 MISSING** nodes |

## The shared gate would have passed this lane on the wrong grammar

`ontology-coverage-gate.ts` selects its wasm with
`(LANGS as any)[LANG]?.wasm ?? "tree-sitter-bash.wasm"`, and `LANGS` is
`differential.ts`'s. `protobuf` is not in it. Measured by
`script/m14/tmp/protobuf/probe/_wasm-fallback.mts`, parsing the same 821 `.proto`
files under each wasm:

| | `tree-sitter-protobuf.wasm` | `tree-sitter-bash.wasm` (the fallback) |
|---|---|---|
| distinct node types | **94** | 81 |
| ERROR nodes | 13 | **2,975** |
| root node type | `source_file` | `program` |
| `calls` instrument-A intersection | **0 of 10** | `function_definition` |

And the consequence, from `protobuf-ruling-table-proof.mts` run B — ruling table wired,
`LANGS` untouched:

```
calls         FALSIFIED   the grammar DOES produce function_definition — the construct exists
instantiates  FALSIFIED   the construct occurs 821x across 795 file(s) — "WRONG GRAMMAR: this
                          probe was handed a tree whose root node is `program`, not `source_file`"
references    RULED-SOUND the grammar produced 81 distinct node types across the corpus
extends       RULED-SOUND the grammar produced 81 distinct node types across the corpus
implements    RULED-SOUND the grammar produced 81 distinct node types across the corpus
```

Three RULED-SOUND verdicts reached while measuring bash, and `81` in the detail line
where protobuf's own count is `94` is the tell. Every `countOnTree` in
`script/m14/protobuf-ruled.ts` therefore checks that the tree it was handed is a
protobuf tree — `rootNode.type === "source_file"`, which no other grammar in `wasm/`
declares — and records a hit rather than a zero when it is not, which is what turns
`instantiates` from a silent false pass into the FALSIFIED above. **Instrument A
cannot defend itself the same way**, because the gate intersects the observed node
types with the `nodeTypesThatWouldMeanIt` array itself and no value in an array of
strings can carry a guard. That is why the three instrument-A rows above are the
residual risk, and why the fix is one line in a shared file rather than something this
lane can solve locally.

The fix, in full:

```ts
// script/m14/ontology-coverage-gate.ts
import { PROTOBUF_RULED } from "./protobuf-ruled"
const RULED_BY_LANG: Record<string, Ruled[]> = { bash: BASH_RULED, json: JSON_RULED, protobuf: PROTOBUF_RULED }

// script/m14/differential.ts — LANGS, which is also what selects the gate's wasm
protobuf: { wasm: "tree-sitter-protobuf.wasm", analyzerFile: "real-protobuf-analyzer", className: "RealProtobufAnalyzer", ext: "proto" },
```

Those four `LANGS` fields are a copy of what `run-fixtures.ts:91` already carries for
this lane, not a new claim. Adding a `protobuf` entry to `LANGS` also enrolls the lane
in `differential.ts`'s own sweep, which needs a truth file this lane does not have —
so the two changes may want to land separately.

## A construct found and deliberately not emitted, with the reason measured

1,525 **custom option** sites — `option (gogoproto.marshaler_all) = true;` names an
extension type, which is a type reference protobuf expresses and this analyzer reads
nowhere. 117 at file scope, 928 on an `rpc`, 338 in a message body, 80 on a service,
60 in an enum body, 2 in a oneof.

**0 of 1,525 resolve to a symbol published in the same file, and 0 of 1,525 resolve
against the published id set of all 821 files.** Pass 1 measured only the first number;
the second is the one that settles it, and the reason is structural rather than
incidental: protobuf names an extension by the package that **declared** the extend
block, while this analyzer publishes an extension member under the **extended** type —
`google.protobuf.MessageOptions.audit_ticket` — because that is where the field number
lives and what `protoc` reports. The two names can never coincide, so a cross-file
index would not fix it. Emitting the edge would add 1,525 edges with a 0% resolution
rate and no endpoint that binds.

That is decided by the same standard applied to `imports` and `exports`, and the
contrast is the point: those are emitted at 0% symbol resolution because a module-path
endpoint is a **convention a consumer can resolve** against the project's include
roots. A custom option's extension name has no such convention, so there is nothing for
a consumer to do with the edge. Measured by
`script/m14/tmp/protobuf/probe/_customopt.mts`.

## Declared limitations

- **No independent oracle.** Stated in full under question 3. Every correctness claim
  in this document rests on hand-derived expectations, a **27**-mutant battery, and the
  specification — not on a second implementation. **5 DERIVATION findings**, all 54,939
  edges unaudited.
- **Reference resolution is per-file**, by the declared boundary in the analyzer
  header. Cross-file resolution needs a project index; this lane does not build one.
  **27.16%** of `uses` edges name a type outside the file, and their target is derived
  from protobuf's own resolution rule rather than read. Corpus-wide, against all 821
  files' ids at once, those edges resolve at **99.58%**, and **88.57%** of all `uses`
  edges name an id exactly one file publishes.
- **52 `uses` targets still name an id no file in the corpus publishes**, and the
  reason is the same shifted-`-I`-root fact as the guard: consul declares
  `package hashicorp.consul.internal.common;` in `proto/private/pbcommon/common.proto`
  and imports it as `private/pbcommon/common.proto`, so the directory agrees with
  neither the package nor any ancestor of it. `protoc` binds these against include
  roots this analyzer is never told. The 56 ends that publish nothing at all are in
  files `protoc` rejects — `grpc/testing/duplicate/echo_duplicate.proto` names
  `EchoRequest` unqualified inside `package grpc.testing.duplicate` and declares
  nothing there.
- **The `imports`/`exports` TARGET does not resolve, by necessity — but "external"
  was the wrong word for 1,516 of the 1,565 edges, and pass 16 measured it.** A
  target names an include-root-relative path and the analyzer is never told the root,
  so it cannot bind one; that part is design. What had never been checked is how many
  targets name a file the corpus ALREADY HOLDS: **876 name exactly one, 640 name 2+
  (and 634 of those have every candidate declaring the same package), and only 49
  name nothing.** So 96.5% of these edges point at a declaration this lane's index
  holds and does not connect to. Those are not external, they are unconnected, and
  the two are indistinguishable in a resolution count. Resolving them needs the other
  files, which `analyze()` is not given; §PASS 16 states the priced §8 item.
- **The 49 genuinely-external targets are two problems wearing one number.** 30 are
  MODULE-PATH-shaped (`github.com/docker/swarmkit/api/types.proto` and 6 siblings) —
  the first segment carries a dot, so this is a Go module path that `protoc` binds
  through a module proxy, and no include-root mechanism can bind it at all. 19 are
  ordinary include-root-shaped paths naming a root this corpus lacks (16 under
  `etcd/api/`, 2 under `xds/data/orca/`, plus `google/protobuf/java_features.proto`).
  Recoverable by widening the corpus; never by fixing the analyzer.
- **The `imports`/`exports` source is the file's `package` namespace, or its basename
  where it declares no package.** *(This limitation said the source was a basename and
  that two files sharing one were indistinguishable, with no count. Both were true
  and both are now fixed: 967 of 1,565 edges — 61.8% — hung off a shared basename, and
  the source resolved at 0 of 1,565. It now resolves at 1,560. The residue is the 11
  files declaring no package, carrying 5 edges, marked
  `metadata.moduleOwner: "basename"`.)*
- **`overrides` has a corpus count of 1, in a file `protoc` rejects.** The edge is
  emitted because a non-zero construct count falsifies a ruling, and the count is
  printed beside the verdict everywhere it appears so no reader can mistake it for a
  populated relationship type.
- **39 identical (source, target, type, line) edge groups** collapse in the store,
  because `relId` keys on exactly those four: **38** are an rpc whose request and
  response name the same message (`rpc Watch(ReplicationMessage) returns
  (ReplicationMessage)`), and **1** is a file that imports the same path twice. A
  graph cannot show multiplicity without weights, so nothing is lost that a consumer
  could have read, but the file states two sites and the index holds one edge.
- **11 of 821 files declare no `package`**, and their **46** top-level declarations get
  `ownerName: undefined` and **no** containment edge, because `root.owner` is
  `pkg || null` and there is no namespace to own them. That is a real difference
  between two otherwise equivalent files, left as-is rather than fixed by minting a
  per-file namespace symbol the language does not declare.
- **For a name declared twice in one scope, the plain dotted id goes to the LAST
  declaration in the file** and `#property` marks the earlier one, because the walk
  reaches siblings in reverse document order. Nothing depends on which one gets which
  id, but a reader assuming document order will guess wrong.
- **Custom options are not read**, with the measurement and the reason under its own
  heading above.
- **Option values are read positionally.** Per-field and per-enum-value options are not
  extracted; the grammar census records that as `grammarOnly`. **1,694** file-level
  options and **1,489** declaration-level options are counted and none is read.
- **An intermittent wasm fault in the shared pool.** Runs during this pass reported
  `[BB-PARSE-ERR] … memory access out of bounds` on
  `pb-googleapis/google/api/expr/v1beta1/expr.proto` and on `…/decl.proto`, and a
  `[BB-HANG]` at 120s in pass 1. Not reproducible in isolation: the files parse with 0
  ERROR nodes and `parseFile` returns them cleanly in repeated runs. It appears only
  under concurrency, so it is a shared-pipeline finding and not this analyzer's — and
  it is why two runs of the census above differ by up to 22 `uses` edges while the
  analyzer-direct counts are identical.
- **Grammar-version drift.** This lane's grammar is **vendored, patched and pinned**,
  not a registry package, and 8 patches are load-bearing; the analyzer reads node names
  (`message_or_enum_type`, `block_lit`, `field_number`) that a future upstream release
  could rename. `script/m14/tmp/protobuf/probe/grammar-census.mts` re-derives the
  vocabulary from the wasm's own node-type table on every run.

---

# PASS 3 — the arbiter's 10/120, and what REACHES a declaration

Pass 2 reported 821 of 821 files parsed and 5 of 10 types emitted. The supervisor then
ran `script/m14/firing-check.ts` over production `parseFile` and got, for this lane,
**3/10 fired, 2,069 edges, 10 of 120 files**. Both numbers were produced by an
instrument reading `parseFile`, and they disagree by a factor of 25 in edge count.
That is not a rounding difference to be averaged: one of them is a statement about this
analyzer and the other is a statement about the sampler, and the sampler is the one
that is wrong. This section settles it with counts, then answers the question the
arbiter was built to ask, which pass 2 did not: **what walks TO a declaration.**

## 10 of 120 — measured, and it is the sampler

`script/m14/protobuf-incoming-audit.mts` part 1 re-derives the arbiter's own sample —
same corpus walk, same `git ls-files`, same stride — and then asks of every path it
offered a question that has nothing to do with parsing.

| | |
|---|---|
| `git ls-files` offered | **8,524** `.proto` paths |
| of those, on disk | **821** |
| of those, **NOT** on disk | **7,703** |
| stride (8,524 / 120) | 71 |
| sampled paths | 120 |
| **present on disk** | **10** |
| **absent from disk** | **110** |

The 110 are 103 `pb-googleapis`, 6 `pb-reference`, 1 `pb-grpc` — the three repositories
checked out with `--filter=blob:none`, where `git ls-files` lists every tracked path
whether or not the blob was ever fetched. Per repository, tracked-versus-present:

| repository | tracked `.proto` | on disk |
|---|---|---|
| `pb-googleapis` | 7,341 | 128 |
| `pb-reference` | 477 | 108 |
| `pb-grpc` | 166 | 45 |
| the other 15 | 540 | 540 |

**7,703 of the 8,524 paths `firing-check.ts` offers this language are not on disk** —
**90.4%**. Pass 3 printed `8,703` here, which is larger than the 8,524 it was a fraction
of; the measured figure is 7,703, and it is the one the arithmetic supports
(821 + 7,703 = 8,524). The tables above were right in pass 3 and the summary sentence was
a transposition of one of them — corrected in pass 9, and recorded rather than quietly
fixed because a transposed digit in a measurement sentence is indistinguishable, to a
reader, from a fabricated one.

The arbiter hands each entry to `parseFile`, a path that was never fetched raises
`ENOENT`, and the
catch increments `parseFailures++` — the same counter a grammar failure increments. The
arbiter's `10/120` is 10 real files and 110 absent paths.

This lane's own census walks the **working tree**, which is why it read 821/821. Both
numbers are reproducible; only one of them is about the analyzer. The one-line repair
is in §Unresolved below, and it is a shared file.

Two consequences for how the arbiter's number should be read, stated because the table
in the handoff does not say either:

- **The 3/10 is a firing fact about 10 files, not about the language.** The three types
  it saw fire on 10 files — `uses`, `contains`, `imports` — are the three that fire on
  almost any `.proto` file. `exports` has a corpus count of **4** and `overrides` **1**,
  and no 10-file sample drawn from kubernetes, docker and boundary was ever going to
  contain either. The gate over the full corpus, with the ruling table wired, reads
  **emitted 5/10, ruled-sound 5, FALSIFIED 0** — the same 5 the supervisor's table would
  have shown had it parsed the files it drew.
- **The lane's degraded-parse risk is 0.** Every full-corpus run quoted in this
  document that carried a `degradedFallbacks` count is stated with it. The runs the
  headline numbers come from: **821 parsed / 0 failed / 0 degraded**.

## What reaches a declaration — the five classes, kept apart

`src/lsp/impact.ts` obtains reverse edges by scanning outgoing edges and matching
targets; no inbound edge is stored. So the reverse walk is exactly as good as the
target-matching, and **"resolves" and "resolves to exactly one declaration" are two
different questions.** Collapsing them is how a lane reports a flattering rate, so every
end below is placed in exactly one of five disjoint classes, counted over all 821 files'
published ids at once:

- **in-file** — the declaring file publishes it
- **cross-file-unique** — exactly one file in the corpus publishes it
- **cross-file-ambiguous** — **more than one** file publishes it; `bb_impact` picks a
  winner by a rule nobody chose
- **name-exists-unbound** — no file publishes the id, but some declaration in the corpus
  carries that name: a binding defect
- **hopeless** — no file publishes it and no declaration in the corpus carries the name:
  an external dependency or a path

| type | edges | in-file | cross-file-unique | **cross-file-AMBIGUOUS** | unbound | hopeless | binds both ends |
|---|---|---|---|---|---|---|---|
| `contains` | 40,098 | 79,884 | 9 | **303** | 0 | 0 | **99.24%** |
| `uses` | 13,275 | 22,945 | 2,088 | **1,461** | 52 | 4 | **88.57%** |
| `overrides` | 1 | 2 | 0 | 0 | 0 | 0 | 100% |
| `imports` | 1,561 | 0 | 0 | 0 | 3,122 | 0 | 0% — module paths by design |
| `exports` | 4 | 0 | 0 | 0 | 8 | 0 | 0% — module paths by design |

The `in-file` column counts **ends**, not edges: an edge contributes two, which is why
`contains` has 79,884 in-file ends on 40,098 edges. Declared once, at 821 parsed files /
0 degraded: **38,551 distinct published ids, of which 2,702 are published by more than
one file** — so the ambiguity is not a handful of targets, it is **7.0% of every id in
the language**. Of 38,551 declarations, **37,113 (96.27%)** are named by at least one
edge and 1,438 are named by none; a declaration nobody names is correct in a language
of independent schema files and is reported rather than treated as a defect.

**The ambiguity has one shape and it is protobuf's own.** `descriptor.proto` — which
declares `google.protobuf.FileOptions`, `FieldOptions`, `Timestamp`, `Struct` and the
rest — is **vendored into four repositories in this corpus**: `pb-reference`,
`kubernetes/third_party/protobuf`, `dart-sdk/.../protobuf_handler/protos` and
`kong/spec/fixtures/grpc`. `google.protobuf.FileOptions` is therefore published by **4
files** and `google.protobuf.Timestamp` by **3**, so every `extend google.protobuf.X`
block and every well-known-type reference is an ambiguous target. 1,764 edges
(1,461 `uses` + 303 `contains`) are in that state. Each is **one edge attributed to one
declaration**; counting it as four is how a name collision becomes a wrong refactor.

**What would close it, and why this lane cannot.** `protoc` disambiguates by include
root, which it is told on the command line and this analyzer never sees. The one
per-file signal that exists — *did this file import the declaring one?* — resolves it
for **1,956 of the 3,605** cross-file targets (54.2%) and provably cannot for the rest:
consul sets **two** include roots (`proto-private` and `proto-public`) and neither
agrees with the package it holds, which is why **1,593** cross-file targets are
correctly named and still not vouched. Closing the remaining 1,764 needs the
include-root map, which is a project-level fact. **Counted and stated here rather than
papered over.**

## The one defect pass 3 found, and the fix that survived its own falsification test

Pass 2's declared boundary was "reference resolution is per-file". Measuring the
incoming side turned that from a boundary into a **defect with a cause**.

`resolveRef` walked only the scopes **inside the package subtree**. That is complete
for in-file resolution — a file has one package, so it declares nothing above itself —
but protobuf's rule is **C++ name lookup**, which walks every enclosing scope, and the
package's own ancestors are enclosing scopes. So `resolveRef`'s dotted-name fallback,
"the name as written", produced ids that exist in no repository:

```proto
// boundary/internal/proto/controller/api/resources/accounts/v1/account.proto
package controller.api.resources.accounts.v1;
import "controller/api/resources/scopes/v1/scope.proto";   // ← the file that declares it
message Account {
  resources.scopes.v1.ScopeInfo scope = 20;   // protoc: controller.api.resources.scopes.v1.ScopeInfo
}
```

The emitted edge was `Account.scope -> resources.scopes.v1.ScopeInfo`. **431 `uses`
targets were in that state.** The fix walks the full chain — enclosing scopes, then the
package's ancestors, then the root — and accepts a candidate only when the directory
its package maps to is among the directories **this file** imports, because `protoc`
searches the imported descriptors and this file knows which descriptors it imported.

| `uses` target ends | before | after |
|---|---|---|
| in-file | 22,945 | 22,945 |
| cross-file-unique | 1,709 | **2,088** |
| cross-file-ambiguous | 1,461 | 1,461 |
| **names no file in the corpus** | **431** | **52** |
| hopeless | 4 | 4 |

**379 edges moved from naming an id that exists nowhere to binding exactly one file.**
Nothing else moved: 54,939 production edges, 41,955 symbols, 0 self-loops, 0 empty
names, 0 unknown kinds — all unchanged. `script/m14/protobuf-adversarial.mts` P3, a
pre-existing probe computed by a different code path, independently reports `uses`
corpus-wide resolution rising **96.72% → 99.58%**; `12,840 → 13,219` is **+379**, the
same number the new instrument measures.

**The fix was falsified once before it was accepted, and the falsifying test is in the
instrument rather than in this sentence.** The first version keyed its evidence on *one*
module path per directory. A directory holds several imported modules — boundary's
`account.proto` imports both `google/protobuf/struct.proto` and
`google/protobuf/timestamp.proto`, and `google.protobuf.Timestamp` is declared in the
second — so the recorded provenance named a file that does not declare the target at
**785 of 2,061** derived edges. The ids were right in all 785 and the *evidence* was
wrong, which is the same defect in a different place. Recording a **directory** fixed
that and left **7** wrong ids: docker vendors containerd, whose
`api/types/platform.proto` declares `package containerd.types;` and is imported as
`types/platform.proto`, so the directory `types` is imported while the declaration is
`containerd.types.Platform`. The shipped walk now **declines** whenever the matched
directory is a proper suffix of a more specific candidate's directory, which is exactly
what a `-I` root above the package looks like. Declining costs those 7 edges and buys
379 correct ones; the remaining 52 are consul's, where no per-file test can decide.

Both halves are pinned by `protobuf/ancestor-scope-resolution`, and each by a mutant
that fires on **exactly its own rows** — 26 mutants, 26 caught, 0 survived. Both
mutants were wrong as first written and are recorded rather than counted: they broke
the same two rows, so neither isolated its rule.

## Coverage, reported as applicable

**5 of 5 applicable types emitted, 5 of 5 ruled with a corpus measurement. Complete at
5/5 — not 5/10.** The denominator shrank by RULED verdicts, each carrying an
instrument, a probe and an overturn condition, and the numerator comes from the
arbiter's own firing measurement while the denominator comes from the lane's construct
probes. Numerator and denominator are therefore from different instruments, which is
the condition that makes the fraction mean something.

| type | verdict | count | where |
|---|---|---|---|
| `uses` | **EMITTED** | 13,275 | **675 files** — pass 9 corrected `609` here; e.g. `boundary/.../accounts/v1/account.proto` |
| `contains` | **EMITTED** | 40,098 | 7,166 of them package→top-level; e.g. `boundary/.../accounts/v1/account.proto` |
| `imports` | **EMITTED** | 1,561 | 557 files; 3 of them `weak` |
| `exports` | **EMITTED** | 4 | `pb-reference/src/google/protobuf/{cpp_options,json_options,unittest_import,unittest_import_lite}.proto` |
| `overrides` | **EMITTED** | **1** | `nvim-treesitter/tests/query/highlights/proto/test.proto`, in a file `protoc` rejects |
| `calls` | **RULED** | 0 | instrument **A**, 0 of 10 candidate node types among **94** observed |
| `extends` | **RULED** | 0 | instrument **A**, 0 of 8; the `extend` block occurs **214** times in **64** files and is read as `contains` with `viaExtension` |
| `implements` | **RULED** | 0 | instrument **A**, 0 of 6; **259** `service` nodes in **221** files counted so the surface is on the record |
| `references` | **RULED** | 0 | instrument **A**, 0 of 7; the construct occurs (**10,166** `message_or_enum_type` nodes) and is emitted, as `uses` |
| `instantiates` | **RULED** | 0 | instrument **B**: **1,909** `block_lit` nodes, by-parent histogram `{constant: 1909}` — one key, so **0** constructions |

**The gate over the full corpus, ruling table wired: `emitted 5/10  ruled-sound 5
FALSIFIED 0  ruled-without-justification 0`, exit 0.** Reproduce with
`npx tsx script/m14/protobuf-ruling-table-proof.mts`.

## Pass 3 gates

| Command | Result |
|---|---|
| `npx tsx script/m14/firing-check.ts --files 120 protobuf` | **3/10 fired, 2,069 edges, 10/120 files, 0 degraded** — and part 1 above is the diagnosis |
| `npx tsx script/m14/protobuf-incoming-audit.mts` | 821 parsed / 0 failed / 0 degraded; part 1: 110 of 120 sampled paths absent from disk; part 2: the five classes above |
| `npx tsx script/m14/protobuf-census.ts` | **821/821 parsed**, 41,956 symbols analyzer-direct / 41,955 through `parseFile`, 54,939 edges, **0** empty names, **0** unknown kinds, **0** `unknown` endpoints, **0** self-loops, **0** duplicate published ids |
| `npx tsx script/m14/run-fixtures.ts --lang protobuf` | **8 pass / 0 fail** |
| `npx tsx script/m14/tmp/protobuf/probe/mutant-sweep.mts` | **26 caught / 0 survived** |
| `npx tsx script/m14/protobuf-adversarial.mts` | 14 probes; 628,758 nodes read, **0** lacking `.id`; `uses` corpus-wide **99.58%**; heuristic ratio **0** |
| `npx tsx script/m14/protobuf-construct-probes.mts` | **94** observed node types, 117 declared; **13 ERROR + 2 MISSING in 1 file**; every ruling re-probed at the current corpus and still reading 0 |
| `npx tsx script/m14/protobuf-ruling-table-proof.mts` | run **c**: `emitted 5/10 ruled-sound 5 FALSIFIED 0`, exit 0. run **b** (ruling table wired, `LANGS` untouched, so both instruments read the **bash** grammar): **FALSIFIED 2** — `calls` reads `function_definition`, `instantiates` reports `WRONG GRAMMAR: this probe was handed a tree whose root node is \`program\`, not \`source_file\`` |
| `npx tsx script/m14/ontology-coverage-gate.ts protobuf` | **exit 2 — "no RULING TABLE for protobuf"**. The arbiter refuses to rule for a lane with no table; nothing about the lane is wrong | <br>**SUPERSEDED, pass 9:** it rules now, exit **1**, `FALSIFIED 2` — both from the missing `LANGS` entry. See PASS 9 |
| `npx tsc --noEmit` | no diagnostics |
| fixture sources parse | 8 of 8 at **0 ERROR / 0 MISSING** |

## A file this lane could not review, and why that mattered

`src/ast/real-protobuf-analyzer.ts` contained a **raw U+0000 byte** inside a template
literal — the `<owner>\0<fieldNumber>` slot key. The runtime string is unchanged by
writing it as an escape, but the raw byte made `file` report the analyzer as `data`,
`grep` report `binary file matches` for every query against it, and `git diff` print
`Binary files differ` instead of a hunk. **The lane's analyzer was therefore
undiffable and ungreppable**, which is the state in which a whole file of relationship
emissions is invisible to the source-derivation pass that the correction in this
workstream exists to distrust. Escaped; `tsc` clean.

## Declared limitations, pass 3

- **No independent oracle. Unchanged and still the largest.** No protobuf entry in
  `differential.ts`'s `LANGS`, no protobuf oracle in `script/m14/oracles/`. **5
  DERIVATION findings**, one per emitted type, all 54,939 edges unaudited by a second
  implementation. Every correctness claim here rests on hand-derived expectations, 26
  mutants, the specification, and the probes in this document.
- **1,764 edges carry an ambiguous endpoint** and `bb_impact` will attribute each to one
  of several real declarations. One shape: `descriptor.proto` is vendored into four
  repositories, so the well-known types have 2–4 publishers each. Closing it needs the
  include-root map, which is a project-level fact this lane is not given.
- **1,593 cross-file targets are correct but not vouched**, because consul's two include
  roots agree with neither the package they hold nor any ancestor of it. The
  vouching test is a *sufficient* condition, not a necessary one, and is reported as
  such rather than folded into a resolution rate.
- **52 `uses` targets still name an id no file publishes**, for the same
  shifted-include-root reason; 56 ends are in files `protoc` rejects.
- **`imports` and `exports` endpoints are module paths**, 0% by symbol resolution by
  design and family convention. A consumer resolves them against include roots.
- **`overrides` has a corpus count of 1, in a file `protoc` rejects.** Stated beside the
  verdict everywhere it appears.
- **Runs under concurrency intermittently report `[BB-HANG]`** on
  `pb-googleapis/google/api/expr/v1beta1/expr.proto` and report a degraded file rather
  than failing. Not reproducible in isolation and not this analyzer's — it is why runs
  differ by up to 22 `uses` edges while the analyzer-direct counts are identical. Every
  headline number above is from a run reporting **0 degraded**.
- **Grammar-version drift.** This lane's grammar is vendored, patched and pinned with 8
  load-bearing patches; the analyzer reads node names a future upstream release could
  rename. `script/m14/protobuf-construct-probes.mts` re-derives the vocabulary from the
  wasm's own node-type table on every run.

---

# PASS 4 — the whole battery re-run at the current HEAD, and the lane's last regexes

Pass 3 established the verdicts. Pass 4 changed no verdict: it re-ran every instrument
this lane owns against the same corpus, recorded the numbers a second time from a
separate process, and removed the two remaining regular expressions from this lane's own
instruments. Where a number moved, the movement is stated rather than reconciled.

## Every number reproduced, and the two that moved

| instrument | pass 3 | pass 4 | moved |
|---|---|---|---|
| `protobuf-census.ts` files ok / fail | 821 / 0 | **821 / 0** | no |
| symbols through `parseFile` | 41,955 | **41,955** | no |
| edges through `parseFile` | 54,939 | **54,939** | no |
| `uses` / `contains` / `imports` / `exports` / `overrides` | 13,275 / 40,098 / 1,561 / 4 / 1 | **13,275 / 40,098 / 1,561 / 4 / 1** | no |
| symbols with empty name | 0 | **0** | no |
| unknown `SymbolKind` | 0 | **0** | no |
| endpoints equal to `unknown` | 0 | **0** | no |
| self-loops | 0 | **0** | no |
| edges with confidence < 0.7 | 0 | **0** | no |
| `uses` corpus-wide, both ends | 99.58% | **99.58%** | no |
| `contains` corpus-wide, both ends | 100% | **100%** | no |
| distinct node types observed | 94 | **94** | no |
| rulings reading 0 after re-probe | 5 | **5** | no |
| mutants caught / survived | 26 / 0 | **26 / 0** | no |
| fixtures pass / fail | 8 / 0 | **8 / 0** | no |
| incoming audit: declarations | 38,551 | **38,551** | no |
| incoming audit: ambiguous endpoints | 1,764 | **1,763** | −1 |
| incoming audit: `uses` edges seen | 13,275 | **13,267** | −8 |
| incoming audit: files degraded | 0 | **2** | +2 |

The three movements share one cause and it is the one already declared: this run drew
**2 degraded files** where the pass-3 run drew 0 —
`pb-googleapis/google/api/expr/v1beta1/{eval,source}.proto`, which the parser reports as
`memory access out of bounds` and which `[BB-HANG]` reports as stuck at 120 s. Losing
those two files costs 8 `uses` edges and promotes exactly one previously-unambiguous
target to ambiguous. The `contains` count is unaffected.

The audit's **process exit is 1** on this run and 0 on the pass-3 run, for the same
reason: the hang is raised after the audit has already written its JSON. The audit's
findings are unaffected; its exit status is not, and it is quoted here as measured.

`script/m14/protobuf-ruling-table-proof.mts` run (b) reported `contains 40,089` against
run (c)'s `40,098` in the same invocation — a 9-edge spread between two runs of the same
corpus minutes apart, which is the same degraded-file effect seen from the other side.
Runs (b) and (c) differ only in which grammar the two instruments are handed.

## The lane's last two regular expressions

The analyzer was already regex-free. Two of this lane's **own instruments** were not:

- `protobuf-adversarial.mts:375` — `/^(uses|contains|imports|exports)$/.test(ty)`
- `protobuf-ruling-table-proof.mts:118` — `/^\[INFO]/` and `/BB-PARSE-ERR|BB-HANG/`

Neither matched `.proto` source: the first tested a relationship-type name against a
closed four-value set, the second filtered the harness's own log lines. So neither could
mis-read a declaration, and neither is the failure mode the ban describes. They are
removed anyway, because the ban covers census scripts and oracles, and a pattern over
text is a surface that breaks silently on the next change to the text it reads.

Replaced with a `Set` membership test and with `startsWith` / `includes`.

```
npx tsx script/m12/verify-regex-census.ts | grep -c protobuf     ->  0 rows
```

The census gate itself still exits 1, on **10 other lanes**: `vue` 12, `css` 7,
`typescript` 6, `fsharp` 6, `svelte` 4, `clean` 2, `scss` 2, `javascript` 2, `python` 1,
`sql` 1, `xml` 1. None of those files is this lane's to edit.

## Pass 4 gate table

| Command | Result |
|---|---|
| `npx tsc --noEmit` | no diagnostics |
| `npx tsx script/m14/run-fixtures.ts --lang protobuf` | **8 pass / 0 fail**, no baseline regressions |
| `npx tsx script/m14/tmp/protobuf/probe/mutant-sweep.mts` | **26 caught / 0 survived** |
| `npx tsx script/m14/protobuf-census.ts` | **821 ok / 0 fail**; 54,939 edges; 0 empty names; 0 bad kinds; 0 `unknown` endpoints; 0 self-loops |
| `npx tsx script/m14/protobuf-construct-probes.mts` | **94** observed node types; all 5 rulings re-probed and still reading **0**; 13 ERROR + 2 MISSING in 1 file |
| `npx tsx script/m14/protobuf-adversarial.mts` | 14 probes; 628,758 nodes, **0** without `.id`; `uses` corpus-wide **99.58%**; edges under 0.7: **0** |
| `npx tsx script/m14/protobuf-ruling-table-proof.mts` | run **c**: `emitted 5/10 ruled-sound 5 FALSIFIED 0`, exit 0. run **b**: **FALSIFIED 2** — both instruments handed the bash grammar. run **a**: exit 2, no RULING TABLE <br>**pass 9 re-measure:** run (a) is now `emitted 5/10 ruled-sound 3 FALSIFIED 2`, **exit 1** — the ruling table is wired, so (a) and (b) now agree and only (c) passes. See PASS 9 |
| `npx tsx script/m14/protobuf-incoming-audit.mts` | part 1: 120 sampled, **10 present / 110 absent**. part 2: **1,763** ambiguous, 52 unbound, 4 hopeless; exit 1 on the 2 degraded files |
| `npx tsx script/m14/firing-check.ts --files 120 protobuf` | **3/10 fired, 2,069 edges, 10/120 files, 0 degraded** — fired types `uses`, `contains`, `imports` |
| `npx tsx script/m12/verify-regex-census.ts` | exits 1; **0 protobuf rows** |
| `npx tsx script/m14/verify-honesty.ts` | exits 6 on **22 failures, 0 naming a protobuf path** |

## Two items in files this lane does not own, restated so they can be applied

Both are one-line additions, and the second is not cosmetic: without it both of the
arbiter's instruments are handed the **bash** grammar, which is what run (b) above
demonstrates — `calls` comes back FALSIFIED because `function_definition` is a real bash
node type, and `instantiates` refuses to report 0 from a language whose construct cannot
occur.

1. `script/m14/ontology-coverage-gate.ts`
   - add `import { PROTOBUF_RULED } from "./protobuf-ruled"` beside the `LANGS` import
   - add `protobuf: PROTOBUF_RULED` to the `RULED_BY_LANG` literal at line 195
   - why: the gate exits 2 today, so this lane's 5 rulings have never been checked by the
     arbiter. `script/m14/protobuf-ruled.ts` is written and shaped correctly.

2. `script/m14/differential.ts` — add to `LANGS`:
   `protobuf: { wasm: "tree-sitter-protobuf.wasm", analyzerFile: "real-protobuf-analyzer", className: "RealProtobufAnalyzer", ext: "proto" },`
   - why: the gate selects its wasm with `(LANGS as any)[LANG]?.wasm ?? "tree-sitter-bash.wasm"`,
     so with no entry every protobuf instrument reads bash's grammar. All four fields are
     already carried at `script/m14/run-fixtures.ts:91`, so this copies an existing value.

Both are proven by `script/m14/protobuf-ruling-table-proof.mts`, which splices them into
derived copies of the two shared files, runs the real gate three ways, and deletes the
copies — refusing to splice if any anchor has moved.

## Still not settled

- **No oracle, so 5 DERIVATION findings stand.** > **PASS 8 PAID ONE OF THE FIVE DOWN.**
  > `uses` is now adjudicated by `protoc` 36.2 — 11,250 edges judged, 99.627% agreement,
  > 42 named disagreements — so **4** remain: `contains`, `imports`, `exports`,
  > `overrides`. The first three are readable from the `FileDescriptorProto` the oracle
  > already parses and are simply not written yet; `overrides` has no `protoc` analogue
  > because protobuf has no slots. What still stands is that there is no `protobuf`
  > entry in `differential.ts`'s `LANGS` and no `script/m14/oracles/protobuf-*.ts` — the
  > oracles directory holds 19 files for 8 languages and none for this one, so the
  > shared gate still audits nothing here. Every correctness claim in this document rests on
  > hand-derived expectations, **28** mutants (pass 4 wrote 26; the battery has grown since),
  > the protobuf specification, and the probes here.
  > An oracle would live in `script/m14/oracles/`, which is shared machinery.
  > **PASS 9: the first half of that is now stale too.** The supervisor wired
  > `protobuf-ruled.ts` into `ontology-coverage-gate.ts`, so the arbiter **does** now rule
  > for this lane — it exits **1** with `ruled-sound 3 FALSIFIED 2` rather than exiting 2
  > with `no RULING TABLE`. Both FALSIFIED rows are the missing `LANGS` entry, so what
  > still stands is **one** shared line, not two.
- **1,763 ambiguous endpoints** and **52 targets no file publishes**, from
  `descriptor.proto` being vendored into 4 repositories and from consul's two include
  roots. Closing either needs the include-root map, a project-level fact.
- **1,525 custom-option sites** name an extension by its **declaring** package while this
  analyzer publishes an extension member under the **extended** type, so those names can
  never coincide. Not emitted, with the measurement in the section above.

---

# PASS 5 — the store half: 0 of 3,075 edges bound to the declaration they named

Passes 1–4 measured this lane from the analyzer outward: `parseFile` output, the
analyzer's own id set, a node-type census, a mutant battery. Every one of those
questions is answered before the pipeline projects a symbol or the store binds an
edge. Pass 5 asks the last question, and it is the one `bb_impact`, `bb_graph` and
`bb_analyze callers/callees` actually answer: **when the graph stores an edge and
then walks back along it, does it arrive at the declaration the edge named?**

The answer was no, for every edge, and the cause was one missing assignment.

## What was measured, and how

`script/m14/tmp/protobuf/probe/store-binding.mts` — new in this pass — indexes 40 real
reference `.proto` files through `indexProjectParallel` into a scratch database and reads
`brain_symbol` and `brain_relationship` back. Nothing is simulated: the numbers are a
real indexer, a real store and a real `resolveRelationships` pass over real corpus files.
The probe deletes the database and the corpus is read-only to it.

**Three columns, because "bound" is not the question either.**

| column | meaning |
|---|---|
| `BOUND` | `target_symbol_id IS NOT NULL` — a reverse walk can follow the row |
| `BOUND==exact` | the bound symbol's `qualified_name` **equals** the edge's `target_external`. The only form of "bound to the right declaration" the store can prove |
| store-generated | rows `src/ast/parallel-indexer.ts:3137` synthesises per `(owner, owned)` symbol pair from `ownerName`, with the target bound by construction and `target_external` set to the bare name. **Not this lane's edges.** They are counted separately and excluded from every rate below |

The store-generated rows are separated by reading `metadata.evidenceClass` off the row,
which every analyzer edge this lane emits carries and no synthesised row does. They are
**2,557** on this corpus and **2,557** of them bound. Averaging them in would have made
this lane's `contains` figure read as a defect that belongs to the store.

| | before | after |
|---|---|---|
| `brain_symbol.qualified_name == name` | **2,603 of 2,603** | **40 of 2,603** |
| `contains` — edges / bound / exact | 2,565 / 2,551 / **0** | 2,565 / 2,563 / **2,563** |
| `uses` — edges / bound / exact | 489 / 449–451 / **0** | 489 / 452–470 / **414** |
| `imports` — bound | 0 of 19 | 0 of 19 |
| `exports` — bound | 0 of 2 | 0 of 2 |
| **all analyzer edges — provably named** | 3,075 / **0 (0.00%)** | 3,075 / **2,977 (96.81%)** |

Two runs of each arm. `exact` did not move between runs of the same arm: **2,563** and
**414** both times. `BOUND` for `uses` did: **446–470**. So the edges the fix made exact
are deterministic, and the edges it did not reach are not — which is the finding, not a
detail of the harness.

## The cause, and why BOUND was the wrong number to trust

Every endpoint this analyzer emits is dotted and package-qualified:
`google.protobuf.Mixin.root`. `pool-worker`'s symbol projection left `qualifiedName`
equal to the bare name (`root`), so all three of `resolveRelationships`' name strategies
miss:

1. strategy 1 compares `target_external` to `brain_symbol.qualified_name` — `root` ≠
   `google.protobuf.Mixin.root`;
2. strategy 2 compares the whole `target_external` to a bare `name` — a dotted string is
   never a bare name;
3. strategy 3 matches `SUBSTR(target_external, INSTR(target_external, '.') + 1)` — the
   text after the **first** dot, which for a protobuf target is `protobuf.Mixin.root`, a
   name the language cannot declare.

What bound instead is the insert-time leaf-name fallback at
`src/ast/parallel-indexer.ts:3494-3498`, **first-wins**. So the edge bound, and bound to
whichever same-named declaration happened to be stored first. Measured on the pre-fix
arm: `uses` edges bound to a symbol in **another file** numbered **2 to 26 across two
identical runs**, and the number of targets whose leaf name more than one file declares
is **89** on this corpus. `bb_impact` reading such a row cannot tell a correct binding
from a wrong one — the row says a declaration id, and the id is a real declaration that
never mentioned this edge. That is the shape the workstream calls a name collision
becoming a wrong refactor, and here it was not a rare shape: it was **every edge in the
language**.

## The fix

One assignment per symbol, in `addSymbol`: `s.qualifiedName = real`, where `real` is the
id the analyzer already resolved and already used for every relationship endpoint. It
carries the `#property` suffix too, which is the disambiguator a proto2 group's two
same-named declarations need — `#` cannot occur in a protobuf identifier.

The same value is also published as `metadata.qualifiedName`. That copy exists because
`run-fixtures.ts`'s `CONSTRAINT_KEY_ALLOWLIST` carries no `qualifiedName` key, so a
fixture cannot assert the channel that decides whether an edge binds, and an assertion
nobody can write is an assertion no regression can be caught by. Both values are pinned,
by four rows in `protobuf/absolute-and-scope-resolution`.

## What the fix moved outside the store, measured on the whole corpus

The corpus-wide instruments re-ran at 821 files, 0 degraded. **No edge count moved** —
13,275 / 40,098 / 1,561 / 4 / 1, 54,939 through `parseFile`. What moved is how many of
them resolve against the ids a consumer actually receives:

| | before | after |
|---|---|---|
| `uses` both-ends, production ids | 72.71% | **72.84%** — equal to the analyzer-id figure |
| `contains` both-ends, production ids | 99.15% | **99.22%** — equal to the analyzer-id figure |
| `overrides` both-ends, production ids | **0%** | **100%** |

The `overrides` row closes a limitation passes 2 and 3 declared twice: "at **0%** against
ids a consumer re-derives as `ownerName + "." + name`, because the later declaration's id
carries `uniqueId`'s `#property` suffix. That is the same projection limit the proto2
`group` has always had". The limit was the missing `qualifiedName`, not the `#property`
suffix, and both ends of that one edge now resolve through the production path. The 30
re-derived id collisions the earlier passes measured are unaffected — they were real,
and they are still real for a consumer that re-derives instead of reading the published id.

## What it did NOT fix, and the numbers that say so

- **1,764 edges still carry an ambiguous endpoint** (1,461 `uses` + 303 `contains`),
  unchanged. `descriptor.proto` is vendored into four repositories of this corpus, so
  `google.protobuf.Timestamp` has 3 publishers and `google.protobuf.FileOptions` has 4.
  A published qualified id does not make two identical ids distinguishable — the two
  declarations really do share a name, and `protoc` separates them by include root, which
  this analyzer is never told. Measured on a 0-degraded run: **38,551** distinct
  published ids, **2,702** published by more than one file.
- **52 `uses` targets name an id no file in the corpus publishes**, and **4** are
  hopeless — no declaration in the corpus carries the name. Both unchanged.
- **1,593 cross-file targets are correct but not vouched**, consul's two include roots
  agreeing with neither the package they hold nor any ancestor of it. Unchanged.
- **`imports` and `exports` remain 0% by symbol resolution.** Module-path endpoints by
  design and family convention; unchanged and reported rather than omitted.
- **75 `uses` edges of 489 still do not resolve exactly** on the 40-file store probe.
  They are the ones whose target is not declared in that 40-file slice, plus 41 whose
  target no file in the slice publishes. **26 of them are cross-file** and those bind by
  the same nondeterministic leaf fallback.

## A blocker in a file this lane does not own, and how the probe got past it

`storeResults` **cannot store anything, for any language, at HEAD**. Its `insertSymbol`
prepared statement carries two `VALUES` clauses — 31 placeholders then 30 — and SQLite
rejects the statement:

```
SqliteError: near "VALUES": syntax error
    at storeResults (src/ast/parallel-indexer.ts:2153)
```

Measured by calling `storeResults` directly with a two-file batch: **typescript, python
and java all throw the same error**, so it is not this lane's and not this language's.
`git log -L` puts it at merge `687999ba` ("reconcile the local line with the consolidated
origin/main", 2026-10-02), which is an ancestor of every analyzer branch. The comment
immediately above the statement says VALUES "must carry 31 placeholders"; there are two
VALUES lines, the second carrying 30. The consequence is that `bb index` currently stores
no symbols and no relationships for **any** language, which is why the store-level
question above was unanswerable when this pass started.

`src/ast/parallel-indexer.ts` is shared machinery, so the probe **derives** a copy with
that one line removed, indexes through the derived copy, and deletes the copy — the same
technique `script/m14/protobuf-ruling-table-proof.mts` uses for the arbiter. The splice
**refuses to run if its anchor is not found exactly once**, so a silently-unrepaired copy
reports as a loud failure instead of as a measurement. `--no-derive` runs against the
shared file as shipped, which fails.

## Pass 5 gate table

| Command | Result |
|---|---|
| `npx tsc --noEmit` | no diagnostics |
| `npx tsx script/m14/run-fixtures.ts --lang protobuf` | **8 pass / 0 fail**, no baseline regressions |
| `bun run script/m14/tmp/protobuf/probe/mutant-sweep.mts` | **27 caught / 0 survived** (26 before this pass) |
| `npx tsx script/m14/tmp/protobuf/probe/store-binding.mts --files 40` | before 0/3,075 provably named → **after 2,977/3,075 (96.81%)**; refuses to splice if the shared anchor moved |
| `npx tsx script/m14/protobuf-census.ts` | **821 ok / 0 fail**; 54,939 edges; 0 empty names; 0 bad kinds; 0 `unknown` endpoints; 0 self-loops; **0** edges under 0.7 |
| `npx tsx script/m14/protobuf-adversarial.mts` | 14 probes; 628,758 nodes, **0** without `.id`; `uses` corpus-wide **99.58%**; heuristic ratio **0** |
| `npx tsx script/m14/protobuf-construct-probes.mts` | **94** observed node types; all 5 rulings re-probed and still reading **0** |
| `npx tsx script/m14/protobuf-ruling-table-proof.mts` | run **c**: `emitted 5/10 ruled-sound 5 FALSIFIED 0`, exit 0. run **b**: **FALSIFIED 2**. run **a**: exit 2, no RULING TABLE <br>**pass 9 re-measure:** run (a) is now `emitted 5/10 ruled-sound 3 FALSIFIED 2`, **exit 1** — the ruling table is wired, so (a) and (b) now agree and only (c) passes. See PASS 9 |
| `npx tsx script/m14/protobuf-incoming-audit.mts` | 821 parsed / **0 failed / 0 degraded**; 1,764 ambiguous, 52 unbound, 4 hopeless; 38,551 declarations, 37,113 (96.27%) with an inbound edge |
| `npx tsx script/m14/firing-check.ts --files 120 protobuf` | **3/10 fired, 2,069 edges, 10/120 files, 0 degraded** — unchanged, and pass 3's part 1 is its diagnosis |
| `npx tsx script/m14/incoming-check.ts protobuf <40 files>` | `contains` unresolved **2,879 → 0**, distinct 0 → 2,876. `uses` unresolved **635 → 55**, distinct 0 → 243 |
| `npx tsx script/m12/verify-regex-census.ts` | exits 1; **0 protobuf rows** |
| `npx tsx script/m14/verify-honesty.ts` | exits 6 on **22 failures, 0 naming a protobuf path** |
| `bun run script/m14/verify-doc-truth-emissions.ts --no-write` | **FALSE_NEGATIVE=7 FALSE_POSITIVE=0**, none in this lane's rows |

## Coverage, restated after pass 5 — unchanged, and said again with its sources

**5 of 5 applicable types emitted; 5 of 5 ruled with a corpus measurement. 5/5.** No
verdict moved in this pass and no type was added: `calls`, `extends`, `implements`,
`references` and `instantiates` are still RULED with the same instruments and the same
counts, and the emitted five are still 13,275 / 40,098 / 1,561 / 4 / 1. The numerator is
the arbiter's own firing measurement over the full corpus and the denominator is the
lane's construct probes, so they come from different instruments.

What pass 5 changed is not the count and not the verdict. It is that **96.81%** of the
edges behind those counts are now attached to the declaration they name, against **0%**
before, and the ones that are not are counted, classified and named rather than rounded
into a rate.

## Four items in files this lane does not own, restated so they can be applied

1. **`src/ast/parallel-indexer.ts:2163-2165`** — delete the second `VALUES (...)` clause
   in the `insertSymbol` prepared statement (the 30-placeholder line). *Why:* with both
   present every `storeResults` call throws `near "VALUES": syntax error` and no language
   stores anything. Measured for typescript, python and java; introduced by merge
   `687999ba`. **This is the highest-severity item in this report** — it is not a
   protobuf finding and it blocks every lane's store-level measurement.
2. **`script/m14/run-fixtures.ts`** — add `"qualifiedName"` to `CONSTRAINT_KEY_ALLOWLIST`
   (the symbol-rows block, beside `"qualified_calls"`). *Why:* the runner's inert-assertion
   guard correctly refused `qualifiedName` as an unknown constraint key, which left the
   field that decides whether an edge binds in the store unassertable by any fixture. The
   lane worked around it with `meta.qualifiedName`, which is the runner's own documented
   route, so the workaround is not load-bearing — but the allowlist omission is real.
3. **`script/m14/incoming-check.ts`** — `orphans` is computed as
   `declaredNames.filter(n => !named.has(n))`, where `declaredNames` holds `s.name` (bare)
   and `named` is keyed by `rel.target` (qualified). *Why:* after item 4 below the two key
   spaces stop coinciding, so the tool now reports "3,918 of 3,918 orphans" in the same
   run where it reports 2,876 distinct declarations named by an edge. Before this pass
   both sides were effectively bare names and the line was merely uninformative; now it
   is self-contradictory. Either index `declaredNames` by `qualifiedName` or count orphans
   against the same key space `named` uses.
4. **`script/m14/ontology-coverage-gate.ts` and `script/m14/differential.ts`** — the two
   one-line wirings from pass 2, still unwired. Without them the gate exits 2 and hands
   both instruments the **bash** grammar, which run (b) above demonstrates: `calls` reads
   FALSIFIED because `function_definition` is a real bash node type, and `instantiates`
   refuses to report 0 from a language whose construct cannot occur.

## Declared limitations, pass 5

- **No independent oracle. Unchanged, and still the largest.** No `protobuf` entry in
  `differential.ts`'s `LANGS`; no `script/m14/oracles/protobuf-*.ts`. **5 DERIVATION
  findings**, one per emitted type. Every correctness claim here rests on hand-derived
  expectations, 27 mutants, the protobuf specification, and the probes in this document.
- **The store-level measurement is 40 files, not 821.** The probe stages a scratch project
  because a full-corpus index does not fit the probe's budget; 40 reference files is the
  densest cross-file reference set available and it is where the well-known types are
  declared once and named from everywhere else. The 821-file figures in this document are
  from the analyzer-side instruments, which do not need a store.
- **2,557 of the 5,632 stored rows on that probe are the store's own synthesised
  containment, not this lane's**, and they are excluded from every rate above. A reader
  comparing the row totals against the analyzer's own count should expect the difference.
- **75 `uses` edges of 489 still bind by the nondeterministic leaf fallback**, and 26 of
  them land in another file. Publishing the id fixed the 414 whose target the store can
  match exactly; it cannot fix a target the store cannot see.
- **`imports` and `exports` endpoints are module paths**, 0% by symbol resolution by
  design and family convention. A consumer resolves them against include roots.
- **`overrides` has a corpus count of 1, in a file `protoc` rejects.** Stated beside the
  verdict everywhere it appears. Both its ends now resolve through production.
- **Runs under concurrency intermittently report `[BB-HANG]`** on
  `pb-googleapis/google/api/expr/v1beta1/expr.proto`. Every headline number in this
  document is from a run reporting **0 degraded**.
- **Grammar-version drift.** The grammar is vendored, patched and pinned with 8
  load-bearing patches; the analyzer reads node names a future upstream release could
  rename.

---

# PASS 6 — the last 56, priced: one missing map is worth 38 of them, and the local fix costs 75

Passes 1–5 verified this lane's outgoing edges, its incoming edges, and what the store
binds. One number was left standing without a measurement behind it. Passes 3 and 5 both
report that **52** `uses` targets name an id no corpus file publishes and **4** name
nothing at all, and both explain it as "closing either needs the include-root map, a
project-level fact". That is true. It is also not a measurement: it does not say how many
of the 56 one map would close, so a reader cannot tell whether the shortfall is one edge
or five hundred.

Pass 6 measures it, and then measures the one fix that is available inside this lane.

## The 56, in four disjoint classes that sum to 56

`script/m14/protobuf-package-map-probe.mts` — new in this pass. 821 files in 18
repositories, production `parseFile`, **13,275** `uses` edges, **13,219** bind somewhere,
**56** bind nowhere. For each of the 56 it asks the question a project-level pass could
answer, using only facts such a pass would have: is a candidate on the specification's own
scope chain a published id, and does the file that publishes it appear in this file's
imports?

| class | edges | share | what it needs |
|---|---|---|---|
| `CLOSABLE-BY-PACKAGE-MAP` | **38** | 67.86% | a map from import path to declared package |
| `CLOSABLE-BY-ANCESTOR-SCOPE` | **4** | 7.14% | closable by the instrument the analyzer already has — see below, and see why it is not taken |
| `NOT-CLOSABLE-BY-PACKAGE-MAP` | **4** | 7.14% | a strictly stronger fact: a vendor-rewrite map |
| `NOT-CLOSABLE` | **14** | 25.00% | nothing. External or fixture-only |
| | **56** | | |

By repository: consul 31, docker 10, pb-reference 6, pb-grpc 4, kubernetes 2,
nvim-treesitter 2, vault 1.

## The mechanism, and it is about directory layout, not about protobuf

`resolveViaImports` answers *"is `S.A.B.C` declared in a file this one imports?"* by
testing whether the **candidate package's dotted path equals an imported module's
directory**:

```
consul/proto/private/pbconfigentry/config_entry.proto
  line 12   import "private/pbcommon/common.proto"   ->  importDirs = { "private/pbcommon" }
  line 40   common.EnterpriseMeta EnterpriseMeta = 2;
  candidate package hashicorp.consul.internal.common
                                        ->  dir = "hashicorp/consul/internal/common"
```

Those two strings are unrelated. consul's private protos put package
`hashicorp.consul.internal.common` in a directory called `pbcommon`, so the test can never
fire and the reference is emitted exactly as written — `common.EnterpriseMeta`, a name no
file publishes. The declaration is 40 lines away in the file consul imports:

```
consul/proto/private/pbcommon/common.proto:171   message EnterpriseMeta {
```

`protoc` resolves the same reference correctly because it builds a descriptor pool from
the `-I` include roots and never looks at a directory name. In the repositories whose
layout *does* mirror the package — docker's `api/types/`, kubernetes, boundary,
pb-googleapis — the analyzer's test is right and it works. That is why **31 of the 38 are
consul, 6 docker, 1 kubernetes**, and why this reads as a layout property rather than a
resolution defect.

## The local fix, priced instead of proposed

There is a real defect here, and it is worth naming before pricing it. `qualify(pkg,
text)` prefixes the package to an **unqualified** reference unconditionally, while
protobuf's rule is C++ name lookup and falls through to the enclosing scopes.
`pb-reference/src/google/protobuf/compiler/plugin.proto:71` writes

```
repeated FileDescriptorProto proto_file = 15;      // in package google.protobuf.compiler
```

`protoc` resolves that to `google.protobuf.FileDescriptorProto`, declared in
`descriptor.proto`. The analyzer emits `google.protobuf.compiler.FileDescriptorProto`,
which **no file declares**. So the analyzer does name a declaration that does not exist,
and the correction is to run the ancestor walk with the directory test already in the
analyzer.

Priced over **all 10,289** unqualified cross-file `uses` targets, because in the analyzer
the walk cannot know whether `pkg.text` exists and would therefore run over the working
edges too:

| outcome | edges |
|---|---|
| walk finds no supported candidate — the emitted name stands | **9,670** |
| walk reproduces the emitted name (no-op) | **540** |
| walk moves the name to a **published** id; the edge bound nothing | **4** ← the gain |
| walk moves the name to a **non-binding** name; the edge **binds today** | **75** ← the loss |

Reconciles to 10,289. **The walk trades 4 gained for 75 destroyed, and is not
implemented.**

The 75 are one shape. `pb-googleapis/google/api/apikeys/v2/resources.proto` declares
`package google.api.apikeys.v2` and a field of unqualified type `AndroidApplication`, so
the emitted target `google.api.apikeys.v2.AndroidApplication` **binds today**. The walk
tests `google/api/apikeys/v2` — not in the import list, because a file does not import its
own package directory — then `google/api`, which **is** in the import list
(`google/api/annotations.proto`), and lands on `google.api.AndroidApplication`, which has
**0** publishers.

The guard that prevents exactly this exists in `resolveViaImports` and did not fire,
because its shape is the other way round. It declines when a *more specific* candidate's
directory **ends with** the matched one (`types` vs `api/types`) — the docker/containerd
case measured at 7 wrong edges before the guard existed. Here the matched directory is the
**shorter** one (`google/api`), so `endsWith` is the wrong test and the guard is silent.
Correcting it means changing a guard that another lane's measurements rest on, to recover
**4** edges while risking the 10,278 that bind. Not a trade worth making inside this lane,
and the number is the reason rather than the argument.

## What is left, with a number on each item

| # | item | edges | owner |
|---|---|---|---|
| 1 | **a map from import path to declared package**, per project | **38** | shared — a project-level fact no per-file analyzer is told |
| 2 | a **vendor-rewrite map** on top of item 1 | **4** | shared. `import "github.com/docker/swarmkit/api/specs.proto"` against a file vendored at `github.com/moby/swarmkit/v2/api/specs.proto` |
| 3 | ~~a corrected ancestor-walk decline guard~~ | 4 gained / 75 at risk | **CLOSED BY PASS 7 — item 3 IS ITEM 1.** The walk was implemented and measured: net **−82** (4 gained, 86 lost). See the pass-7 section |
| 4 | the **14** | 0 | not closeable. See below |

The 14, named rather than counted:

- **10** are the ancestor-fall-through shape where the *emitted* name is already
  `pkg.name` and the real declaration sits at an ancestor scope, in repositories whose
  include root also does not mirror the package — `pb-grpc`'s root is `src/proto/`, so
  `echo_duplicate.proto` imports `src/proto/grpc/testing/echo_messages.proto` (directory
  `src/proto/grpc/testing`) while the candidate `grpc.testing.EchoRequest` has directory
  `grpc/testing`. Item 1 closes these too; the local instrument cannot see them.
- **2** are envoy types absent from this corpus: `xds.data.orca.v3.OrcaLoadReport` in
  `pb-grpc/src/proto/grpc/testing/echo_messages.proto:56` and `.../xds/v3/orca_service.proto`.
- **2** are a grammar test fixture that references types it never declares —
  `nvim-treesitter/tests/query/highlights/proto/test.proto:40` writes
  `required CustomType Value = 2;` in `package sls.asfd.asfd` and declares neither
  `CustomType` nor `JsonFormat`.
- **1** is a non-compiling fixture: `vault/vault/seal/multi_wrap_value.proto:18` writes
  `repeated github.com.hashicorp.go.kms.wrapping.v2.types.BlobInfo slots = 2;` — a Go
  import path in a type position. `protoc` rejects the file. The analyzer reads the edge
  because the grammar accepts it, which is a parse fact, and the target is genuinely
  unresolvable, which is also a fact.

## Pass 6 gate table

Every gate re-run at this pass's HEAD. Nothing moved.

| Command | Result |
|---|---|
| `npx tsc --noEmit` | no diagnostics |
| `npx tsx script/m14/run-fixtures.ts --lang protobuf` | **8 pass / 0 fail**, no baseline regressions |
| `bun run script/m14/tmp/protobuf/probe/mutant-sweep.mts` | **27 caught / 0 survived** |
| `npx tsx script/m14/protobuf-census.ts` | **821 ok / 0 fail**; 13,275 / 40,098 / 1,561 / 4 / 1; 54,939 through `parseFile`; 0 empty names; 0 bad kinds; 0 `unknown` endpoints; 0 self-loops; **0** edges under 0.7 |
| `npx tsx script/m14/protobuf-construct-probes.mts` | **94** node types; all 5 rulings re-probed and still reading **0** |
| `npx tsx script/m14/protobuf-adversarial.mts` | 14 probes; 628,758 nodes, **0** without a published id; `uses` corpus-wide **99.58%**; heuristic ratio **0** |
| `npx tsx script/m14/protobuf-ruling-table-proof.mts` | run **c**: `emitted 5/10 ruled-sound 5 FALSIFIED 0`, exit 0. run **b**: **FALSIFIED 2** |
| `npx tsx script/m14/protobuf-incoming-audit.mts` | 821 parsed / **0 failed / 0 degraded**; 1,764 ambiguous, 52 unbound, 4 hopeless; 38,551 declarations, 37,113 (96.27%) with an inbound edge |
| `npx tsx script/m14/firing-check.ts --files 120 protobuf` | **3/10 fired, 2,069 edges, 10/120 files, 0 degraded** |
| `npx tsx script/m14/incoming-check.ts protobuf <40 files>` | `contains` unresolved **2,879 → 0**; `uses` unresolved **635 → 55** |
| `npx tsx script/m14/tmp/protobuf/probe/store-binding.mts --files 40` | **2,977 of 3,075 provably named (96.81%)**; 40 of 2,603 symbols carry a qualified id |
| `npx tsx script/m14/protobuf-package-map-probe.mts` | **56** = 38 + 4 + 4 + 14; the walk prices at **4 gained / 75 destroyed**, reconciling to 10,289 |
| `npx tsx script/m12/verify-regex-census.ts` | **0** rows naming this lane |
| `npx tsx script/m14/verify-honesty.ts` | exits 6 on **22 failures, 0 naming a protobuf path** |
| `bun run script/m14/verify-doc-truth-emissions.ts --no-write` | `FALSE_NEGATIVE=7 FALSE_POSITIVE=0`, none in this lane's rows |

## One number that moved, and it is not this lane's

The pass-2 table records symbols through `parseFile` as **41,938**. Passes 3, 4 and 5
record **41,955**, and this pass re-measured **41,955**. The **+17** is commit
`198151c9b` — *"keepSymbol's denylist deleted real declarations in six languages"*,
another lane's fix, merged into this lane's base. It split `keepSymbol`'s conflated
denylist into a universal set and a per-language reserved set, and 17 protobuf
declarations that the old list was deleting now survive the projection. The analyzer's own
count is unchanged at **41,956**, and no edge count moved. The pass-2 table is left as it
was written rather than edited, because the movement is corpus-and-machinery history and
the passes that measured it are the record.

## Declared limitations, pass 6

- **The 38 are not closed, and this lane cannot close them.** One map from import path to
  declared package is the whole of it, and it is a project-level fact: `parseFile` is
  handed one file and is told nothing about include roots. The count is 38 of 13,275
  `uses` edges, **0.29%**.
- **The ancestor-walk defect is real and is left in place.** The analyzer emits
  `pkg.name` for an unqualified cross-file reference where `protoc` would fall through to
  an ancestor scope. Measured at **4** edges where that leaves the edge naming nothing.
  The correction is priced at **4 gained against 75 destroyed** and is not applied; all
  75 are the one shape described above, and `script/m14/protobuf-package-map-probe.mts`
  prints ten of them with their publisher counts so a reader can check the ratio rather
  than trust it.
- **The probe re-implements the specification's scope chain** rather than importing the
  analyzer's `specScopeChain`, because the probe must be able to report what the analyzer
  *did not* emit and so cannot use the analyzer's own resolution to find out. The two are
  the same order by construction; if one is edited the probe's chain must be edited with
  it, and nothing in the probe detects that drift.
- **The probe prices the walk with the decline guard in the shape that exists**, because
  that is the shape the analyzer has. The measurement that matters — 75 destroyed — is a
  consequence of that guard not firing, so a reader who believes a corrected guard would
  make the walk safe should re-run the probe with the corrected guard rather than take
  this row as the last word. The **gain** of 4 does not depend on the guard and is
  unaffected.

---

# PASS 7 — item 3 settled by implementing it, and a census that could not see a lost parse

No verdict moved. 5 emitted, 5 ruled-sound, 0 FALSIFIED; 13,275 / 40,098 / 1,561 / 4 / 1
and 54,939 through `parseFile` unchanged; 821 ok / 0 fail; 94 node types; 27/27 mutants;
8/8 fixtures. Two things are new: one instrument defect that made a number move between
runs, and one open item closed by writing the code rather than pricing it.

## The census reported `821 ok / 0 fail` on a run that lost a whole file

Four runs of `script/m14/protobuf-census.ts` on ONE commit, ONE corpus and ONE pinned wasm
(`wasm/tree-sitter-protobuf.wasm`, sha256 `4624eb6d`, checked against
`script/m14/tmp/protobuf/pin.json`) disagreed:

| | symbols through `parseFile` | edges through `parseFile` | analyzer-only |
|---|---|---|---|
| 3 of 4 runs | **41,955** | **54,939** | 1,002 |
| 1 of 4 runs | **41,945** | **54,930** | 1,011 |

The ANALYZER's totals were **41,956 / 55,941** in all four, so the divergence is on the
production side of the boundary and not in this lane's extractor. The bad run logged two
lines the good runs did not:

```
[BB-PARSE-ERR] protobuf | pb-googleapis/google/api/expr/v1beta1/source.proto | memory access out of bounds
[BB-HANG]     parser stuck 120s on .../source.proto — exiting
```

`-10 symbols / -9 edges` is that file WHOLE. `source.proto` is 62 lines and 2,154 bytes:
two messages, seven fields, all `contains`, no `uses` — so losing the whole file moves
exactly those two totals and nothing else, which is what makes the arithmetic identify it
rather than merely suggest it. The analyzer's own reading of those same bytes is 10 symbols
/ 9 `contains` edges, so the parse was fine and the PROJECTION published nothing.

`parseFile` catches the wasm fault internally and RETURNS, so `filesOk++` still runs and all
four runs printed `821 ok / 0 fail`. **A file-level ok/fail counter cannot see this class of
loss**, so the number moved between runs instead of being reported. New counter in the
census, `filesAnalyzerReadProductionPublishedNothing` — the analyzer found symbols in bytes
whose production result published none:

```
files the analyzer read and production published NOTHING for  0        <- a good run
files the analyzer read and production published NOTHING for  1        <- a bad run
    e.g. pb-googleapis/google/api/expr/v1beta1/source.proto:
        analyzer 10 symbols / 9 edges, production 0 / 0
```

Re-run until it was caught: **2 of 7** corpus-scale runs today were bad. So every
production-side count in this document carries a **±10 symbol / ±9 edge** band from this,
and the analyzer-direct figures carry none. That band is stated here rather than left for a
reader to discover by re-running.

`script/m14/tmp/protobuf/probe/parse-variance.mts` isolates the file: **40 sequential + 40
concurrent** attempts at the census's own width of 8 produced **ONE** outcome (10 symbols /
9 edges, 80/80). The fault does not reproduce without whole-corpus load, so it is a report
item for `parseFile`'s wasm handling — it catches the fault, returns an empty result, and
the caller cannot tell an empty file from a lost one.

## Item 3 was priced, and this pass wrote it: the walk is NET NEGATIVE

Pass 6 left item 3 open at *"4 gained / 75 destroyed, not a trade worth making"*, which is
a measurement of the probe's own simulation rather than of any implementation. This pass
implemented it, twice, and measured both against the corpus.

**Why the 75 was not the real cost.** protobuf's rule is C++ name lookup — take the first
scope that has a match — so a walk must not move an edge whose innermost scope already
publishes the name. The obvious implementation breaks **75** such edges, and the probe
priced it there. But **75 of 75** are published **by the referencing file itself**
(`protobuf-package-map-probe.mts`, new column `declineDecidablePerFile`), and the analyzer's
existing in-file pre-pass declines those before the walk is ever reached. The 75 measures a
walk that skipped the in-file step, not a property of the language.

**Implementation A — the message-inclusive scope chain**, which is what the pass-6 probe
simulated. It moved **95** edges. Its distinct failure: a field inside
`extend google.protobuf.FieldOptions { … }` carries scope `google.protobuf.FieldOptions`, so
a directory test over a MESSAGE scope matched `google/protobuf` and rewrote

```
grpc.gateway.protoc_gen_openapiv2.options.EnumSchema  ->  google.protobuf.EnumSchema
```

in `docker/vendor/github.com/grpc-ecosystem/grpc-gateway/v2/…/annotations.proto`. The first
name is declared in the referrer's own package. Directories mirror **packages**; a message
has no directory, so a directory test over a message scope is evidence of nothing.

**Implementation B — package scopes only**, `pkg`'s own ancestors, the package itself and the
root skipped. This is the correct restriction and it is still net negative:

| | `uses` targets binding nowhere, corpus-wide |
|---|---|
| at HEAD | **56** of 13,275 |
| with the walk | **138** of 13,275 |

86 edges lost a declaration they had; 4 gained one. `CLOSABLE-BY-ANCESTOR-SCOPE` went 4 → 0
and `NOT-CLOSABLE` went 10 → 96, which is the same arithmetic from the other end.

**The mechanism, and it is the reason no per-file guard can fix it.** A directory in the
import list cannot distinguish *"the ancestor package declares this type"* from *"my own
package declares this type, in a file whose directory I never imported"*. 3,605 of 13,275
`uses` targets name a type their own file does not declare, and the overwhelming majority are
same-package references into a sibling file — `apikeys.proto` names `Key`, which
`resources.proto` declares in the same package `google.api.apikeys.v2`. The walk cannot see
that publisher, so it fires on the wrong side of the trade for nearly every one of them.

**Settled: the walk is not taken, and the reason is a net −82 rather than a risk.** The
correct decline condition is publisher availability, which is the same project-level fact as
item 1, so items 1 and 3 are one item. The 4 edges stay unresolved and are named in the
table above rather than papered over.

`script/m14/tmp/protobuf/probe/dump-uses-targets.mts` is the instrument that found the
mechanism, and it carries a defect worth recording because it produced a wrong number first:
it keyed the dump on `(file, source)`, and an rpc emits **two** `uses` edges — request and
response — under one source id, so 1,552 rpcs collided and a diff over that key reports "the
target moved" when one of two edges did. It now numbers occurrences per source. The
authoritative figures in this section are the probe's corpus-wide binding counts, which are
computed over distinct target ids and do not depend on that key.

## Pass 7 gate table

Every gate re-run at this pass's HEAD. Nothing moved except the census, which gained a row.

| Command | Result |
|---|---|
| `npx tsc --noEmit` | no diagnostics |
| `npx tsx script/m14/run-fixtures.ts --lang protobuf` | **8 pass / 0 fail**, no baseline regressions |
| `bun run script/m14/tmp/protobuf/probe/mutant-sweep.mts` | **27 caught / 0 survived** |
| `npx tsx script/m14/protobuf-census.ts` | **821 ok / 0 fail**; 13,275 / 40,098 / 1,561 / 4 / 1; 54,939 through `parseFile`; 0 empty names; 0 bad kinds; 0 `unknown` endpoints; 0 self-loops; **0** edges under 0.7; **2 of 7 runs** lost one file's parse silently, now counted |
| `npx tsx script/m14/tmp/protobuf/probe/parse-variance.mts --n=40` | **1** distinct outcome in **80** attempts (10 symbols / 9 edges) — the fault needs corpus load |
| `npx tsx script/m14/protobuf-construct-probes.mts` | **94** node types; all 5 rulings re-probed and still reading **0** |
| `npx tsx script/m14/protobuf-adversarial.mts` | 14 probes; 628,758 nodes, **0** without a published id; `uses` corpus-wide **99.58%**; heuristic ratio **0** |
| `npx tsx script/m14/protobuf-ruling-table-proof.mts` | run **c**: `emitted 5/10 ruled-sound 5 FALSIFIED 0`, exit 0. run **b**: **FALSIFIED 2** |
| `npx tsx script/m14/protobuf-incoming-audit.mts` | 821 parsed / **0 failed / 0 degraded**; 1,764 ambiguous, 52 unbound, 4 hopeless; 38,551 declarations, 37,113 (96.27%) with an inbound edge |
| `npx tsx script/m14/protobuf-package-map-probe.mts` | **56** = 38 + 4 + 4 + 10; the walk is **4 gained / 86 lost**, net **+82** unresolvable |
| `npx tsx script/m14/firing-check.ts --files 120 protobuf` | **3/10 fired, 2,069 edges, 10/120 files, 0 degraded** |
| `npx tsx script/m14/incoming-check.ts protobuf <40 files>` | `contains` unresolved **2,879 → 0**; `uses` unresolved **635 → 55** |
| `npx tsx script/m12/verify-regex-census.ts` | exits 1 on 18 MISSING / 25 STALE, **0** rows naming this lane |
| `npx tsx script/m14/verify-honesty.ts` | exits 6 on **22 failures, 0 naming a protobuf path** |
| `bun run script/m14/verify-doc-truth-emissions.ts --no-write` | `FALSE_NEGATIVE=7 FALSE_POSITIVE=0`, none in this lane's rows |

## Declared limitations, pass 7

- **Every production-side count in this document has a ±10 symbol / ±9 edge run-to-run
  band**, measured at 2 of 7 corpus-scale runs, and the band is silent: the run reports
  `821 ok / 0 fail`. The analyzer-direct counts do not carry it. `parseFile` returns an
  empty result for a file whose wasm parse threw and the caller cannot distinguish that
  from an empty file; fixing it means `parseFile` reporting the fault, which is
  `src/ast/pool-worker.ts` and therefore not this lane's to edit.
- **No verdict in this document is backed by an independent implementation.** > **PASS 8:
  > `uses` now is.** `protoc` 36.2 judges 11,250 of its edges at 99.627% agreement.
  > Four DERIVATION findings remain — `contains`, `imports`, `exports`, `overrides`.
  > This bullet is pass 7's and is kept as written; the limitation it states is now
  > true of four types rather than five. The mutant battery and the hand-derived expectations
  are what stand in for an oracle, and both share this lane's reading of one patched grammar.
- **The `uses` resolution figures are population-dependent and three of them are quoted with
  different denominators on purpose** — per-file 72.84%, corpus-wide 99.58%, and 88.57% to
  exactly one declaration. Comparing any of them to another lane's single figure compares
  two different questions.
- **The 38 and the 4 stay open**, and the reason is now measured rather than asserted: both
  need to know which package a file declares, and `parseFile` is handed one file.
- **The corpus is 18 repositories and it is not the language.** `descriptor.proto` is vendored
  into four of them, which is what makes 2,702 ids ambiguous corpus-wide; a corpus with one
  copy would report 0 ambiguity and would be less informative, not more correct.

---

# PASS 8 — an independent implementation at last, and one real defect it found

No verdict moved. 5 emitted, 5 ruled-sound, 0 FALSIFIED; 13,275 / 40,098 / 1,561 / 4 / 1
and 54,939 through `parseFile` unchanged; 821 ok / 0 fail; 94 node types; 28/28 mutants;
9/9 fixtures. What is new is that **one of the five DERIVATION findings is now paid
down by something that is not this lane**, and that it found a defect six earlier
passes measured the symptoms of without being able to name the cause.

## The oracle: protoc, adjudicating every `uses` target

Passes 1–7 each declared the same limitation in the same words: *"No verdict in this
document is backed by an independent implementation."* Every resolution figure quoted
for this lane — 72.87% per-file, 99.58% corpus-wide, 88.57% to exactly one declaration
— was computed by resolving an emitted name against **the analyzer's own id set**. A
grammar bug shared by the extractor and the checker is invisible to both, and this
lane had no other checker.

`protoc` is the reference implementation and is not that. Handed a file it emits a
`FileDescriptorProto` in which **every message-typed field's `type_name` is an
absolute, fully qualified, resolved name** — `protoc` has already run the C++ name
lookup, and it is the same value it reads when it links a descriptor. Agreement is
exact string equality after the leading dot. The two sides share no code: one is a
vendored patched tree-sitter grammar, the other is the C++ compiler.

`script/m14/tmp/protobuf/probe/protoc-oracle.py`. `libprotoc 36.2`, run over the
821-file corpus:

| | |
|---|---|
| files carrying `uses` edges | **675** |
| compiled by protoc | **640** |
| protoc REJECTED | **35**, every cause named below |
| **edges judged** | **11,250** |
| **AGREE** | **11,208 — 99.627%** |
| **WRONG-NAME** | **42** |
| of which map fields | 351, compared on the entry's VALUE type |
| of which rpc request/response | 2,682, compared as an unordered pair |
| NOT-A-TYPE, excluded | 909 |
| INDISTINCTUISHABLE, excluded | 17 |
| UNRESOLVED, file did not compile | 1,099 |

**All 42 disagreements are one shape**: the emitted name is `protoc`'s with a package
prefix missing. 31 in consul, 6 in containerd, 4 in `plugin.proto`, 1 in
kubernetes. That is the ancestor-package walk — a defect this lane has measured four
times and declined to fix per-file because the correction prices at net −82. What
changed is its standing: it was an inference from directory layout, and it is now
**confirmed by the reference compiler, edge by edge, with the 42 named in
`oracle36-AFTER.json`**.

The 35 rejections are named rather than dropped: 16 `Edition 2026 is later than the
maximum supported edition 2024`, 13 an import path no directory in this corpus
provides (`github.com/docker/swarmkit/api/types.proto`, `xds/data/orca/v3/…` — real
vendor gaps in the corpus, not analyzer failures), 3 `Expected ";"` in fixtures that
do not compile, 2 `opaqueany.Any is not defined`, 1 an unknown option.

## The defect: a nested `extend` resolved against the type it extends

**The oracle found this, and the analyzer's own instruments had not.** The A/B probe
`script/m14/tmp/protobuf/probe/scope-fix-ab.mts` was written to price a candidate fix
and instead located the defect; the oracle is what proved the fix right.

`extend Foo { … }` adds the block's members to `Foo`. It does **not** open a scope: a
type written inside the block is looked up from where the block is **written**. The
analyzer carried one value for both questions, so the resolver was handed the extended
type as the scope of every member of the block — a type the language never made a
scope of.

The shape is the reference implementation's own.
`pb-reference/src/google/protobuf/unittest_custom_options.proto:295-300`:

```proto
message ComplexOptionType2 {
  message ComplexOptionType4 {
    extend google.protobuf.MessageOptions {
      optional ComplexOptionType4 complex_opt4 = 7633546;
```

The analyzer emitted `proto2_unittest.ComplexOptionType4`. `protoc` reports that
field's type as `proto2_unittest.ComplexOptionType2.ComplexOptionType4`. The emitted
id is published by **no file in any repository in the corpus** — it is one of the 23
targets pass 6 priced and called unclosable per-file, and the reason it read that way
is that the cause is not a missing map at all.

`Ctx` now carries `scope` — the lexical position — separately from `owner` — the
extended type. The two are equal everywhere else: a message, enum, service, group body
and oneof each set both to the declaration they open. **`extend` is the only site that
separates them, and it is the only site that changed.**

| | before | after |
|---|---|---|
| `uses` targets moved (A/B, 821 files, 13,275 edges each arm) | — | **6** |
| edges added or removed | — | **0** |
| edge counts (uses / contains / imports / exports / overrides) | 13,275 / 40,098 / 1,561 / 4 / 1 | **unchanged** |
| symbols, analyzer-direct / through `parseFile` | 41,956 / 41,955 | **unchanged** |
| `uses` both-ends, production ids | 72.84% | **72.87%** |
| self-loops / empty names / bad kinds / `unknown` endpoints | 0 / 0 / 0 / 0 | **0 / 0 / 0 / 0** |
| **oracle WRONG-NAME** | **47** | **42** |
| **oracle AGREE** | **11,203 — 99.582%** | **11,208 — 99.627%** |
| oracle verdict flips | — | **5, all WRONG-NAME → AGREE, 0 new** |

The 5 flips, each a case where `protoc` names a nested declaration the pre-fix
analyzer could not see:

```
proto2_unittest.ComplexOptionType2.ComplexOptionType4
proto2_unittest.TestExtensionOrderings2.TestExtensionOrderings3
edition_unittest.TestExtensionOrderings2.TestExtensionOrderings3
proto2_unittest.TestNestedExtension.OptionalGroup_extension
edition_unittest.TestNestedExtension.OptionalGroup_extension
```

### The sixth moved edge, and why the fixture needs two rows

The 6th is in `unittest_delimited.proto`, where `protoc` reports **two declarations
under one owner-qualified name** and the oracle records INDISTINCTUISHABLE rather than
guessing. Read by hand from `protoc`'s descriptor, it answers
`editions_unittest.LengthPrefixed` — the post-fix emitted name. That file is the
reference implementation's own test of exactly this question:

```proto
message LengthPrefixed { … }              // editions_unittest.LengthPrefixed
message TestDelimited {
  message LengthPrefixed { … }            // …TestDelimited.LengthPrefixed
  LengthPrefixed lengthprefixed = 1;
}
extend TestDelimited {
  LengthPrefixed lengthprefixed = 1004;   // protoc: editions_unittest.LengthPrefixed
}
```

The `extend` block is at **file scope**, so C++ lookup from `editions_unittest` finds
the file-scope declaration and stops; `TestDelimited` is not an enclosing scope of a
file-scope extend block. The pre-fix analyzer, handed the extended type as the scope,
answered the nested one.

**This is why the fix is not "prefer the innermost declaration."** That rule passes
the `ComplexOptionType4` case and fails this one. `validation/m14/fixtures/protobuf/nested-extend-scope`
asserts both directions, forbids the pre-fix answer for each, and adds an
ordinary-field control so neither direction may break in-file resolution for nested
types. Both rows are adjudicated by `protoc` on the fixture file itself:

```
FILE-SCOPE extensions:
   which_twin: extendee=.nse.demo.Dual  type_name=.nse.demo.Twin
NESTED extensions of nse.demo.Nest.Leaf:
   leaf_ref:   extendee=.google.protobuf.FieldOptions  type_name=.nse.demo.Nest.Leaf
```

### Why the unresolved-edge count UNDERSTATES this fix by 2

`protobuf-incoming-audit.mts` reports `uses` unbound **52 -> 49**. The oracle found
**5** flips. Both are right, and the gap between them is the most useful thing in this
pass.

Three of the five pre-fix names were published by **no** file
(`proto2_unittest.ComplexOptionType4`, `proto2_unittest.TestExtensionOrderings3`,
`edition_unittest.TestExtensionOrderings3`), so they appear as dangling and the count
moves. The other two were **published ids naming a real declaration that is not the
one written** — `unittest.proto` declares `OptionalGroup_extension` twice, at file
scope (line 520) and nested in `TestNestedExtension` (line 580), and the extension at
line 573 writes the bare name from inside `TestNestedExtension`. `protoc` takes the
nested one; the pre-fix analyzer took the file-scope one. So those edges **resolved,
and resolved wrong**: they never appear in an unresolved count at all, and the only
instrument that can see them is one that asks `protoc` what the declaration was.

This is the workstream's own warning — *"a name collision becomes a wrong refactor"* —
found inside this lane, and it is the concrete argument for judging emitted names
rather than counting unresolved ones. An unresolved-target rate is a floor on
correctness, never a measure of it: **2 of the 5 real defects here were invisible to
it, and a lane that reported only that rate would have shown this fix as worth 3.**

Ownership is unchanged and asserted on both extension members — still the **extended**
type with `metadata.viaExtension` — so a one-sided fix that moved the resolution scope
by also moving ownership fails on a `contains` row rather than passing. The new
fixture **FAILS on the pre-fix analyzer** (verified by stashing the fix and re-running),
so it discriminates rather than merely passing.

## Four instrument defects, each of which produced a wrong number first

The oracle is only worth its verdict if the oracle is right, and it was wrong four
times before it was right. Each defect is recorded because each one had already
produced a number this lane would otherwise have reported.

**1 — Extensions are not fields.** `protoc` keeps an `extend` block's members in the
FILE's `extension` list, and a **nested** extend block's members in the **enclosing
message's** list. Reading only `message_type[].field` skipped every extension field in
the corpus — 3,635 edges into NOT-A-TYPE — and since a nested-extend reference can
only occur inside an `extend` block, the oracle reported the pre-fix and post-fix
analyzers as **identically correct** while they differ on 6 edges. The read that
exposes it: `protoc` on `unittest_custom_options.proto` lists 48 top-level extensions
and `complex_opt4` is not among them, and it appears instead under
`proto2_unittest.ComplexOptionType2.ComplexOptionType4`.

**2 — A key collision is not a verdict.** Two declarations share one owner-qualified
name on *both* sides whenever a message declares `T x = 1` and an `extend` of that
message declares `T x = 1004`. `unittest_delimited.proto` has three such pairs —
`lengthprefixed`, `grouplike`, `messageimport`. The analyzer disambiguates them with a
`#property` suffix; `protoc` has no such suffix and keys both to `owner.name`.
Comparing them pairwise by dict order produced a WRONG-NAME against whichever row
landed last. An edge is now judged **only when the pairing is 1:1**; otherwise every
edge on that key is INDISTINCTUISHABLE and excluded from the rate. Seventeen edges are
excluded this way and **reported**, because an unjudged edge named is information and
a wrongly judged one is not. `probe/extend-member-id-collision.mts` confirms the
analyzer side independently: **0 of 821** files publish any id twice.

**3 — An rpc's request and response are not fields.** `protoc` stores them on the
METHOD as `input_type`/`output_type`. They are judged as an **unordered pair**
deliberately: the analyzer writes request before response and `protoc` stores input
before output, so matching by position would make the oracle agree with the analyzer
by agreeing about emission order rather than by evidence. 2,682 edges.

**4 — A map field's declared type is its synthesized entry message.** For
`map<string, ListValue> api_tags = 1;` `protoc` reports `api_tags`'s `type_name` as
`Owner.ApiTagsEntry`, a type nobody wrote and this analyzer does not publish.
Comparing against that reported **all 351 map fields wrong**, which was wrong about
which: the analyzer deliberately emits the map's **value** type, because
`map<string, ListValue>` means the field holds ListValues. Map fields are therefore
compared against the map entry's own `value` field `type_name`, which tests the
analyzer's convention against `protoc`'s instead of against a type neither chose.

Two instrument limits, stated rather than worked around:

- **Include roots are discovered as a fixpoint from `protoc`'s own diagnostics.** When
  `protoc` says `<import>: File not found`, that import is resolved to the directory
  that provides it and the compile is retried; the file's own ancestors come first, so
  a repository's own copy of a vendored file wins. Handing `protoc` all **611**
  corpus directories holding a schema was tried first and made the result **worse** —
  **542** files compiled against **570** with repository roots alone — because `protoc`
  takes the first root providing a path and `descriptor.proto` is vendored into four
  repositories here. 32 include-root choices were genuinely ambiguous; the first
  candidate is taken and **each is recorded** in `ambiguousRootChoices`.
- **The `grpc_tools` bundled build is `libprotoc 35.1`, which rejects edition 2026.**
  "Edition 2026 is later than the maximum supported edition 2024" — and **16** corpus
  files declare that edition, **including every file carrying a nested-extend
  reference**. A 35.1 oracle silently cannot adjudicate the case this fix exists for:
  at 35.1 the pre-fix and post-fix arms were identical at 42 WRONG-NAME, and the fix
  looked like it had changed nothing. `--protoc` selects the binary.

## The band on every production-side count was understated by 5×

Pass 7 measured the silent parse loss as *"2 of 7 corpus-scale runs, one 62-line file
whole"* and left a **±10 symbol / ±9 edge** band. Both numbers were wrong.

Six losses were observed in `pb-googleapis/google/api/expr/`, which is a locality
hypothesis, and `probe/lost-parse-locality.mts` was built to test it — with a control,
because a locality claim with no complement is a coincidence of sample size. **The
control falsified it**: `docker/vendor/github.com/containerd/containerd/api/events/task.proto`
lost its parse under the same load. The same 11 `expr/` files parsed **deterministically
6 rounds of 6 in isolation** (367 symbols / 518 edges every time), so the fault needs
corpus-scale load and is not a property of any one file.

| | pass 7 said | measured |
|---|---|---|
| corpus-scale rounds with a loss | 2 of 7 (29%) | **9 of 19 (47%)** |
| distinct files ever lost | 1 | **7, across 5 repositories** |
| files lost in one round | 1 | **up to 2** |
| worst single round | −10 symbols / −9 edges | **−69 symbols / −100 edges** |
| spread on the symbol total | ±10 | **69** (41,886 – 41,955) |
| spread on the edge total | ±9 | **100** (54,839 – 54,939) |
| localized to one directory | — | **NO — falsified by its own control** |

Every production-side count in this document therefore carries a **−69 symbol / −100
edge** band, not ±10/±9, and the analyzer-direct figures carry none. The clean-run
totals this document quotes are the reproducible ones: **41,955 symbols / 54,939
edges** through `parseFile`, reached on 10 of 19 rounds.

## All 23 unresolved targets, every one, with their candidates

Passes 5 and 6 reported **52** unbound and **4** hopeless `uses` targets. The audit
stored 5 examples of each — enough to show a shape, not enough to settle whether the
52 share one cause or fifty-two. `probe/unpublished-uses-targets.mts` prints all of
them: **23 distinct targets carrying 55 edges**, 20 name-exists-unbound (**51
edges**) and 3 hopeless (**4**).

Classified by what the corpus says the reference should have been, this is where the
number stops being one number:

| class | targets | edges | what closes it |
|---|---|---|---|
| **ancestor-package prefix missing** — `common.EnterpriseMeta` → `hashicorp.consul.internal.common.EnterpriseMeta` | 12 | **33** | the include-root map (item 1). **Now oracle-confirmed**, not inferred from directory layout |
| **vendor-rewrite** — `NodeSpec.Membership` → `docker.swarmkit.v1.NodeSpec.Membership`, referenced from a file vendored at `moby/swarmkit/v2` | 2 | **4** | the vendor map (item 2) |
| **nested declaration, lexical scope** — the shape pass 8 fixed | 3 | **3** | **CLOSED** |
| **fixture that references what it never declares** — `sls.asfd.asfd.CustomType`, `sls.asfd.asfd.JsonFormat`, `github.com.hashicorp.go.kms.wrapping.v2.types.BlobInfo` | 3 | **3** | nothing; `protoc` rejects or does not define them |

Candidates per target, which is what tells the classes apart: **4 targets have exactly
one** candidate (a rename from binding), 5 have two, 2 have three, 3 have four, and
the largest is `status.Status` with **34** — a name so common in this corpus that no
per-file rule could pick a winner. `common.EnterpriseMeta` alone accounts for **16
edges** and has **18** candidates.

**This is the honest answer to "what reaches a declaration": 33 of the 55 edges are one
defect, oracle-confirmed, and all 33 are closed by the same project-level map. The lane
cannot supply it — `parseFile` is handed one file and told nothing about include roots —
and that is why it is reported as an item rather than fixed.**

## DERIVATION findings: 5 → 4

`uses` is no longer one. 11,250 of its edges are now adjudicated by an implementation
that shares no code with this one, and the 42 it rejects are named. The remaining
**four** are `contains`, `imports`, `exports` and `overrides`:

| type | edges | what an oracle would have to be |
|---|---|---|
| `contains` | 40,098 | read `FileDescriptorProto`'s `nested_type` / `field` / `extension` nesting — available from the same descriptor the oracle already parses, and not yet written |
| `imports` | 1,561 | compare `dependency` against the `imports` edge set — likewise available, not yet written |
| `exports` | 4 | compare against `public_dependency` — likewise |
| `overrides` | 1 | the slot-restatement rule; `protoc` has no concept of it, since protobuf does not override |

The first three are **cheap and the descriptor is already in hand** — the oracle writes
a `FileDescriptorProto` today and reads only fields and methods out of it. That they are
not written is a statement about this session, not a structural obstacle, and it is the
first work item for whoever picks this lane up. `overrides` is different in kind: the
construct is a field **slot** being restated and `protoc` has no opinion about slots at
all, so its oracle would have to be written from the specification rather than read off
a descriptor.

`imports` and `exports` endpoints are module paths by design and resolve 0% against
symbols; that is unchanged and remains correct rather than a defect.

## Pass 8 gate table

| Command | Result |
|---|---|
| `npx tsc --noEmit` | no diagnostics |
| `npx tsx script/m14/run-fixtures.ts --lang protobuf` | **9 pass / 0 fail**; the new fixture FAILS on the pre-fix analyzer |
| `bun run script/m14/tmp/protobuf/probe/mutant-sweep.mts` | **28 caught / 0 survived** |
| `npx tsx script/m14/tmp/protobuf/probe/scope-fix-ab.mts` | 821 files, 13,275 edges each arm, **6 moved, 0 added, 0 removed** |
| `npx tsx script/m14/tmp/protobuf/probe/nested-extend-scope.mts` | **PASS** — 3 shapes, ownership asserted unchanged |
| `npx tsx script/m14/tmp/protobuf/probe/protoc-oracle.py --protoc …/protoc` | **11,250 judged, 11,208 AGREE (99.627%), 42 WRONG-NAME**; before-arm 47 |
| `npx tsx script/m14/tmp/protobuf/probe/lost-parse-locality.mts --scope=rest` | **LOCALITY FALSIFIED** — control lost `docker/…/events/task.proto` |
| `npx tsx script/m14/tmp/protobuf/probe/lost-parse-locality.mts --scope=expr` | **0 of 6 rounds**, deterministic — the fault needs corpus load |
| `npx tsx script/m14/tmp/protobuf/probe/lost-parse-locality.mts --scope=all` | 7 rounds, **5 with a loss, 2 files in one round, 5 repositories** |
| `npx tsx script/m14/tmp/protobuf/probe/unpublished-uses-targets.mts` | **23 targets / 55 edges**, every one named: 20 + 3 |
| `npx tsx script/m14/tmp/protobuf/probe/extend-member-id-collision.mts` | **0 of 821** files publish any id twice |
| `npx tsx script/m14/protobuf-census.ts` | 821 ok / 0 fail; 13,275 / 40,098 / 1,561 / 4 / 1; 54,939; 0 empty names; 0 bad kinds; 0 `unknown`; 0 self-loops; **0** under 0.7 |
| `npx tsx script/m14/protobuf-construct-probes.mts` | **94** node types; all 5 rulings re-probed and still reading **0** |
| `npx tsx script/m14/protobuf-ruling-table-proof.mts` | run **c**: `emitted 5/10 ruled-sound 5 FALSIFIED 0`, exit 0 |
| `npx tsx script/m14/firing-check.ts --files 120 protobuf` | **3/10 fired, 2,069 edges, 10/120 files** — unchanged, and pass 3's part 1 is its diagnosis |

## Declared limitations, pass 8

- **One of five types is oracle-checked and four are not.** `uses` is adjudicated by
  `protoc` at 99.627% over 11,250 edges. `contains` (40,098), `imports` (1,561),
  `exports` (4) and `overrides` (1) are compared against nothing but hand-derived
  expectations and the mutant battery. The first three are readable from the
  descriptor the oracle already parses and **are simply not written yet**; saying so
  is more useful than implying the work is hard.
- **The oracle's 1,099 UNRESOLVED edges are edges nobody has checked.** They sit in 35
  files `protoc` rejects, 16 of them for declaring edition 2026. A larger `protoc` may
  reject them for a different reason, or compile them and disagree; neither is known.
- **The oracle judges names, not graph shape.** It cannot see an edge that is missing,
  only one that is misnamed. A reference the analyzer never emits is invisible to it,
  and the construct probes remain the only instrument for that.
- **The 42 remaining disagreements are left in place.** They are one defect, oracle-
  confirmed, closed only by a project-level include-root map that `parseFile` is never
  told. Pass 7 measured the per-file correction at net −82 and pass 8 has nothing that
  changes that number — it only establishes that the defect is real, which the four
  earlier passes had inferred.
- **`include_roots` is `protoc`-driven, so the oracle's verdicts depend on include
  roots it discovered rather than roots the projects declare.** 32 choices were
  ambiguous and each is recorded, but a corpus whose vendored copies disagree could
  adjudicate a file against a schema it never read. This is the same project-level
  fact as the analyzer's own open item, approached from the other side.
- **Every production-side count carries a −69 symbol / −100 edge band**, measured at 9
  of 19 corpus-scale rounds, and the band is silent: the run reports `821 ok / 0 fail`.

---

# PASS 9 — the whole battery at merged HEAD, and a pass-8 headline that does not reproduce

Passes 1–8 measured on a branch 90 commits behind `analyzers/ontology-laptop-b`, and two
of those commits change the instruments rather than the lane. So this pass merged the
base branch (`f8f1f87ac`, clean, no conflict in any file this lane owns) and re-ran
every gate rather than re-publishing pass 8's numbers.

**What the merge changed underneath the measurements.**

| shared file | delta | effect on this lane's numbers |
|---|---|---|
| `src/ast/pool-worker.ts` | **+26** | four bash metadata keys (`isExported`, `isImplicitBinding`, `bindingSite`, `isArray`). **No protobuf key is involved**, and the census below is byte-identical to pass 8's |
| `script/m14/firing-check.ts` | **+74** | now hashes the analyzer before and after the walk (`analyzerDigest`, `analyzerStableDuringRun`) and **names** each degraded file. It reported `stable` for this lane |
| `script/m14/incoming-check.ts` | **+49** | not run: this lane's own `protobuf-incoming-audit.mts` answers the same question with the corpus partition attached |
| `script/m14/ontology-coverage-gate.ts` | **+6** | **`script/m14/protobuf-ruled.ts` is now wired in.** See below — this is the §8 item pass 4 asked for, applied by the supervisor |

## §8 item 1 is closed; one line in a shared file is what remains

Passes 4 and 5 each reported two shared-file items. Item 1 was *"wire
`PROTOBUF_RULED` into `ontology-coverage-gate.ts`"*, on the evidence that the gate
exited **2** with the message `no RULING TABLE for protobuf`, so this lane's five
rulings had never been read by the arbiter.

**That is no longer the state.** At merged HEAD the untouched gate runs, prints all ten
rows with `Written ruling: script/m14/protobuf-ruled.ts (RULED_BY_LANG.protobuf)` on
every RULED row, and exits **1** rather than 2:

```
$ npx tsx script/m14/ontology-coverage-gate.ts protobuf
calls         FALSIFIED    NOT EMITTED, but the grammar DOES produce function_definition
instantiates  FALSIFIED    the construct occurs 1x … WRONG GRAMMAR: this probe was handed
                          a tree whose root node is `program`, not `source_file`
emitted 5/10   ruled-sound 3   FALSIFIED 2   ruled-without-justification 0
```

Both FALSIFIED rows are the **same single cause** and it is item 2: `protobuf` is still
absent from `LANGS` in `script/m14/differential.ts`, so the gate selects its wasm with
`(LANGS as any)[LANG]?.wasm ?? "tree-sitter-bash.wasm"` and hands both instruments the
**bash** grammar. `function_definition` is a real bash node type, and a `program` root is
not `source_file`. `grep -c protobuf script/m14/differential.ts` → **0** occurrences.

`script/m14/protobuf-ruling-table-proof.mts` proves the distinction mechanically rather
than by assertion: it splices the entry into a **derived copy** of the shared file, runs
the real gate, and deletes the copy.

| run | wiring | result |
|---|---|---|
| **(a)** | gate as shipped (ruling table now wired) | `emitted 5/10 ruled-sound 3 FALSIFIED 2`, **exit 1** |
| **(b)** | + `protobuf-ruled`, `LANGS` untouched | `emitted 5/10 ruled-sound 3 FALSIFIED 2`, **exit 1** |
| **(c)** | + `protobuf` added to `LANGS` | `emitted 5/10 ruled-sound 5 FALSIFIED 0`, **exit 0** |

So the lane's own §8 list is now **one line**, not two:

> `script/m14/differential.ts` — add to `LANGS`:
> `protobuf: { wasm: "tree-sitter-protobuf.wasm", analyzerFile: "real-protobuf-analyzer", className: "RealProtobufAnalyzer", ext: "proto" },`
> Why: until this exists, both of the arbiter's instruments read bash's grammar and
> report two of this lane's five rulings as FALSIFIED. All four values are already
> carried at `script/m14/run-fixtures.ts:91`, so this copies an existing value rather
> than inventing one. Proof it is sufficient and necessary: runs (b) and (c) above.

## The pass-8 headline that does not reproduce: 23 targets / 55 edges → 20 / 53

Pass 8's section *"All 23 unresolved targets, every one, with their candidates"* opens
with **23 distinct targets carrying 55 edges**, 20 name-exists-unbound (51 edges) and 3
hopeless (4). Re-run at merged HEAD, `probe/unpublished-uses-targets.mts` reads:

| | pass 8 recorded | measured at merged HEAD |
|---|---|---|
| distinct unpublished `uses` targets | 23 | **20** |
| name-exists-unbound | 20 targets / 51 edges | **17 targets / 49 edges** |
| hopeless | 3 targets / 4 edges | **3 targets / 4 edges** |
| total | 23 / 55 | **20 / 53** |

**The corpus did not move, and that is measured rather than assumed.** `find … -name
'*.proto' -newermt '-30 hours'` returns 215 files, which looks alarming until the mtimes
are read: all five repositories carrying them (`boundary` 127, `consul` 33, `nomad` 10,
`vault` 24, `waypoint` 21) were written at **2026-10-03 07:02–07:03**, which is the clone
pass 2 recorded, `git status --porcelain` is empty in all five, and every HEAD predates
it (`pb-grpc` Sep 28, `consul` Oct 1, `boundary` Sep 28). 821 files in 18 repositories,
as in every pass since 2.

**So the cause is inside this lane, and it is the same class of defect pass 6 and pass 7
each found in an earlier pass's own prose: a headline measured before a fix, with the
prose beside it already describing the post-fix state.** Pass 8's own class table lists
the third row as `nested declaration, lexical scope — 3 targets / 3 edges — **CLOSED**`.
The table was written post-fix; the sentence above it, carrying the totals, was not
restated. 23 − 3 = 20 and 55 − 2 = 53, and the two arithmetic results agree with the
measurement only if the third class carried 2 edges rather than the 3 the table claims.
**The table's per-class edge count is the wrong one**, and the honest form is the measured
one.

One classification was wrong as well, in the opposite direction — a target moved *into*
the resolvable set:

| target | pass 8 called it | measured | candidates |
|---|---|---|---|
| `sls.asfd.asfd.JsonFormat` | hopeless — *"a fixture that references what it never declares"* | **name-exists-unbound** | **2** — `google.protobuf.FeatureSet.JsonFormat`, in `pb-reference/src/google/protobuf/descriptor.proto` and in `dart-sdk/…/protobuf_handler/protos/google/protobuf/descriptor.proto` |
| `xds.data.orca.v3.OrcaLoadReport` | **not listed** | **hopeless, 2 edges** | 0 — `pb-grpc/src/proto/grpc/testing/{xds/v3/orca_service,echo_messages}.proto` reference an xDS type that pb-grpc does not declare |

`JsonFormat` was never hopeless: a declaration carrying that leaf name exists in the
corpus twice over, so naming it as a fixture that declares nothing was a claim about the
corpus made without reading it. That is the failure the empty-`candidates` column should
have caught, and the column exists.

Every one of the 20 targets, with its edge count and candidate count:

| edges | candidates | target |
|---|---|---|
| **16** | 18 | `common.EnterpriseMeta` |
| 6 | 7 | `common.RaftIndex` |
| 4 | 5 | `common.Locality` |
| 4 | 9 | `types.Platform` |
| 3 | 1 | `NodeSpec.Membership` |
| 3 | 4 | `types.Metric` |
| 3 | 4 | `google.protobuf.compiler.FileDescriptorProto` |
| 1 | 1 | `connect.IssuedCert` |
| 1 | 1 | `NodeSpec.Availability` |
| 1 | 2 | `connect.CARoots` |
| 1 | 2 | `common.QueryMeta` |
| 1 | 2 | `sls.asfd.asfd.JsonFormat` |
| 1 | 3 | `grpc.testing.duplicate.EchoResponse` |
| 1 | 3 | `google.protobuf.compiler.GeneratedCodeInfo` |
| 1 | 4 | `grpc.testing.duplicate.EchoRequest` |
| 1 | 12 | `config.Config` |
| 1 | 34 | `status.Status` |
| **1** | 0 | **hopeless** `sls.asfd.asfd.CustomType` |
| **2** | 0 | **hopeless** `xds.data.orca.v3.OrcaLoadReport` |
| **1** | 0 | **hopeless** `github.com.hashicorp.go.kms.wrapping.v2.types.BlobInfo` |

`status.Status` still has **34** candidates, so no per-file rule can pick a winner for it
— which is why the fix for these 33 edges is a project-level include-root map and not a
line in this analyzer. **49 edges unbound + 4 hopeless = 53**, and that is the figure
`script/m14/protobuf-incoming-audit.mts` reports independently in its own partition
(`uses … unbound 49  hopeless 4`), from a different code path. Two instruments, one
number.

## The band, re-measured, and caught inside a single session

`probe/lost-parse-locality.mts --scope=all --rounds=8` at merged HEAD:

| | pass 8 (19 rounds) | this pass (8 rounds) |
|---|---|---|
| rounds with ≥1 lost file | 9 of 19 (47%) | **3 of 8 (38%)** |
| symbol spread | 69 (41,886–41,955) | **53 (41,902–41,955)** |
| edge spread | 100 (54,839–54,939) | **76 (54,863–54,939)** |
| distinct files ever lost | 7, across 5 repositories | **5** |
| losses outside `pb-googleapis/google/api/expr/` | — | **4 of 5 — locality still falsified** |
| worst round | −69 symbols / −100 edges | **−53 / −76** |

The clean-run totals reproduce exactly: **41,955 symbols / 54,939 edges**, and the
census below read those numbers on its first attempt. The pass-8 band of −69 / −100
still bounds this observation, and a smaller sample cannot be expected to reach the
maximum a larger one found.

**The band was also caught red-handed inside this one session, which is the reason it is
worth a table rather than a footnote.** Two gate invocations, minutes apart, at the same
commit, on the same 821 files:

| invocation | `uses` | `contains` | `imports` | sum | reading |
|---|---|---|---|---|---|
| `protobuf-ruling-table-proof.mts` run (c) | **13,267** | **40,072** | **1,559** | 54,898 | a round that lost files: **−8 / −26 / −2 = −36 edges** |
| `ontology-coverage-gate.ts protobuf` | **13,275** | **40,098** | **1,561** | 54,934 | a clean round |

Both report `821 admitted files` and neither reports a fault, because the loss is a wasm
`memory access out of bounds` that the pipeline turns into an empty parse rather than an
error. **The verdict counts quoted anywhere in this document are the clean ones, and a
reader who re-runs a gate and gets 13,267 instead of 13,275 has found this, not a
regression.** `exports` (4) and `overrides` (1) were identical in both, which is what one
would expect of a loss that costs whole files rather than whole types.

## Every pass-8 number, re-measured at merged HEAD

| measurement | pass 8 | merged HEAD | moved? |
|---|---|---|---|
| census | 821 ok / 0 fail | **821 ok / 0 fail** | no |
| symbols / edges through `parseFile` | 41,955 / 54,939 | **41,955 / 54,939** | no |
| `uses` / `contains` / `imports` / `exports` / `overrides` | 13,275 / 40,098 / 1,561 / 4 / 1 | **13,275 / 40,098 / 1,561 / 4 / 1** | no |
| both-end resolution, `uses` | 72.87% | **72.87%** (9,673 / 13,275) | no |
| both-end resolution, `contains` | 99.22% | **99.22%** (39,786 / 40,098) | no |
| edges under 0.7 confidence | **0** | **0** | no |
| empty names / bad kinds / `unknown` endpoints / self-loops | 0 / 0 / 0 / 0 | **0 / 0 / 0 / 0** | no |
| node types observed / declared | 94 / 117 | **94 / 117** | no |
| `block_lit` by-parent histogram | `{constant: 1909}` | **`{constant: 1909}`** | no |
| `instantiates` construct occurrences | 0 | **0** | no |
| `firing-check --files 120` | 3/10, 2,069 edges, 10/120 files | **3/10, 2,069 edges, 10/120 files**, `analyzerDigest stable` | no |
| arbiter's sample absent from disk | 110 of 120 | **110 of 120** | no |
| incoming: ambiguous / unbound / hopeless on `uses` | 1,461 / 49 / 4 | **1,461 / 49 / 4** | no |
| `protoc` oracle | 11,250 judged, 11,208 agree, 42 wrong | **11,250 judged, 11,208 agree (99.6267%), 42 wrong** | no |
| store binding (40 files) | 3,075 edges, 3,012 walkable, 2,977 provable | **3,075 / 3,012 (97.95%) / 2,977 (96.81%)** | no |
| scope-fix A/B | 6 moved, 0 added, 0 removed | **6 moved, 0 added, 0 removed** | no |
| duplicate published ids | 0 of 821 | **0 of 821** | no |
| mutants | 28 caught / 0 survived | **28 caught / 0 survived** | no |
| fixtures | 9 pass / 0 fail | **9 pass / 0 fail** | no |
| m12 regex census, protobuf rows | 0 | **0**, and the gate now reports `regex census gate PASSED` | no |
| **unpublished `uses` targets** | **23 / 55** | **20 / 53** | **YES — see above** |

Twenty-four of twenty-five reproduced. The one that moved moved because the earlier
number was stale, not because the corpus or the analyzer changed, and both facts are
measured above rather than argued.

**Two stale counts remain in earlier sections of this document and are corrected by this
one**, since a reader meets them first:

- **§Pass 2 / §Pass 3 / §Pass 4 gate tables** record the raw arbiter as *exit 2 — "no
  RULING TABLE for protobuf"*. It now exits **1** and rules; see the table above.
- **§Still not settled** says *"26 mutants"*. The battery runs **28** — commit
  `20644c25a` corrected one instance of this and left this one.

## A fifth stale number, and it was arithmetic

Pass 3 wrote *"8,703 of the 8,524 paths `firing-check.ts` offers this language are not on
disk"* — a count larger than the population it was a fraction of, in a sentence whose
whole purpose was to be checked. `protobuf-incoming-audit.mts` part 1 re-measures the
arbiter's sampler at merged HEAD:

| | |
|---|---|
| `git ls-files` offered | **8,524** `.proto` paths |
| of those, on disk | **821** |
| of those, **NOT** on disk | **7,703** (**90.4%**) |
| stride (8,524 / 120) | 71 |
| sampled paths | **120** — 10 present, **110 absent** |
| absent, by repository | `pb-googleapis` 103, `pb-reference` 6, `pb-grpc` 1 |

821 + 7,703 = 8,524, so the three numbers are consistent and the sentence was not. The
measurement underneath it was always right — pass 3 diagnosed the arbiter's `10/120`
correctly, and today's run reproduces the diagnosis exactly — but the number written down
was a transposition. It is recorded here rather than quietly fixed because **a
transposed digit in a measurement sentence is indistinguishable, to a reader, from a
fabricated one**, and the only defence is that both are visible.

## Fires-in-how-many-files, measured — and a fourth stale number

A count of edges does not say how widely a type fires, and this document had been
carrying the `uses` **file** count from the wrong instrument. `609` was the number of
files containing a `message_or_enum_type` node, which is the construct probe's
population — a *different* set from the files `uses` edges actually fire in. A file that
declares a message with no field of message type emits no `uses` edge while still holding
the node, so the construct count is not a firing count.

Measured per type over all 821 files on the analyzer-direct path:

| type | edges | files |
|---|---|---|
| `contains` | **41,100** | **814** |
| `uses` | **13,275** | **675** |
| `imports` | 1,561 | 557 |
| `exports` | 4 | 4 |
| `overrides` | 1 | 1 |

`contains` reads 41,100 here against **40,098** through production, and the 1,002
difference is the same name-length drop this document has recorded since pass 2 — 1,001
of them field `contains` edges in two `pb-reference` files. `uses` reads the same 13,275
on both paths.

**675 is corroborated by a second instrument that shares no code with the one that
produced it**: the `protoc` oracle's own header field `corpusFilesWithUsesEdges` reads
**675**, from the TSV dump rather than from a tree walk. So this is two instruments
agreeing against one stale sentence in this document, which is the same shape as the
`unpublished-uses-targets` correction above and the reason both are written down rather
than quietly edited.

## DERIVATION findings: 4, unchanged

No oracle was added and none was removed, so the count is the same four, with the same
counts: `contains` 40,098, `imports` 1,561, `exports` 4, `overrides` 1. `uses` remains
adjudicated by `protoc` 36.2 at **99.6267% over 11,250 edges**, re-measured here. The
three descriptor-readable ones are still not written; that is a statement about this
lane's remaining session, not about the difficulty.

What changed is one precondition of the claim: **`uses` is the only type in this lane
whose correctness rests on an implementation that shares no code with this one.** The
other four rest on hand-derived expectations and a 28-mutant battery, and this pass
re-ran that battery at HEAD rather than citing it.

## Pass 9 gate table

| Command | Result |
|---|---|
| `npx tsc --noEmit` | **no diagnostics** |
| `npx tsx script/m14/protobuf-census.ts` | 821 ok / 0 fail; 13,275 / 40,098 / 1,561 / 4 / 1; 54,939; 0 empty names; 0 bad kinds; 0 `unknown`; 0 self-loops; **0** under 0.7 |
| `npx tsx script/m14/firing-check.ts --files 120 protobuf` | **3/10 fired, 2,069 edges, 10/120 files, `analyzerStableDuringRun`** |
| `npx tsx script/m14/protobuf-incoming-audit.mts` | 821 parsed / 0 failed / 0 degraded; `uses` 1,461 ambiguous + 49 unbound + 4 hopeless; 38,551 ids, 2,702 published by >1 file |
| `npx tsx script/m14/protobuf-construct-probes.mts` | **94** observed node types; all 5 rulings re-probed, still **0**; `block_lit` histogram `{constant: 1909}` |
| `npx tsx script/m14/protobuf-ruling-table-proof.mts` | run (c) `emitted 5/10 ruled-sound 5 FALSIFIED 0` **exit 0**; runs (a)/(b) `FALSIFIED 2`, **exit 1** |
| `npx tsx script/m14/ontology-coverage-gate.ts protobuf` | **exit 1** — `ruled-sound 3 FALSIFIED 2`, both rows the missing `LANGS` entry |
| `npx tsx script/m14/run-fixtures.ts --lang protobuf` | **9 pass / 0 fail** |
| `bun run script/m14/tmp/protobuf/probe/mutant-sweep.mts` | **28 caught / 0 survived** |
| `npx tsx script/m14/tmp/protobuf/probe/scope-fix-ab.mts` | 821 files, 13,275 edges both arms, **6 moved, 0 added, 0 removed** |
| `npx tsx script/m14/tmp/protobuf/probe/nested-extend-scope.mts` | **PASS** — 3 shapes, ownership unchanged |
| `npx tsx script/m14/tmp/protobuf/probe/extend-member-id-collision.mts` | **0 of 821** files publish any id twice |
| `npx tsx script/m14/tmp/protobuf/probe/unpublished-uses-targets.mts` | **20 targets / 53 edges** — 17 + 3, every one listed above |
| `npx tsx script/m14/tmp/protobuf/probe/store-binding.mts` | 3,075 edges, **3,012 walkable back (97.95%)**, 2,977 provably the one named (96.81%) |
| `npx tsx script/m14/tmp/protobuf/probe/lost-parse-locality.mts --scope=all --rounds=8` | **3 of 8 rounds** lossy; spread **53 symbols / 76 edges**; **4 of 5 losses outside `expr/`** |
| `protoc-oracle.py --protoc /tmp/opencode/protoc-36/bin/protoc` | **libprotoc 36.2**; 11,250 judged, **11,208 AGREE (99.6267%)**, 42 WRONG-NAME; 35 files rejected, 1,099 edges unadjudicated |
| `npx tsx script/m12/verify-regex-census.ts` | **regex census gate PASSED** — 0 protobuf rows |
| `npx tsx script/m14/verify-honesty.ts` | exit 6 — **0 findings in any protobuf file**; every finding is another lane's fixture or a milestone baseline whose declared inputs moved under the merge |

## One probe in this lane was not reproducible from a clean checkout

`probe/scope-fix-ab.mts` prices the nested-`extend` scope fix by running two arms of the
analyzer side by side, so it needs the **pre-fix** analyzer as a second import. That blob
was a file a human had to remember to create first. Pass 9 deleted it, ran the probe, and
got:

```
Error [ERR_MODULE_NOT_FOUND]: Cannot find module
  '/…/src/ast/_ab-before-protobuf-analyzer'
  imported from …/probe/scope-fix-ab.mts
```

The named module appears in no source file in the repository, so the error reads as a
broken probe rather than a missing step — and the probe had been quoted in three gate
tables across three passes as a reproduction command. The count it produced was never in
doubt; the ability to produce it again was.

The probe now materialises the arm itself from git, pinned to `dd6b42bc6^`, and defers
the import until the file exists — a static import cannot do this, because it is resolved
before any statement in the module runs. Verified by deleting the blob and running it
cold:

```
$ rm -f src/ast/_ab-before-protobuf-analyzer.ts
$ npx tsx script/m14/tmp/protobuf/probe/scope-fix-ab.mts
files            821
before arm       dd6b42bc6^ (written from dd6b42bc6^)
uses edges       before 13275   after 13275   delta 0
targets MOVED    6
edges added/removed 0
```

**This is the same failure shape twice**: a measurement that cannot be re-run reads as a
measurement that was never taken, and the only symptom is an error message about a path.
Pass 8 found the same thing in the census, which reported a lost parse as `ok`. The
generalisation this lane keeps arriving at is that **an instrument has to fail loudly on
its own missing input**, and "missing" includes its own prerequisites.

## Declared limitations, pass 9

- **The band is the reason two of this lane's own gate rows disagree.** Two runs at one
  commit read 13,275 and 13,267 `uses` edges, and nothing in either output says why. A
  consumer that diffs two protobuf runs needs the parse-loss rate, not just the totals.
- **`overrides` rests on one syntax-highlighting fixture in a file `protoc` rejects.** 1
  edge, 1 file, out of 821. It is a true statement about the text and there is no
  corroborating instance anywhere in the corpus.
- **`exports` rests on 4 occurrences in 4 files**, all in `pb-reference`, and `imports`
  and `exports` resolve 0% against symbols by design because their endpoints are module
  paths. Their correctness claims are weaker than `contains` by construction.
- **4 of 5 types are compared against nothing but this lane's own expectations.** The
  `protoc` oracle reads a descriptor it already parses and `contains` / `imports` /
  `exports` are readable from it; those three checks are **not written**. Until they are,
  a defect in them would be invisible to every instrument this lane owns — which is
  exactly the failure mode `overrides` had in pass 2.
- **One shared line stands between this lane and a passing arbiter**, and it is in a
  file this lane does not own. The lane's own numbers do not depend on it: runs (b) and
  (c) above differ only in whether the arbiter reads bash's grammar.

---

# PASS 10 — three of the four DERIVATION findings paid down, and the oracle found a phantom type

Pass 9 ended with this lane's sharpest outstanding weakness stated in its own
limitations: *"4 of 5 types are compared against nothing but this lane's own
expectations… a defect in them would be invisible to every instrument this lane owns —
which is exactly the failure mode `overrides` had in pass 2."* This pass built the
missing instrument, and it found a defect on its first reading of the corpus.

## The instrument, and what each of the three types costs to read from it

`protoc` is already this lane's oracle for `uses`. The same `FileDescriptorProto`
answers the other three emitted types by **direct field read, with no interpretation**:

| type | descriptor field | what the descriptor states |
|---|---|---|
| `contains` | the containment tree itself | `message_type[].nested_type`, `.field`, `.oneof_decl`, `enum_type[].value`, `service[].method`, and `extendee` for an extension |
| `imports` | `FileDescriptorProto.dependency` | the import paths **as written**, in order |
| `exports` | `FileDescriptorProto.public_dependency` | repeated int32 **indices into** `dependency` |

`exports` reading a *different field* from `imports` is the point, not an
implementation detail: an `import public` is one dependency **plus** one index, so
the dependency and the republication are two facts. That is why this lane emits both
edges for a public import, and it is now read from `protoc` rather than argued.

The instrument is `script/m14/tmp/protobuf/probe/protoc-descriptor-oracle.py`, and
its input is `probe/dump-contains-io.mts`, which dumps the three types off production
`parseFile`. It shares **no code** with the analyzer: one side is a string helper over
a vendored patched tree-sitter grammar, the other is the C++ reference compiler's own
data structure. It **imports** `protoc-oracle.py`'s include-root discovery rather than
copying it, for the reason that file's `load_shared` docstring gives — the delicate
part of running `protoc` over 18 real repositories is deciding which `-I` roots to
hand it, and two include-root policies would make a disagreement between them
indistinguishable from a disagreement about protobuf.

### Five conventions the oracle adopts, each a place a disagreement would be invisible

An oracle that quietly adopts the analyzer's conventions agrees by construction. Each
is named in the file's header and each is a shared assumption:

1. **Top-level ownership is the package.** `protoc` has no notion of "a top-level
   declaration is contained by the file"; the descriptor's containment starts at the
   package. A file with **no** package therefore contributes no top-level `contains`
   edge on either side — and the corpus contains such files, so this is load-bearing.
2. **A group's type is the message a `TYPE_GROUP` field names**, read from
   `field.type` and never from a name.
3. **`options.map_entry` messages are excluded** — `protoc` synthesizes one per
   `map<K,V>` field and nobody wrote it. **840** of them in this corpus, counted.
4. **An extension member belongs to its extendee**, from `extendee`.
5. **The `#<kind>` id suffix is stripped on a `field` row only**, and the stripped rows
   are reported. See "a stripping collision" below for why that qualifier is load-bearing.

## What it measured, with the denominator stated

821 `.proto` files in 18 repositories, walked as a working tree, uncapped. **781
compiled** by libprotoc 36.2; **37 rejected**, each reported with its first stderr line
and excluded from every rate rather than skipped quietly. 16 rejection reasons; the
largest classes are 5 × `no directory in the corpus provides
github.com/planetscale/vtprotobuf/…`, 5 × `…/docker/swarmkit/api/types/…` and 4 ×
`etcd/api/mvccpb/kv.proto` — vendored dependencies this corpus does not carry.

| type | edges in the dump | **judged** | agree | disagree | in a rejected file |
|---|---|---|---|---|---|
| `contains` | 40,098 | **37,042** (92.4%) | **36,022** | 1,020 | 2,390 |
| `imports` | 1,561 | **1,442** (92.4%) | **1,442** | **0** | 110 |
| `exports` | 4 | **4** (100%) | **4** | **0** | 0 |
| total | 41,663 | **38,488** (92.4%) | **37,468** | 1,020 | 2,500 |

`imports` and `exports` are **exact**: 1,442 of 1,442 and 4 of 4, no disagreement, no
label question. `contains` agreement is **36,022 / 37,042 = 97.24%**, and the 1,020
disagreements are not findings — see the four named classes below, one of which
contains **0**.

## `unexplained` is the number that has to be zero, and it was 7

The oracle partitions the residual by rules stated in the file, retains every row, and
reports an `unexplained` bucket for whatever those rules cannot account for. Both
directions are partitioned, so a disagreement cannot be hidden by being on the side
with fewer rows.

| class | before the fix | after | the rule |
|---|---|---|---|
| `DROPPED-BY-PIPELINE-NAME-LENGTH` | 1,002 | 1,002 | target leaf > 80 chars, `src/ast/pool-worker.ts:653`, or target > 200, `:643` |
| `GROUP-FIELD-SPELLING` | 16 | 18 | `protoc` records a group's field name lowercased; this analyzer spells it with the group's **declared** name |
| `GROUP-TYPE-SCOPE` | 0 | 0 | — |
| **`unexplained`** | **7** | **0** | — |

The 1,002 is worth pausing on: this document has carried "1,002 edges are produced by
the analyzer and not kept by production" since pass 2, arrived at by differencing an
analyzer-direct run against a `parseFile` run. The oracle arrives at the same 1,002
from the opposite direction — the descriptor's idea of what should exist, minus what
the pipeline's cited length rule keeps. Two routes, one number.

## The defect: a group's type was owned by the extendee

The 7 unexplained rows were one bug.

```proto2
// pb-reference/src/google/protobuf/test_messages_proto2.proto, package protobuf_test_messages.proto2
extend TestAllTypesProto2 {
  optional group GroupField = 121 {
    optional int32  group_int32  = 122;
    optional uint32 group_uint32 = 123;
  }
}
```

| | answer |
|---|---|
| `protoc` | the group's **type** is `protobuf_test_messages.proto2.GroupField`, a **top-level message**; the extension `groupfield` carries `extendee = .…TestAllTypesProto2` and `type_name = .…protobuf_test_messages.proto2.GroupField` |
| analyzer, before | a nested type `protobuf_test_messages.proto2.TestAllTypesProto2.GroupField`, its two members under it, and the extension field naming it |

The extendee owns the block's **fields**. It does not own the **types those fields
declare**, and `extend` opens no scope — the group's type belongs where the block is
*written*. The pre-fix analyzer published a nested type that no compiler defines and
put four edges into it. `unittest_custom_options.proto` has the same construction
(`optional group ComplexOpt6 = 7595468` in a file-scope
`extend google.protobuf.MessageOptions`) and contributed 3 more.

Same defect class as pass 8's nested-`extend` scope fix, one level out: `Ctx.owner`
(the extendee) and `Ctx.scope` (the lexical position) are equal everywhere except
inside an `extend`, and pass 8 found them differing for a *reference*; this pass found
the group's own **declaration** using the wrong one.

**The fix, measured on both arms with one instrument:**

| | before | after |
|---|---|---|
| `contains` agree | 36,017 | **36,022** |
| `unexplained` | **7** | **0** |
| corpus `contains` edges moved | — | **7**, in 2 files |
| edges added / removed | — | **0 / 0** |
| rows carrying the `#property` id suffix | 30 | **28** |
| `contains` both-end resolution | 39,786 | **39,787** |

The 7 rows, every one:

```
test_messages_proto2.proto     protobuf_test_messages.proto2 -> …TestAllTypesProto2.GroupField   [groupType]
test_messages_proto2.proto     …GroupField -> …GroupField.group_int32                             [field]
test_messages_proto2.proto     …GroupField -> …GroupField.group_uint32                            [field]
test_messages_proto2.proto     …TestAllTypesProto2 -> …TestAllTypesProto2.groupfield              [field]
unittest_custom_options.proto  proto2_unittest -> proto2_unittest.ComplexOpt6                     [groupType]
unittest_custom_options.proto  ComplexOpt6 -> ComplexOpt6.xyzzy                                   [field]
unittest_custom_options.proto  google.protobuf.MessageOptions -> …MessageOptions.complexopt6      [field]
```

The `#property` suffix drops from 30 to 28 because hoisting the type **separated** the
two colliding ids — the suffix existed only to keep a group's field and its type apart
in the same owner, and in these 2 rows they are no longer in the same owner.

**One number moved by 1 and it understates the fix.** Both-end resolution rose by a
single edge out of 40,098, because the phantom type *was* a published id: it resolved
before and it resolves now, to a different declaration. A resolution count cannot see
"resolves to the wrong declaration" — only the oracle could, and it did.

## A second, independent confirmation, through code that shares nothing

The defect was also visible to the **existing** `uses` oracle — once that oracle was
able to see a group's field at all. It could not, and admitting `TYPE_GROUP` alone was
**necessary and not sufficient**, which is the more useful half of this measurement:

| change to `protoc-oracle.py` | judged | notAType | wrongName |
|---|---|---|---|
| as pass 9 shipped it | 11,250 | 909 | 42 |
| + admit `TYPE_GROUP` | **11,250** | **909** | **42** |
| + key a group row on its declared name | **11,260** | **899** | **42** |

The middle row is the finding. `protoc` keys a group's row by its own `name`
(`optional group Item = 1` → `name = "item"`) while this analyzer spells it `Item`, so
every group edge missed a key it was never compared on and landed in `notAType` — the
class the oracle **excludes from its rate**. All 10 group `uses` edges in the corpus
were silently unjudged. The declared name is in the leaf of `type_name`, which
`protoc` needed in order to resolve the type, so `row_name` reads it there.

With the rows finally judged, the `uses` oracle reads the same defect from
`type_name`, a field the containment-tree oracle never looks at:

| metric | pre-fix | post-fix |
|---|---|---|
| judged | 11,260 | 11,260 |
| agree | 11,216 | **11,218** |
| **wrongName** | **44** | **42** |

Exactly **2 verdict flips and 0 new ones**, both shape `same-leaf-different-package` —
the signature of a phantom nested type:

```
google.protobuf.MessageOptions.ComplexOpt6        <- protoc: proto2_unittest.ComplexOpt6
protobuf_test_messages.proto2.TestAllTypesProto2.GroupField  <- protoc: protobuf_test_messages.proto2.GroupField
```

Two oracles, two different descriptor fields, zero shared code, one finding.

## Three defects in the oracle itself, each caught because the number was absurd

An instrument that reports a wrong number confidently is worse than no instrument, so
these are recorded with the symptom that exposed each. **All three were found by the
oracle disagreeing with itself across runs, not by argument.**

1. **Member targets were the bare leaf.** The descriptor stores a member's own name
   and its owner separately; the oracle emitted `request_type` where the analyzer
   publishes `UnknownRequest.request_type`. It reported **29,391 ORACLE-ONLY rows**.
   The number is the defense: a convention error that large cannot be mistaken for a
   finding.
2. **`protoc`'s synthetic oneofs were emitted as real ones.** A `oneof_decl` whose
   member carries `proto3_optional` is created by `protoc` per proto3 `optional` field
   and named `_` + the field name. `_MaxRequestHeadersKB` appears in this corpus only
   inside a generated `.pb.go`, never in a `.proto`. Read from the descriptor rather
   than from the `_` prefix: **103** excluded, which is also why the analyzer's 299
   `oneof` edges and `protoc`'s 278 declared oneofs reconcile to 278 + 103 + 18
   spelling rows.
3. **Hoisted groups were labelled `nestedType`.** The only evidence that a top-level
   message is a group is the `TYPE_GROUP` **extension** pointing at it — not that
   message's own `field` list — so reading only `m.field` reported the analyzer's
   correct `groupType` as a mislabel on exactly the 2 hoisted groups. `LABEL` went
   2 → 0.

And one defect in the **comparison**, which is the same shape as (1) in a different
place: the `#property` suffix was stripped on every row, so a group's field row's base
(`…Item`) collided with its type row's base (`…Item`) and the two merged into one key
carrying two labels. It reported **8 `analyzer 2, protoc 1` rows on a corpus where
every one of the 8 is a correct edge.** Stripping is now confined to `field` rows,
where the suffix is a disambiguator for a known collision, and a suffix on any other
row is reported rather than resolved.

## What the corpus cannot see, and why the fixture is not redundant

The corpus contains **10** `groupType` edges: **2** in a file-scope `extend` block
(their type's owner is the package), **8** directly in a message body (their type's
owner is that message), and **0** in an `extend` block nested inside a message.

So the mutant *"always hoist a group's type to the package"* scores **the same 36,022
of 37,042 and the same `unexplained` 0** as the correct analyzer on every file in the
corpus, while being wrong on every group written in an in-message `extend` block. A
corpus measurement cannot see it and no amount of corpus would. That is the measured
reason a fixture exists alongside a corpus oracle, and it is stated here because
quoting the corpus number as though it covered this would be the same mistake in a
different place.

`protobuf/group-in-extend-scope` therefore pins the rule in **three** directions,
because any two can be satisfied by a rule that is wrong in the third:

| row | shape | pre-fix answer |
|---|---|---|
| 1 | group in a **file-scope** `extend` — the corpus defect | `gie.demo.Target.Hoisted` |
| 2 | group in an `extend` **nested inside a message** | `gie.demo.Outer.Holder.Inner` |
| 3 | group **already inside its owner** — the control | correct, and unchanged |

Every row is adjudicated by `protoc` 36.2 **on the fixture file itself**: a top-level
message `gie.demo.Hoisted`, a nested message `gie.demo.Outer.Inner`, a nested message
`gie.demo.Plain.Innermost`, and three extensions with the `(extendee, type_name)`
pairs the fixture asserts. ROW 2 also rules out "always the package"
(`gie.demo -> gie.demo.Outer.Inner` is an explicitly forbidden row) and ROW 3 rules out
"hoist on every `group` node". Measured falsification: the pre-fix analyzer differs
from the post-fix one on **exactly 7 of the fixture's 19 edges**, all in ROWS 1 and 2,
and ROW 3's 4 edges are byte-identical in both arms.

## DERIVATION findings: 4 → 1

| type | before | now | adjudicated by |
|---|---|---|---|
| `contains` | 40,098 | adjudicated | `protoc` descriptor, 36,022/37,042 agree, `unexplained` 0 |
| `imports` | 1,561 | adjudicated | `protoc` `dependency`, **1,442/1,442** |
| `exports` | 4 | adjudicated | `protoc` `public_dependency`, **4/4** |
| `overrides` | 1 | **still a finding** | — |
| `uses` | adjudicated | adjudicated | `protoc` `type_name`, 11,218/11,260 |

`overrides` cannot be adjudicated this way and the reason is structural: **no
descriptor field records that a field number was declared twice**, and `protoc`
**rejects** the construct — its one corpus instance is
`nvim-treesitter/tests/query/highlights/proto/test.proto`, a syntax-highlighting
fixture in a file `protoc` refuses. There is no descriptor to read. It remains this
lane's **one** DERIVATION finding, resting on 1 edge in 1 file out of 821, and that
is stated at every place the count appears.

## Mutants: 28 → 30, 30 caught, 0 survived

| mutant | caught by | corpus-visible? |
|---|---|---|
| `protobuf/group-type-owned-by-the-extendee` | `protobuf/group-in-extend-scope` **only** | yes — `unexplained` 7 vs 0 |
| `protobuf/group-type-hoisted-to-the-package` | `group-in-extend-scope`, `extend-and-group` | **no** — identical corpus score |

The first mutant is caught by exactly one fixture and by nothing else, which is the
measure of that fixture's load. The second is caught by two fixtures and by **0** of
821 corpus files, which is the measure of the gap the corpus leaves.

## Pass 10 gate table

| Command | Result |
|---|---|
| `npx tsc --noEmit` | **no diagnostics** |
| `npx tsx script/m14/protobuf-census.ts` | 821 ok / 0 fail; 41,955 symbols / 54,939 edges through `parseFile`; 13,275 / 40,098 / 1,561 / 4 / 1; 0 empty names; 0 bad kinds; 0 `unknown`; 0 self-loops; **0** under 0.7 |
| `npx tsx script/m14/tmp/protobuf/probe/dump-contains-io.mts` | 40,098 / 1,561 / 4, reproducing the census from a separate walk; member labels `field` 26,647, `nestedType` 8,623, `oneof` 299, `enumValue` 2,967, `rpc` 1,552, `groupType` 10 |
| `npx tsx script/m14/protobuf-incoming-audit.mts` | 821 parsed / 0 failed / 0 degraded; `uses` 1,461 ambiguous + 49 unbound + 4 hopeless; 38,551 ids, 2,702 published by >1 file; `contains` in-file-both 39,787 |
| `npx tsx script/m14/protobuf-construct-probes.mts` | **94** observed node types; all 5 rulings re-probed, still **0**; `block_lit` histogram `{constant: 1909}` |
| `npx tsx script/m14/firing-check.ts --files 120 protobuf` | **3/10 fired, 2,069 edges, 10/120 files, `analyzerStableDuringRun`** |
| `npx tsx script/m14/protobuf-ruling-table-proof.mts` | run (c) `emitted 5/10 ruled-sound 5 FALSIFIED 0` **exit 0**; runs (a)/(b) `FALSIFIED 2`, **exit 1** |
| `npx tsx script/m14/ontology-coverage-gate.ts protobuf` | **exit 1** — `ruled-sound 3 FALSIFIED 2`, both rows the missing `LANGS` entry, unchanged |
| `npx tsx script/m14/run-fixtures.ts --lang protobuf` | **10 pass / 0 fail** |
| `bun run script/m14/tmp/protobuf/probe/mutant-sweep.mts` | **30 caught / 0 survived** |
| `npx tsx script/m12/verify-regex-census.ts` | **regex census gate PASSED** — 0 protobuf rows |
| `protoc-descriptor-oracle.py` | **unexplained 0**; `contains` 36,022/37,042, `imports` 1,442/1,442, `exports` 4/4; 781 compiled, 37 rejected |
| `protoc-oracle.py --protoc /tmp/opencode/protoc-36/bin/protoc` | **libprotoc 36.2**; 11,260 judged, **11,218 agree**, 42 wrong-name; 899 not-a-type; 35 files rejected, 1,099 unadjudicated |
| `npx tsx script/m14/verify-honesty.ts` | 26 failures, **0 in any protobuf file** — every one another lane's fixture, a milestone artifact whose declared inputs moved under the merge, or the shared freshness rule that flags all 9 artifacts |

### One gate row that is a loss, not a pass

`firing-check.ts` still reports **3/10 fired, 10/120 files**, unchanged across nine
passes, and this pass did not move it. The arbiter's sampler offers 120 `git
ls-files` paths of which **110 are not on disk** (8,524 offered, 821 on disk,
7,703 not), so it reads 10 files and draws a verdict from them. That is the
supervisor's instrument and its sample; the lane's own census walks all 821. Stating
it as 3/10 without that sentence would misrepresent a sampler artifact as a property
of protobuf.

### One run of this pass's own census was lossy, and is not quoted

The first `protobuf-census.ts` invocation in this pass reported `contains` 40,089 and
41,945 symbols, with `files the analyzer read and production published NOTHING for: 1
— pb-googleapis/google/api/expr/v1beta1/source.proto: analyzer 10 symbols / 9 edges,
production 0 / 0` and a `[BB-HANG]` line. **Analyzer-direct was unchanged at 41,956 /
55,941**, so the loss is in production, not in the analyzer: 10 symbols and 9 edges,
exactly the shortfall. The second invocation read the clean figures in the table
above. This is the band pass 9 measured, in the locality pass 9 recorded.

## Files this pass owns

| file | lines | what |
|---|---|---|
| `src/ast/real-protobuf-analyzer.ts` | +53 / −6 | a group's type takes `Ctx.scope`, its field keeps `Ctx.owner` |
| `script/m14/tmp/protobuf/probe/protoc-descriptor-oracle.py` | 617 | new: `contains` / `imports` / `exports` against `protoc`'s descriptor |
| `script/m14/tmp/protobuf/probe/dump-contains-io.mts` | 108 | new: dumps the three types off `parseFile`, with the `member` label |
| `script/m14/tmp/protobuf/probe/protoc-oracle.py` | +32 | `TYPE_GROUP` admitted; `row_name` reads a group's declared name off `type_name` |
| `script/m14/protobuf-mutants.ts` | +160 | 2 mutants for the new rule |
| `validation/m14/fixtures/protobuf/group-in-extend-scope.proto` | 99 | new: 3 rows, adjudicated by `protoc` |
| `validation/m14/fixtures/protobuf/group-in-extend-scope.expectation.json` | 55 | new |

## §8 items, restated so they can be applied without re-deriving them

Unchanged from pass 9, and still **one line**:

> `script/m14/differential.ts` — add to `LANGS`:
> `protobuf: { wasm: "tree-sitter-protobuf.wasm", analyzerFile: "real-protobuf-analyzer", className: "RealProtobufAnalyzer", ext: "proto" },`
> Why: until this exists, both of the arbiter's instruments read bash's grammar and
> report two of this lane's five rulings as FALSIFIED. Proof it is sufficient and
> necessary: runs (b) and (c) above. All four values are already carried at
> `script/m14/run-fixtures.ts:91`.

**One new item, and it is an observation rather than a request.** Other lanes register
lane-owned oracles in `script/m14/oracles/` (`julia-overrides.ts`,
`css-overrides.ts`). This lane's two oracles live in
`script/m14/tmp/protobuf/probe/`, beside the census and the fixtures' probes, because
`protobuf` is absent from `differential.ts`'s `LANGS` and so no discovery mechanism
would find them there either. If the `LANGS` line above is applied, moving
`protoc-descriptor-oracle.py` and `protoc-oracle.py` into `script/m14/oracles/` is
what would let the shared harness invoke them. **This lane has not made that move**,
because the path is the supervisor's to choose and a half-moved oracle is an oracle
nobody runs.

One item for the corpus, not for code: **16 rejection reasons name a vendored
dependency this corpus does not carry** (`vtprotobuf`, `docker/swarmkit`,
`etcd/api/*`, `xds/data/orca/v3/orca_load_report.proto`), which is why 37 files and
2,500 edges are outside the descriptor oracle's reach. Cloning those four upstreams
would take `contains` coverage from 92.4% to ~98% and would put
`xds.data.orca.v3.OrcaLoadReport` — one of this lane's 4 hopeless `uses` targets — inside
the judge's reach. Disk is tight and the task caps the corpus at ~8 GB, so this is
reported rather than done.

## Declared limitations, pass 10

- **The oracle judges 92.4% of the three types' edges, not 100%.** 2,500 edges in 37
  files sit in files `protoc` refuses, 16 reasons, dominated by vendored dependencies
  this corpus does not carry. They are excluded from every rate and listed, not
  dropped. A defect confined to those 37 files would be invisible here — and 4 of the
  5 EMITTED types would be unadjudicated on 6.2% of their edges.
- **`contains`'s 1,020 residual disagreements are all in two named classes, and one of
  the four classes is empty.** A reader who wants only "what is wrong" should read
  `unexplained`: it is 0. The 1,002 name-length rows are a **shared pipeline** rule
  (`src/ast/pool-worker.ts:653`), not this analyzer's, and are a §8 item for whoever
  owns that threshold — 1,001 of them are field `contains` edges in 2 `pb-reference`
  files whose identifiers are 112–1,000 characters.
- **`GROUP-FIELD-SPELLING` is a declared convention difference, not a fix.** This
  analyzer publishes a group's field under the group's **declared** name (`Item`);
  `protoc` records `item`. 9 groups, 18 rows. The analyzer's spelling is what the
  source says and what its `uses` edge pairs against, so changing it would break the
  pairing and the 28 remaining `#property` rows. Both spellings resolve; they differ.
- **The 18 group `uses` edges are newly judged and newly all agree, and that is a
  change to the ORACLE, not a change in what was previously known.** Pass 9's
  "11,250 judged, 99.6267%" was correct **for the rows it could see** and silent about
  10 edges it could not. The rate moved 99.6267% → 99.6270% and the wrong-name count
  is what carries the finding (44 → 42).
- **`overrides` is still unadjudicated**, for the structural reason above, and its
  entire corpus support remains 1 edge in 1 file that `protoc` rejects.
- **`firing-check.ts` still reports 10/120 files**, and this pass did not move it.
- **The corpus cannot see a group's in-message `extend` scope, and no re-run of this
  corpus will.** That is a property of the corpus, measured above, and it is why
  ROW 2 of the new fixture exists.

# PASS 11 — the band finally has a cause, and it is not this analyzer

Nine passes have quoted a band on every production-side count and none of them could
say what caused it. Pass 7 named a suspect directory. Pass 8 measured the band at 19
rounds. Pass 9 falsified the locality. Every one of those instruments asked **where**
the loss landed and none asked **what produces it**. This pass built the instrument that
asks the second question, and the answer is that the loss is not a property of any
protobuf file.

## The question, stated so that it can be answered no

The fault is `[BB-PARSE-ERR] protobuf | <file> | memory access out of bounds`. Two
causes fit every observation in nine passes of documentation, and they call for
opposite repairs:

| | cause | what it implies | whose file |
|---|---|---|---|
| **A** | the file's CONTENT trips a wasm fault | the vendored grammar has a defect; bump it | a grammar wasm, not this lane's |
| **B** | the loss is content-INDEPENDENT and LOAD-dependent | a shared runtime arena under 8-way concurrency; the file is a victim | the pool's parser lifetime, not this lane's |

`explain.proto` is **1,725 bytes** and 52 lines of ordinary proto3 — no `group`, no
`oneof`, no editions, no aggregate literal. Whatever the cause, it is not a construct
this corpus does not otherwise contain, and size is excluded by the file being tiny.

The instrument is `script/m14/tmp/protobuf/probe/parse-loss-isolation.mts`. It parses
the seven files nine passes have each named as lost under three regimes that differ
only in load — `--mode=alone-fresh` (one file, a new parser per repetition, width 1),
`--mode=alone-shared` (one file, one parser reused), `--mode=census` (the file inside
the census's own width-8 population of all 821).

## What it measured: 0 alone, 3 in 8,210 under load

| regime | file-parses | losses | rate |
|---|---|---|---|
| `alone-fresh`, width 1, fresh parser | **280** (7 files × 40) | **0** | 0% |
| `alone-fresh`, width 1 (sanity re-run) | 35 | **0** | 0% |
| `census`, width 8, whole corpus | **8,210** (10 rounds × 821) | **3** | **0.0365%** |

Every one of the 3, with the analyzer's own symbol count for the file, which is what
makes it a loss rather than an empty file:

| file | rounds lost | analyzer symbols |
|---|---|---|
| `docker/extpoints/servicenamegenerator/v0/service_name_generator.proto` | 1 of 10 | 8 |
| `docker/vendor/github.com/containerd/cgroups/v3/cgroup1/stats/metrics.proto` | 1 of 10 | 115 |
| `pb-reference/src/google/protobuf/source_context.proto` | 1 of 10 | 3 |

**Verdict: cause B, and cause A is excluded by the alone arm rather than argued
away.** The files that fail under load were parsed **315 times each-batch at width 1
without a single failure**. If the fault were a property of those bytes it would fire
alone. It does not fire alone, ever, and it fires at ~0.04% under concurrency — which
is the signature of a random per-parse event in shared runtime state.

## The locality hypothesis does not reproduce, on a 23× larger sample

Pass 7 proposed `pb-googleapis/google/api/expr/` as the suspect directory, from six
losses observed there. **In this pass's 8,210 census file-parses, 0 of the 3 losses
are in that directory.** Counting every loss observed in this session, across five
separate runs and two instruments:

| repository | losses observed | how observed |
|---|---|---|
| `docker` | 4 | journal (2) + a killed run's stderr (1) + the 8-round run (1) |
| `boundary` | 5 | the 8-round run, 5 distinct `services/v1` files, 1 each |
| `pb-reference` | 3 | journal (1) + a killed run's stderr (2) |
| `kubernetes` | 3 | a killed run's stderr, 3 distinct `staging/…/generated.proto` |
| `terraform` | 1 | the 8-round run, `tfplugin6.proto`, 504 symbols |
| **`pb-googleapis/google/api/expr/`** | **0** | in 8,210 file-parses this pass |

Five repositories, eleven losses, one fault string. The directory pass 7 named is not
where the loss is; it is where pass 7 happened to look first, and 11 of 821 files is
0.85% of the corpus, which is not distinguishable from a uniform rate at these counts.

## The rate is not stable either, and that is the same finding

Two runs of the same instrument over the same 821 files, same commit:

| run | file-parses | losses | rate |
|---|---|---|---|
| 8-round run | 6,568 | 7 | **0.107%** |
| journal run | 8,210 | 3 | **0.0365%** |

A 2.9× spread between two runs of one instrument on one corpus, on a machine twenty-three
agents are sharing. A defect in the grammar would not vary with the weather; an arena
under contention would. **This is the observation that makes the band un-shrinkable by
adding corpus**: the quantity that moves is not a property of the protobuf files, so no
corpus size retires it.

## Two defects in the instrument that produced those numbers

Recorded with the symptom that exposed each, because both produced a confident wrong
number first.

1. **A `syms > 0` criterion scored an empty file as 8 failures in 8 rounds.**
   `pb-reference/src/google/protobuf/unittest_empty.proto` is 593 bytes of licence
   header and `syntax = "proto2";` with **nothing declared**, so zero symbols is the
   correct answer for it and `production.symbols.length > 0` counted the correctness as
   a fault. The symptom was the shape: one file failing **8 of 8** when every genuine
   loss in the corpus failed 1 in 10. Corrected to the comparison this lane already
   established in `lost-parse-locality.mts` — a loss is *the analyzer finding symbols in
   bytes production published nothing for* — and the independent
   `dump-contains-io.mts` probe names the same file as the corpus's one file with no
   production symbols, which is the corroboration.
2. **`appendFileSync` returns an fd, not a stream.** The first journal implementation
   wrote rows with `journal.write(...)` on that fd, which silently wrote **nothing**: 1,642
   file-parses were measured and the journal held 1 byte. Fixed to `openSync` +
   `writeSync`, which is one open for the run and puts every row on disk at the moment it
   is measured. The property that matters is not tidiness — it is that **the probe is
   killed by the fault it measures** (`parseFile`'s 120s watchdog prints `[BB-HANG] …
   — exiting` and calls `process.exit`, which no `finally` survives), so without a
   durable journal a long run's totals die with it. Two full runs were lost this way
   before the journal existed; after it, a run killed at exit 1 still left all 1,642 rows.

## A probe in this lane was aimed at the `node` binary

`script/m14/tmp/protobuf/probe/dump-contains-io.mts:48` read its output path as

```ts
const at = (f: string): string => process.argv[process.argv.indexOf(f) + 1]
```

`indexOf` is `-1` for an absent flag, so this evaluated `process.argv[0]` — **the path
to the `node` executable** — and returned it. Truthy, so the `??` default never fired,
and `writeFileSync(OUT, …)` aimed a 41,663-line dump at the running interpreter. It
surfaced only as `ETXTBSY: text file is busy`, and only because `node` happened to be
executing; a run where it was not would have truncated the interpreter.

**The consequence for this lane's own record: the pass-10 gate-table row that quotes
this probe as `npx tsx script/m14/tmp/protobuf/probe/dump-contains-io.mts` — no
`--out`, exactly as printed there — does not run as written.** It crashes. The 40,098 /
1,561 / 4 figures attributed to it were produced with `--out` supplied. Fixed to guard
on `i > 0` rather than on the truthiness of the result, and the documented command now
works and reproduces those three numbers and the member-label histogram from a clean
invocation.

Seven other sites in this lane use the same `indexOf(…) + 1` idiom. All seven guard it
with `.includes(…)` first, which makes the index non-negative, so all seven are sound;
this one was the only unguarded copy.

## The corpus question, priced rather than proposed

`firing-check.ts` reports **10 of 120** files for this lane, and pass 10 attributed that
to its sampler: `filesForLanguage` builds paths from `git ls-files` and never checks the
working tree, and **110 of the 120 offered paths are not on disk**. The cause is in the
corpus, and the corpus is mine to change, so this pass measured the change instead of
restating the artifact for an eleventh time.

| measurement | value |
|---|---|
| corpus repos that are sparse checkouts | **4 of ~180** — `pb-googleapis`, `pb-grpc`, `pb-reference`, `julia` |
| `.proto` files those three TRACK | **7,984** (7,341 + 166 + 477) |
| `.proto` files those three HOLD on disk | **281** |
| mean on-disk `.proto` size | **6.6 KB** |
| so the missing working tree is worth | **≈51 MB of text** |

Trialled on the smallest repo, `git -C pb-grpc sparse-checkout disable`: 45 → **166**
on-disk `.proto` in **9.5 s**, `.git` 3.0 M → 22 M, worktree 110 M — and the corpus went
**7.9 G → 8.1 G**, over the ~8 GB cap this workstream sets, on a root filesystem that
reached **100%** during this session while other lanes cloned.

**Reverted, and the revert was verified rather than assumed**: `core.sparseCheckout` is
`true` again, the sparse-checkout file is byte-identical to the pre-trial backup
(`diff` clean), and 45 `.proto` are on disk again. The materialization is real, it is
one command per repo, and it is **reported rather than done** because it is a
corpus-size decision taken on a shared disk, not a lane's to make unilaterally.

## Everything else reproduces at HEAD, bit for bit

| measurement | pass 10 | this pass |
|---|---|---|
| analyzer-direct symbols / edges | 41,956 / 55,941 | **41,956 / 55,941** |
| `uses` / `contains` / `imports` / `exports` / `overrides` | 13,275 / 40,098 / 1,561 / 4 / 1 | **13,275 / 40,098 / 1,561 / 4 / 1** |
| `contains` member labels | field 26,647, nestedType 8,623, oneof 299, enumValue 2,967, rpc 1,552, groupType 10 | **identical** |
| descriptor oracle `contains` | 36,022 / 37,042, `unexplained` 0 | **36,022 / 37,042, `unexplained` 0** |
| descriptor oracle `imports` / `exports` | 1,442 / 1,442 and 4 / 4 | **identical** |
| `uses` oracle | 11,260 judged, 11,218 agree, 42 wrongName, 99.627% | **identical** |
| node types observed / declared | 94 / 117 | **94 / 117** |
| all 5 construct rulings re-probed | 0 | **0** |
| mutants | 30 caught / 0 survived | **30 caught / 0 survived** |
| fixtures | 10 pass / 0 fail | **10 pass / 0 fail** |
| `firing-check --files 120` | 3/10, 2,069 edges, 10/120 | **3/10, 2,069 edges, 10/120** |
| `ontology-coverage-gate protobuf` | `ruled-sound 3 FALSIFIED 2`, exit 1 | **identical**, exit 1 |
| regex census | 0 protobuf rows | **0 protobuf rows** |
| `npx tsc --noEmit` | no diagnostics | **no diagnostics** |

Two production-side numbers did move, both inside the band this pass explains, and both
on instruments that walk production:

| instrument | pass 10 | this pass | moved |
|---|---|---|---|
| `protobuf-census.ts` symbols / edges through `parseFile` | 41,955 / 54,939 | **41,948 / 54,930** | −7 / −9, one file lost to `memory access out of bounds` |
| incoming audit `contains` in-file-both | 39,787 | **39,735** | −52 |
| incoming audit `uses` cross-file-ambiguous | 1,461 | **1,460** | −1 |

The analyzer-direct totals did not move at all, which places every one of those three
deltas in the production path and in neither the analyzer nor the corpus.

## Pass 11 gate table

| Command | Result |
|---|---|
| `npx tsc --noEmit` | **no diagnostics** |
| `npx tsx script/m14/protobuf-census.ts` | 821 ok / 0 fail; analyzer-direct **41,956 / 55,941**; through `parseFile` 41,948 / 54,930 (band); 13,273 / 40,092 / 1,560 / 4 / 1; 0 empty names; 0 bad kinds; 0 `unknown`; 0 self-loops; **0** under 0.7 |
| `npx tsx script/m14/tmp/protobuf/probe/parse-loss-isolation.mts --mode=alone-fresh --reps=40` | **0 / 280** |
| `… --mode=census --rounds=2` × 5, journaled | **3 / 8,210**, 0.0365%, 3 files, 2 repos, 3 of 3 outside the suspect dir |
| `npx tsx script/m14/tmp/protobuf/probe/dump-contains-io.mts` | 40,098 / 1,561 / 4; member labels identical to pass 10 — **and the documented no-`--out` command now runs** |
| `protoc-descriptor-oracle.py --protoc …/protoc-36/bin/protoc` | **unexplained 0**; `contains` 36,022/37,042, `imports` 1,442/1,442, `exports` 4/4; 781 compiled, 37 rejected |
| `protoc-oracle.py --protoc …/protoc-36/bin/protoc` | **libprotoc 36.2**; 11,260 judged, **11,218 agree**, 42 wrongName; 899 not-a-type; 35 files rejected, 1,099 unadjudicated |
| `npx tsx script/m14/protobuf-construct-probes.mts` | **94** observed node types; all 5 rulings still **0**; `block_lit` histogram `{constant: 1909}` |
| `npx tsx script/m14/protobuf-incoming-audit.mts` | `uses` 1,460 ambiguous + 49 unbound + 4 hopeless; `contains` in-file-both 39,735 (band) |
| `npx tsx script/m14/run-fixtures.ts --lang protobuf` | **10 pass / 0 fail** |
| `bun run script/m14/tmp/protobuf/probe/mutant-sweep.mts` | **30 caught / 0 survived** |
| `npx tsx script/m12/verify-regex-census.ts` | **PASSED** — 0 protobuf rows |
| `npx tsx script/m14/firing-check.ts --files 120 protobuf` | **3/10 fired, 2,069 edges, 10/120 files**, analyzer digest stable |
| `npx tsx script/m14/ontology-coverage-gate.ts protobuf` | **exit 1** — `emitted 5/10 ruled-sound 3 FALSIFIED 2`, both rows the missing `differential.ts` `LANGS` entry |

## Files this pass owns

| file | lines | what |
|---|---|---|
| `script/m14/tmp/protobuf/probe/parse-loss-isolation.mts` | 337 | new: alone-vs-load, with a durable journal |
| `script/m14/tmp/protobuf/probe/dump-contains-io.mts` | +14 / −2 | the `indexOf` landmine, guarded |

## §8 items

Unchanged from pass 10, and the supervisor has since applied the first one:

> **APPLIED** — `script/m14/ontology-coverage-gate.ts` now imports `PROTOBUF_RULED`
> (`f20be135f`), so the arbiter reads this lane's written rulings instead of bash's.

> **OPEN, one line** — `script/m14/differential.ts`, add to `LANGS`:
> `protobuf: { wasm: "tree-sitter-protobuf.wasm", analyzerFile: "real-protobuf-analyzer", className: "RealProtobufAnalyzer", ext: "proto" },`
> Why: the gate resolves its grammar at `ontology-coverage-gate.ts:247` as
> `(LANGS as any)[LANG]?.wasm ?? "tree-sitter-bash.wasm"`, so with `protobuf` absent both
> grammar-inventory rulings are adjudicated against **bash's** node-type table and the
> gate reports them FALSIFIED. The gate's own detail string says so:
> `WRONG GRAMMAR — this probe was handed a tree whose root node is 'program', not
> 'source_file'`. All four values are already carried at `script/m14/run-fixtures.ts:91`.

**NEW, and it is a pool item rather than a lane item.** The parse loss measured above is
in the shared runtime, not in protobuf: ~0.04–0.11% of file-parses at width 8 return
nothing and print `memory access out of bounds`, the rate varies 2.9× between runs of one
instrument on one corpus, and the files affected are arbitrary across five
repositories. Any lane whose corpus is walked at concurrency will show the same band and
may misread it as its own. Two facts a maintainer needs, both measured here:
`parseFile`'s wasm fault is swallowed into an **empty successful parse**, so a lost file
is counted `ok` and moves no counter except a total; and the 120s `[BB-HANG]` watchdog
calls `process.exit`, which discards any in-memory tally.

**NEW, for the corpus rather than for code.** The four vendored-dependency upstreams
named in pass 10 (`vtprotobuf`, `docker/swarmkit`, `etcd/api/*`, `orca_load_report`)
would take descriptor-oracle coverage on `contains` from 92.4% toward ~98%. Pass 11 adds
the other half: the three protobuf corpus repos are **sparse checkouts holding 281 of
7,984** tracked `.proto` files, which is why the shared arbiter can only offer this lane
10 readable files in 120. Both are disk decisions against a root filesystem that reached
100% during this pass, and both are reported rather than taken.

## Declared limitations, pass 11

- **The alone arm cannot see an order-dependent fault.** `--mode=alone` fixes the
  population at one file, so a fault that needs a specific sequence of prior parses
  reads 0 there. The alone arm excludes cause A as *the file's own content*; it does not
  exclude a fault that needs a particular predecessor. Cause B is supported by the alone
  result plus the load-dependent rate, not by the alone result alone.
- **The rate is a range, not a value**, and it is quoted as one: **0.0365% – 0.107%**
  across two runs of one instrument on one corpus. Quoting either endpoint alone would
  overstate the precision, and the spread is itself the finding.
- **Ten rounds is a small sample for a 0.04% rate.** The journal makes more rounds
  cheap and they were not run here: the probe is killed by the fault it measures, and
  every extra round is another chance to be killed. 8,210 file-parses bounds the rate
  loosely; it does not pin it.
- **`unittest_empty.proto` is a declared 0-symbol file, not a coverage gap.** It is
  named here so a reader who finds it in the `dump-contains-io` "files with no
  production symbols" line knows it is the corpus testing an empty file rather than this
  lane failing to read one.
- **`overrides` remains this lane's one DERIVATION finding** and remains unadjudicable:
  no `protoc` descriptor field records a doubled field number, and `protoc` rejects the
  one corpus instance. 1 edge, 1 file, 821 files, unchanged by this pass.
- **Nothing in this pass changed the analyzer.** `src/ast/real-protobuf-analyzer.ts` is
  untouched at HEAD and every emitted-type count reproduces pass 10 exactly. The two
  findings here are an instrument and a probe, and the standing band is now attributed
  rather than merely bounded.

# PASS 12 — the 3/10 is settled: it is 10 readable files, not 3 firing types

Passes 7, 10 and 11 each recorded that `firing-check.ts --files 120 protobuf` reports
**10 of 120 files** and attributed it to the sparse checkouts without ever putting the two
numbers side by side. The workstream's standing instruction says a high score on few files
is a warning and that "the number is about the parse failures and those need their own count
before it means anything." **Those parse failures are zero.** The 10 files are the only 10
that exist.

## The two numbers, side by side, from the same production entry point

| instrument | population | files read | types fired |
|---|---|---|---|
| `firing-check.ts --files 120 protobuf` | its stride sample | **10 / 120** | **3** — `uses`, `contains`, `imports` |
| `protobuf-census.ts` | whole on-disk corpus | **821** | **5** — `uses`, `contains`, `imports`, `exports`, `overrides` |

Both drive `parseFile` from `src/ast/pool-worker.ts`. The difference is entirely the
population, and the instrument below closes the question by re-running the arbiter's own
sampler against its own readable subset.

## What the sampler actually offers

`firing-check.ts:172` `filesForLanguage` builds its path list from `git ls-files` and
never consults the working tree. Measured:

| measurement | value |
|---|---|
| `.proto` paths the corpus TRACKS, corpus-wide | **8,524** |
| paths the stride sampler OFFERS at `--files 120` | **120** |
| of those, present **on disk** | **10** |
| of those, **absent** | **110** |
| `.proto` files on disk corpus-wide | **821** (9.6% of tracked) |

The 110 absent are not spread across the corpus. They are three sparse checkouts:

| repo | tracked `.proto` | on disk | of the 110 absent |
|---|---|---|---|
| `pb-googleapis` | 7,341 | 128 | **103** |
| `pb-reference` | 477 | 108 | 6 |
| `pb-grpc` | 166 | 42 | 1 |
| `kubernetes` | 135 | 135 | 0 |
| `boundary` | 127 | 127 | 0 |
| `docker` | 109 | 109 | 0 |

Every fully-checked-out repo has **zero** absent paths. The shortfall is 100% attributable
to three repos that are partial clones.

## The arbiter's own 3/10 reproduces exactly from its own 10 files

`script/m14/tmp/protobuf/probe/firing-gap-attribution.mts` re-implements
`filesForLanguage` — same corpus walk, same `git ls-files`, same stride — then runs
production `parseFile` over the on-disk subset:

```
files parsed 10 / offered-on-disk 10, production-published-nothing 0
uses 381   contains 1671   imports 17          => 3/10 fired over 10 files
```

That is the arbiter's own verdict, reproduced from the arbiter's own readable population,
with **0 lost parses**. The `parseFile` path is not dropping files; `existsSync` is.

## The three unfired types' carrier files are all OUTSIDE the 120-path sample

The census names the files its extra types come from. None is in the sample:

| type | file | in the offered 120? | on disk? |
|---|---|---|---|
| `exports` | `pb-reference/src/google/protobuf/cpp_options.proto` | **NO** | YES |
| `exports` | `pb-reference/src/google/protobuf/json_options.proto` | **NO** | YES |
| `overrides` | `nvim-treesitter/tests/query/highlights/proto/test.proto` | **NO** | YES |

All three exist and all three fire; the stride simply never lands on them. `nvim-treesitter`
contributes **1** tracked `.proto` to the whole corpus, so a stride over 8,524 paths lands
on it with probability ~1/8,524, and the one file that carries this lane's only `overrides`
edge is that file.

**Verdict: the arbiter's 3/10 is a corpus-availability artifact, measured and reproduced,
not a firing defect.** The analyzer fires 5 types through production `parseFile` on the
821 files that exist. No round count changes this, because the missing 110 paths are not
slow — they are absent.

## The corpus price cannot be determined without paying it

Pass 11 priced the missing working tree at "≈51 MB of text" by extrapolation and reverted
the trial because the corpus crossed its ~8 GB cap. This pass tried to price it **exactly**
instead, from the sizes git already records in its tree objects:

```
git -C pb-googleapis ls-tree -r -l HEAD
```

On a `--filter=blob:none` partial clone **that command fetches every blob it prints a size
for.** It is the one git command that turns a partial clone into a full one, and it is why
the size cannot be read for free. The attempt was aborted; the three repos are
`git fsck --connectivity-only` clean and the corpus is unchanged at 8.0 G.

What IS knowable without fetching, from the 128 `pb-googleapis` files already on disk:

| measurement | value |
|---|---|
| on-disk `.proto` bytes in those 128 files | 1,049,013 (mean **8,195 B**) |
| so 7,213 missing files of the same mean, as working-tree text | **≈59 MB** |
| `.git` cost of those blobs | **unknown, and empirically not zero** |

The `.git` figure is the one that decides it, and it is the one that cannot be had. The
worktree cost is ~59 MB; the object cost requires fetching, which is exactly the
expenditure under evaluation. Root filesystem free space at the time of writing: **694 MB**,
on a volume at 100% with eight lanes cloning into it.

**Not done, and the reason is now a number rather than a caution.** Materializing all three
checkouts would add ~59 MB of text plus an unmeasured object cost to a filesystem with
694 MB free that eight other agents are also writing to, for a corpus already at its 8.0 GB
cap. That is a shared-resource decision and it is reported, not taken.

## Everything reproduces at HEAD, bit for bit

Pass 11's table re-run in this pass, unchanged:

| measurement | value |
|---|---|
| analyzer-direct symbols / edges | **41,956 / 55,941** |
| through `parseFile` (band) | 41,955 / 54,939 |
| `uses` / `contains` / `imports` / `exports` / `overrides` | **13,275 / 40,098 / 1,561 / 4 / 1** |
| both-ends resolution | `uses` **9,673 (72.87%)**, `contains` **39,787 (99.22%)**, `overrides` 1 (100%), `imports` 0, `exports` 0 |
| empty names / bad kinds / `unknown` endpoints / self-loops | **0 / 0 / 0 / 0** |
| edges under 0.7 confidence | **0** |
| fixtures | **10 pass / 0 fail** |
| `npx tsc --noEmit` | **no diagnostics** |
| `firing-check --files 120` | **3/10, 2,069 edges, 10/120 files**, analyzer digest stable |
| `ontology-coverage-gate protobuf` | **exit 1** — `emitted 5/10 ruled-sound 3 FALSIFIED 2` |

The gate run in this pass also produced, on one file, both a `[BB-PARSE-ERR] … memory
access out of bounds` and then a `[BB-HANG] parser stuck 120s` on
`pb-googleapis/google/api/expr/v1beta1/expr.proto` — the same file pass 7 named as the
suspect directory and pass 11 measured 0 losses for in 8,210 file-parses. Two different
symptoms on one file, in the directory the hypothesis pointed at, on a run that printed its
complete table before the watchdog fired. This is consistent with pass 11's finding that
the fault is a per-parse event in shared runtime state rather than a property of any
protobuf file; it is not new evidence for the locality hypothesis.

## Pass 12 gate table

| Command | Result |
|---|---|
| `npx tsc --noEmit` | **no diagnostics** |
| `npx tsx script/m14/protobuf-census.ts` | 821 ok / 0 fail; analyzer-direct **41,956 / 55,941**; through `parseFile` 41,955 / 54,939 (band); 0 empty names / 0 bad kinds / 0 `unknown` / 0 self-loops; **0** under 0.7 |
| `npx tsx script/m14/tmp/protobuf/probe/firing-gap-attribution.mts` | 8,524 tracked / 120 offered / **10 on disk**; reproduces the arbiter's 3/10 with 0 lost parses; all 3 carrier files outside the sample |
| `npx tsx script/m14/ontology-coverage-gate.ts protobuf` | **exit 1** — `emitted 5/10 ruled-sound 3 FALSIFIED 2`, both rows the missing `differential.ts` `LANGS` entry |
| `npx tsx script/m14/firing-check.ts --files 120 protobuf` | **3/10 fired, 2,069 edges, 10/120 files**, analyzer digest stable |
| `npx tsx script/m14/run-fixtures.ts --lang protobuf` | **10 pass / 0 fail** |

## Files this pass owns

| file | lines | what |
|---|---|---|
| `script/m14/tmp/protobuf/probe/firing-gap-attribution.mts` | 190 | new: replicates the arbiter's sampler, prices the on-disk shortfall, re-runs production `parseFile` on the readable subset |

## Declared limitations, pass 12

- **The probe replicates `filesForLanguage`, it does not import it.** `firing-check.ts` is
  shared machinery this lane does not own, so the sampler is re-implemented from its
  source. It agrees with the arbiter on all three of population, readable count and fired
  types — but agreement is evidence, not identity, and a future change to the shared
  sampler would silently diverge from this probe.
- **The `.proto` extension test is a substitute for `detectLanguageFromPath`.** The probe
  must not perturb the process the arbiter hashes, and for `.proto` the extension test is
  language-detection's whole answer. If detection ever keys on anything but the extension,
  this probe's population would differ from the arbiter's.
- **8,524 vs 8,694 tracked `.proto`.** The 8,524 is this pass's count and the 8,694 is the
  figure passes 7–11 quote. The difference is not explained and is probably a
  `ls-files`/on-disk distinction or a corpus change between passes. Neither number is
  load-bearing for any verdict here; the denominator that matters for the arbiter is the
  120 offered and the 10 readable.
- **"Not done" on the corpus is a disk decision, and disk is a shared resource.** 694 MB
  free, eight lanes writing, corpus at its 8.0 GB cap. If the supervisor clears either
  constraint the materialization is one command per repo and the arbiter's readable
  population goes from 10 to 8,524.
- **Nothing in this pass changed the analyzer.** `src/ast/real-protobuf-analyzer.ts` is
  untouched, and every emitted-type count reproduces the two previous passes exactly.

# PASS 13 — a claim inside a ruling that nobody had measured, and a 50 GB /tmp leak

Two findings. The first is in this lane's own record: an assertion carried unmeasured
across twelve passes, and the two rows it was hiding. The second is in shared machinery and
it is the largest single defect found by any lane in this workstream.

## A ruling asserted a coverage claim instead of measuring it

`script/m14/protobuf-ruled.ts`'s `instantiates` entry argues correctly that protobuf
declares rather than constructs, and then adds a second sentence:

> "The 10,166 message-TYPED DECLARATIONS the same walk counts are REFERENCES, not
> constructions … and **every one of them is already emitted as `uses`**."

The first half is an argument and reads correctly. The second half is a coverage claim, and
it had never been measured. An unmeasured coverage claim inside a ruling is the same defect
as an unmeasured count anywhere else: it is the shape that makes a settled ruling look
settled.

`script/m14/tmp/protobuf/probe/message-typed-coverage.mts` measures it, by a
correspondence rather than a name match. It takes each message-typed `type` node's row from
the parse tree and each `uses` edge's `line_number` from the analyzer — two sides that
share no code — and asks whether a declaration at row R has a `uses` edge at row R.

| measurement | value |
|---|---|
| `.proto` files on disk corpus-wide | **1,666** |
| message-typed declarations | **16,207** in 1,199 files |
| scalar-typed declarations | 27,582 |
| message-typed declaration rows | 16,204 (3 rows carry 2 declarations) |
| carrying a `uses` edge at that row | **16,202 — 99.99%** |
| carrying none | **2 — 0.01%** |

So the claim was true to four decimal places and still needed saying, because the 2 rows it
missed are the whole of the next finding.

## Both exceptions are the same construct: a custom option naming an extension type

```
pb-reference/src/google/protobuf/unittest_custom_options.proto:338  option (.proto2_unittest.complex_opt1).foo = 42;
pb-reference/src/google/protobuf/unittest_custom_options.proto:340  option (.proto2_unittest.complex_opt1).(proto2_unittest.corge).moo = 876;
```

The parenthesized name in a custom option is an **extension type** the option's value is
interpreted by, so the file references it. The analyzer reads `option` as metadata and emits
no edge naming that type. Measured corpus-wide by
`script/m14/tmp/protobuf/probe/custom-option-refs.mts`:

| measurement | value |
|---|---|
| `option` nodes | 17,822 |
| options naming an extension type | **3,081** (17.29%) |
| declaration-level (an enclosing symbol exists) | **1,408** — rpc 928, message_body 338, service 80, enum_body 60, oneof 2 |
| file-level (no enclosing symbol) | 117 |
| names inside them | 3,088 |

This is a major protobuf construct read nowhere, so it was a GAP and the task is to
implement it.

## It was implemented, measured, and REVERTED — 0 of 1,531 resolved

The implementation reads the `(` anonymous token among an `option` node's children with the
node API, takes the dotted name inside it, and emits
`addRel(enclosingDeclaration, resolveRef(ext, scope), uses, line, { role: "optionType" })`.
`emitRpc` was also enqueuing its own `option` children, without which the largest bucket
(rpc, 928 of 1,525) would never have been visited. Resolution went through the analyzer's
existing `resolveRef`, not a new rule.

The census, same instrument as every other number in this document:

| | before | after |
|---|---|---|
| `uses` edges | 13,275 | **14,806** (+1,531) |
| `uses` resolving at BOTH ends | 9,673 | **9,673** |
| both-ends rate | 72.87% | **65.33%** |

**All 1,531 new edges resolved at 0%.** They are the exact failure the honesty contract
names: "an edge the graph cannot walk is a thing the graph asserts that is not there."
Reverted; `src/ast/real-protobuf-analyzer.ts` is unchanged at HEAD.

### Why they resolve at 0% — a real semantic mismatch, not a bug in the new code

Protobuf addresses an extension field by **its own** fully-qualified name — the package of
the file declaring it, plus the field name. Verified directly against the corpus:

```
pb-googleapis/google/api/annotations.proto:28   extend google.protobuf.MethodOptions {
pb-googleapis/google/api/annotations.proto:30     HttpRule http = 72295728;
```

`option (google.api.http).get = …` is correct: the file's package is `google.api` and the
field is `http`. This analyzer publishes that field as **`google.protobuf.MethodOptions.http`**
— under the EXTENDED TYPE's scope — so the reference misses it by construction. An option
reference is not an ordinary scoped type reference and cannot be resolved by `resolveRef`.

### What the fix would be worth, measured before proposing it

`script/m14/tmp/protobuf/probe/extension-name-fix-price.mts` asks the parse tree, per file,
whether a package-qualified extension name is declared inside an `extend` block — the
declaration protoc would resolve to.

| measurement | value |
|---|---|
| `extend` blocks in the corpus | **724** |
| fields inside them | **996** |
| distinct `package.field` extension names | **486** |
| option extension references | 3,088 |
| would bind if extensions were published as `package.field` | **90 — 2.91%** |
| would still not bind | **2,998 — 97.09%** |

The 2,998 name extensions this corpus does not hold: `google.api.http`,
`grpc.gateway.protoc_gen_openapiv2.options.openapiv2_tag`,
`custom_options.v1.domain`, and 2,995 more. The corpus declares 486 extension names and the
options reference 3,088 names, so the overlap is small — **the missing files are the sparse
checkouts again**, the same cause as pass 12.

**Verdict: not emitted, and the reason is a number.** Republishing extension fields under
their protobuf name is a real improvement, but it would make 2.91% of option references
walkable and move the published id of every extension field — an endpoint of `contains`
edges, and therefore of `bb_impact` and every reverse walk — for a 2.91% return. It is
reported as a priced GAP for the supervisor to schedule against a corpus that holds the
grpc-gateway and googleapis extensions, not taken.

## The harness row that made this readable as a failure — fixed

`script/m14/protobuf-construct-probes.mts` printed its `instantiates` row with
`count: 10166`, message-typed DECLARATIONS, and an overturn sentence reading "message-typed
declarations > 0 while the analyzer emits no `instantiates` relationship". Against a row
reporting the type as ruled, that reads as **"the construct occurs 10,166 times"** — which
is false, and which contradicts the ruling's own (correct) probe. This pass fell for it
before checking.

The row now counts the construct the ruling turns on — a `block_lit` whose ancestor chain
reaches no option/constant — and reads **0 in 0 files**. The 10,166 is retained under the
key `messageTypedDeclarations_are_references_not_constructions`, and the arithmetic is now
self-checking: `aggregateLiterals_all_scopes 1909` = `aggregateLiterals_as_option_or_constant_value 1909` + construct `0`.

## 50 GB of leaked grammar copies in /tmp, from 8 lanes

Running these probes filled the root filesystem to **100%** and every write failed with
`ENOSPC`. The cause is in shared machinery:

```ts
// src/ast/engine.ts:700-711
const procTag = `${process.pid}_${(process.hrtime?.bigint?.() ?? BigInt(0)).toString(36)}`
const base = "bb-wasm_" + relativePath.replace(/\//g, "_").replace(/\\/g, "_")
const tmp = path.join(os.tmpdir(), `${base}_${procTag}.partial`)
const final = path.join(os.tmpdir(), `${base}_${procTag}`)
fs.writeFileSync(tmp, data)
fs.renameSync(tmp, final)
// Best-effort cleanup. Another process may still be reading it, so this
// deliberately does NOT unlink: the per-process tag already makes an
// unbounded tmpdir growth the only cost, and deleting a file another
// process is mid-load on would recreate the original bug.
return final
```

Every parser initialization writes a fresh uniquely-named copy of the grammar and never
removes it. The comment prices the cost as "unbounded tmpdir growth the only cost". **Here
is that cost:**

| measurement | value |
|---|---|
| leaked files | **22,083** |
| total size | **50 GB** |
| of which this lane's grammar (protobuf) | 1,704 files |
| bash 7,051 / zig 3,226 / xml 2,264 / nim 2,116 / sql 1,832 / json 1,701 / css 635 / julia 545 / vue 217 | the rest |
| root filesystem | **100% full**, 0 bytes available |

This is the accepted cost of the zig lane's truncation fix, which was correct: sharing one
`/tmp` path let a concurrent reader observe a half-written grammar, and the failure was a
silently degraded parse. The fix traded a correctness bug for unbounded growth and nobody
counted the growth.

**A safe fix exists and is not the original bug.** The hazard was *truncating a shared path*,
not *unlinking a file*. On Linux an unlinked file that a reader already has open keeps
working — the inode survives until the last close — so a process can unlink its OWN copy
(`procTag` contains its pid) as soon as `Language.load` has resolved, or on exit. That bounds
the directory per-process with no cross-process window at all. Even a delayed unlink
(`setTimeout(..., 60_000)`) is safe for the same reason. `src/ast/engine.ts` is shared and
this lane does not edit it; **§8.**

`find /tmp -maxdepth 1 -name 'bb-wasm_*' -type f -mmin +10 -delete` recovered **50 GB**
(100% → 89%), leaving 89 in-flight files alone. Unlinking only files older than 10 minutes
means no parser was mid-initialization when its own copy went.

## Pass 13 gate table

| Command | Result |
|---|---|
| `npx tsc --noEmit` | **no diagnostics** |
| `npx tsx script/m14/run-fixtures.ts --lang protobuf` | **10 pass / 0 fail** |
| `npx tsx script/m12/verify-regex-census.ts` | **PASSED** — 0 protobuf rows |
| `npx tsx script/m14/tmp/protobuf/probe/message-typed-coverage.mts` | **16,202 / 16,204 rows covered (99.99%)**, 2 named |
| `npx tsx script/m14/tmp/protobuf/probe/custom-option-refs.mts` | 3,081 custom options naming a type, 17.29% of options |
| `npx tsx script/m14/tmp/protobuf/probe/extension-name-fix-price.mts` | 486 extension names / 3,088 references; fix would bind **90 (2.91%)** |
| `npx tsx script/m14/protobuf-construct-probes.mts` | `instantiates` row now **0 / 0**; all 5 rulings still **0** |
| `protobuf-census.ts` with the edge implemented, then reverted | `uses` +1,531, both-ends **9,673 → 9,673**; reverted, census back to 13,275 |

## Files this pass owns

| file | lines | what |
|---|---|---|
| `script/m14/tmp/protobuf/probe/message-typed-coverage.mts` | 190 | new: measures the `instantiates` ruling's unmeasured cover claim |
| `script/m14/tmp/protobuf/probe/custom-option-refs.mts` | 232 | new: prices the custom-option construct and its name resolution |
| `script/m14/tmp/protobuf/probe/extension-name-fix-price.mts` | 253 | new: prices the id fix before proposing it |
| `script/m14/protobuf-construct-probes.mts` | +38 / −5 | the `instantiates` row counts the construct, not the references |
| `script/m14/protobuf-ruled.ts` | +1 / −1 | "every one" → the measured 16,202 / 16,204 |

## Declared limitations, pass 13

- **The row correspondence assumes a `type` node's row equals its field's row.** Verified
  by an agreement rate rather than trusted: 99.99% of `uses` edges land on a `type` row, so
  a systematic off-by-one would have shown as a low rate, not as plausible coverage. It is
  still a positional argument, not an identity.
- **The corpus for these probes is 1,666 files; the census walks 821.** The census admits
  18 repositories; the on-disk corpus holds protobuf in more. Every cover number in this
  pass is over 1,666 files and is therefore not comparable to the census's counts without
  dividing by roughly two. Pass 13 reports both and names which is which.
- **The 2.91% fix price depends on the sparse corpus.** With the three checkouts
  materialized the corpus would declare far more of the 3,088 names, and the return would
  rise. The number is a floor for this corpus, not for the language.
- **A partial emission is possible and was not taken.** Emitting the option edge only where
  it resolves would add 90 walkable edges and leave 2,998 references as a measured
  non-edge. That is defensible; it was not done because a 90-edge addition is inside the
  parse-loss band this lane cannot currently distinguish from noise (§ pass 11), so its
  effect could not be verified as a real change.
- **The 50 GB cleanup was mine to run; the fix is not.** I deleted only files older than
  10 minutes and only the `bb-wasm_*` pattern, so no other lane's in-flight parser was
  touched. I did not change `src/ast/engine.ts`, which is shared.

# PASS 14 — the whole battery re-verified, one probe that measured one file, and the last DERIVATION finding given an oracle

Nothing in `src/ast/real-protobuf-analyzer.ts` changed in this pass. Every emitted-type
count reproduces pass 13 to the unit. What this pass found is in the lane's
**instruments**: one that measured a single hand-written path and reported a whole
language from it, and one that had no oracle at all where an independent
implementation was sitting on disk unused.

## Every number from passes 1–13 reproduces at HEAD, and one moved mid-session

| measurement | value |
|---|---|
| analyzer-direct symbols / edges | **41,956 / 55,941** |
| through `parseFile` (the band) | 41,955 / 54,939 |
| `uses` / `contains` / `imports` / `exports` / `overrides` | **13,275 / 40,098 / 1,561 / 4 / 1** |
| both-ends resolution | `uses` **9,673 (72.87%)**, `contains` **39,787 (99.22%)**, `overrides` 1 (100%), `imports` 0, `exports` 0 |
| empty names / bad kinds / `unknown` endpoints / self-loops | **0 / 0 / 0 / 0** |
| edges under 0.7 confidence | **0** |
| fixtures | **10 pass / 0 fail** |
| `npx tsc --noEmit` | **no diagnostics** |
| mutants | **30 caught, 0 survived** |
| `verify-regex-census.ts` | **PASSED**, 0 protobuf rows |
| all 5 rulings | **0 construct occurrences** |
| `firing-check --files 120 protobuf` | **3/10 fired, 2,069 edges, 10/120 files** |
| `ontology-coverage-gate protobuf` | **exit 1** — `emitted 5/10 ruled-sound 3 FALSIFIED 2` |
| the same gate with the two wirings applied | **exit 0** — `emitted 5/10 ruled-sound 5 FALSIFIED 0` |
| `store-binding.mts --files 40` | 3,075 analyzer edges, **3,015 walkable (98.05%)**, 2,977 provably exact (96.81%) |
| `store-binding.mts --files 40 --no-derive` | **exit 1** — 0 symbols stored, `near "VALUES": syntax error` on every batch |
| incoming audit, 821 files | 38,551 published ids, **37,113 declarations with ≥1 inbound edge (96.27%)**, 1,438 with none |

### The one number that moved, and it moved inside a single session

`protobuf-ruling-table-proof.mts` runs the arbiter three times over the same 821-file
corpus in one process. Runs (a) and (b) printed `uses 13,275 / contains 40,098 /
imports 1,561`. Run (c) printed **13,267 / 40,072 / 1,559**. Same worktree, same
commit, same corpus, one process.

That is the pass-11 band, now measured **at the arbiter**, and it has a consequence
the earlier passes did not draw: **the arbiter's own `EMITTED` edge counts are not
reproducible to the unit.** A lane quoting an arbiter edge count as an exact number
is quoting a value with a run-to-run spread, and the arbiter prints no band beside it.
This lane's census numbers are quoted from a single named run for that reason.

## `parse-variance.mts` measured ONE file, and said so as if it were the language

```
// parse-variance.mts:50
const TARGET = "<corpus-root>/pb-googleapis/google/api/expr/v1beta1/source.proto"
```

That path is the victim one run happened to print. The probe can only ever re-measure
the file it was told about, and it would report `deterministic: yes` for every other
file in protobuf while the corpus lost one per run. This is the honesty contract's
population rule failing inside this lane's own file — the same rule that made the dart
census's documented command and its printed count disagree by half.

`lost-file-discovery.mts` replaces it with a derived population: the same working-tree
walk `protobuf-census.ts` performs, 4 production passes at the census's own width of
8, and a fixed analyzer reference computed **outside** the concurrent phase.

| measurement | value |
|---|---|
| population | **821 files**, 4 passes × 821 = **3,284 file-parses** |
| analyzer reference (sequential, outside the concurrent phase) | 41,956 symbols / 55,941 edges |
| production symbols, per pass | **41,882 / 41,902 / 41,952 / 41,955 — all four differ** |
| production edges, per pass | 54,833 / 54,863 / 54,937 / 54,939 |
| `uses` spread | 13,246 – 13,275 (**0.2185%**) |
| `contains` spread | 40,026 – 40,098 (0.1796%) |
| `imports` spread | 1,556 – 1,561 (0.3203%) |
| whole files lost | **3 of 3,284 file-parses (0.0914%)** — a DIFFERENT file each time |
| lost, run 1 | `pb-googleapis/google/api/expr/v1beta1/expr.proto` |
| lost, run 2 | `pb-reference/src/google/protobuf/source_context.proto` |
| lost, run 4 | `boundary/internal/proto/controller/api/services/v1/user_service.proto` |
| `parse-variance.mts`'s hardcoded target | in the population, **NOT discovered here** |

Each lost file printed `[BB-PARSE-ERR] protobuf | … | memory access out of bounds`.
So three findings, in order:

1. **The band is confirmed at 0.0914%**, inside pass 11's 0.0365–0.107%.
2. **It is present on 3 of 4 passes, not 1 of 4.** Passes 7 and 11 saw it once and
   recorded a rate; it is more frequent than one run suggests.
3. **There is no majority outcome.** All four passes produced a different total, and
   the analyzer reference 41,956 was reached by exactly one. "The bad run" is not a
   category here — there is no good run to compare against.

## One file is short on EVERY pass, and that is a different finding

```
boundary/internal/proto/controller/custom_options/v1/options.proto
controller.custom_options.v1.MaskMapping.this   kind=property   absent on 5 of 5 attempts
```

Deterministic is not the random fault. `partial-loss-detail.mts` names it, and
`universal-denylist-cost.mts` attributes it and prices the whole list.

## The shared denylist's comment is now false, with a counterexample attached

`src/ast/pool-worker.ts` `keepSymbol`'s `UNIVERSAL` set justifies two of its entries:

```
// Reserved in essentially every language parsed here. Kept unconditionally
// because no lane produced a legitimate declaration of any of them.
"this",
"super",
```

**This lane has now produced one.** `boundary/internal/proto/controller/
custom_options/v1/options.proto` declares a protobuf field named `this`. Protobuf has
no `this` keyword and no `this` expression, so the name has no construct to be noise
in. The denylist is **read** from the production source, not copied, and the read
refuses to run if it cannot delimit exactly one `const UNIVERSAL = new Set([` block —
which it did, on this probe's own first run, against an extraction bug. A loud failure
instead of a confident zero is the whole point of deriving it.

| measurement | value |
|---|---|
| denylist entries, read from `src/ast/pool-worker.ts` | **6** — `GlobalScope` `SCSS_FILE_SCOPE` `module_declaration` `package_manifest` `super` `this` |
| analyzer symbols / production symbols | 41,956 / 41,955 |
| declarations dropped | **1 of 41,956 (0.0024%)** |
| dropped, and on the denylist | `this` — `controller.custom_options.v1.MaskMapping.this`, kind `property` |
| dropped, and **NOT** on the denylist | **0** |
| denylist entries with a protobuf counterexample | **1 of 6** |
| denylist entries with none in this corpus | `GlobalScope` `SCSS_FILE_SCOPE` `module_declaration` `package_manifest` `super` |
| **STORED edges naming the dropped declaration** | **1** — `contains target=controller.custom_options.v1.MaskMapping.this` |

Two things that are findings rather than notes. The `NOT on the denylist` bucket being
**0** means that for protobuf the name denylist is the **only** thing standing between
this analyzer and the store — no prefix rule, no size fallback, no
`filterNoiseRelationships` loss is measurable on this corpus. And the stored
`contains` edge naming a symbol the store never published is the same class the
pool-worker comment itself attributes to the sql lane ("1 of 11,786 `contains` edges
left naming nothing"): one edge the graph asserts and cannot walk back from.

`super` has **no** protobuf counterexample in this corpus. That is a measurement of
this corpus, not a clearance: nothing here says `super` is safe.

## `overrides` has an oracle now — the DERIVATION finding is narrowed, not closed

Passes 8 and 10 recorded why `overrides` could not be adjudicated: *"protoc REJECTS
the construct"*. That is half right. `protoc` rejects the **file**, so there is no
descriptor — and it still **reports** the doubling as a diagnostic, from C++ code that
shares nothing with a tree-sitter grammar:

```
test.proto:40:25: "Value" is already defined in "sls.asfd.asfd.LogContent".
```

Same field, same scope, same line as the analyzer's edge. Agreement on all three is
checked programmatically, not read off. That is the **NAME** half. `protoc` says
nothing about whether the two declarations also share a field **number**, so a second
witness supplies it: an independent walk whose population is defined by the **node
type** — every `field` carrying a `field_number` — rather than by a descent path.

| witness | scope | shares the analyzer's grammar? |
|---|---|---|
| 1 — `protoc` 36.2 | a second declaration of field `Value` in `sls.asfd.asfd.LogContent` at line 40 | **no** |
| 2 — independent tree walk | a field number declared twice in one slot space | yes |

| measurement | value |
|---|---|
| `field` nodes seen | **25,631** |
| of those, with no `field_number` | **0** — a walk that saw nothing would read 0 and be caught here |
| messages / oneofs / extends / groups | 7,849 / 299 / 214 / 10 |
| `messages` and `extends` cross-check | **7,849 and 214 — identical to `protobuf-construct-probes.mts`, from code sharing nothing with it** |
| slots, distinct by (file, scope, number) | 25,631 / **25,630** |
| **slots declared more than once** | **1** |
| the one | `nvim-treesitter/…/test.proto:40` `sls.asfd.asfd.LogContent` number 2, declared as `Value` |
| analyzer `overrides` edges corpus-wide, through `parseFile` | **1** |
| every doubled slot carries an edge | **true** |

So "1 edge in 821 files" is no longer an assertion: the construct's corpus-wide count
is **1** by an independent walk, the analyzer emits **1**, and the name half is
confirmed by an implementation that shares no grammar. What remains unadjudicated is
the edge **DIRECTION** — later declaration to earlier — which is asserted by a fixture
and by nothing else. The file prints that in its own output rather than in a comment,
so a reader of the number sees the limit next to it.

### Four defects in that instrument, each of which produced a confident wrong number first

| # | the bug | the wrong number it printed |
|---|---|---|
| 1 | `childForFieldName("field_number")` — `field` carries **no field names** in this grammar | **0 declarations, 0 doubled slots**, against an analyzer emitting 1 edge: reads as a fabricated edge |
| 2 | `childForFieldName("extendee")` — the extendee is an unnamed `full_ident` | every file-level `extend` collapsed into one slot space |
| 3 | slot key omitted the FILE | every `Worker` in the corpus merged into one slot: **6,203 phantom doublings** |
| 4 | extendee resolved once at file scope instead of innermost-first | two different `MessageSetCorrect` types merged: **4 phantom extension collisions** |

Defect 4 is the one worth keeping. `test_messages_proto2.proto` declares
`MessageSetCorrect` inside **both** `TestAllTypesProto2` and
`TestAllRequiredTypesProto2`, and each `extend MessageSetCorrect` binds to its own.
Resolving the name once at file scope invents a conflict between two unrelated
extension numbers. **`protoc` accepts that file with exit 0**, which is what says so,
and the fix is protobuf's own rule: try the name innermost-first against the names the
file declares.

Defect 3 is the one that should worry the programme. It is the exact failure
`incoming-check.ts` exists to catch — *a name collision resolves* — committed by the
instrument written to catch it, and the only reason it was caught is that 6,203 was
absurd against a corpus where 1 was expected.

## Pass 14 gate table

| Command | Result |
|---|---|
| `npx tsc --noEmit` | **no diagnostics** |
| `npx tsx script/m14/protobuf-census.ts` | 821 ok / 0 fail; **41,956 / 55,941** analyzer-direct; 41,955 / 54,939 through `parseFile`; **0** empty names / bad kinds / `unknown` / self-loops; **0** under 0.7 |
| `npx tsx script/m14/protobuf-construct-probes.mts` | all 5 rulings **0**; `instantiates` row **0/0**; 94 observed node types |
| `npx tsx script/m14/run-fixtures.ts --lang protobuf` | **10 pass / 0 fail** |
| `npx tsx script/m12/verify-regex-census.ts` | **PASSED**, 0 protobuf rows |
| `npx tsx script/m14/tmp/protobuf/probe/mutant-sweep.mts` | **30 caught, 0 survived** |
| `npx tsx script/m14/firing-check.ts --files 120 protobuf` | **3/10 fired, 2,069 edges, 10/120 files**, 0 degraded |
| `npx tsx script/m14/ontology-coverage-gate.ts protobuf` | **exit 1** — `emitted 5/10 ruled-sound 3 FALSIFIED 2`, both rows the missing `differential.ts` `LANGS` entry |
| `npx tsx script/m14/protobuf-ruling-table-proof.mts` | run (c) **exit 0** — `emitted 5/10 ruled-sound 5 FALSIFIED 0` |
| `npx tsx script/m14/protobuf-incoming-audit.mts` | 8,524 tracked / 120 offered / **10 on disk**; 38,551 ids; **96.27%** with an inbound edge |
| `npx tsx script/m14/tmp/protobuf/probe/store-binding.mts --files 40` | **3,075 / 3,015 (98.05%) / 2,977 exact (96.81%)** |
| `… --no-derive` | **exit 1**, 0 stored, `near "VALUES": syntax error` |
| `npx tsx script/m14/tmp/protobuf/probe/lost-file-discovery.mts --runs 4` | 3,284 file-parses, **3 whole files lost (0.0914%)**, 4 different totals |
| `npx tsx script/m14/tmp/protobuf/probe/partial-loss-detail.mts` | `…MaskMapping.this` absent **5/5** |
| `npx tsx script/m14/tmp/protobuf/probe/universal-denylist-cost.mts` | **1 of 41,956** dropped, `this`, denylist bucket **1**, other bucket **0**, **1 stored edge** left naming it |
| `npx tsx script/m14/tmp/protobuf/probe/overrides-oracle.mts` | witness 1: `protoc` exit 1, **1** redefinition, agrees on field/scope/line. witness 2: **25,630 slots, 1 doubled, 1 edge, every one covered** |

## §8 items — one is new, four are unchanged, and all four are re-confirmed at HEAD

**NEW, and it is the highest-severity item in this report.**

> `src/ast/pool-worker.ts`, `keepSymbol`, the `UNIVERSAL` set — remove `"this"`.
> *Why, measured:* `boundary/internal/proto/controller/custom_options/v1/options.proto`
> declares the protobuf field `controller.custom_options.v1.MaskMapping.this`.
> Protobuf reserves nothing named `this`. The comment justifying the entry reads
> "no lane produced a legitimate declaration of any of them"; this lane has now
> produced one, deterministically, on 5 of 5 attempts. Cost of the entry on this
> corpus: **1 symbol of 41,956 (0.0024%)** and **1 stored `contains` edge left naming
> a declaration that does not exist in the store**.
> *Shape of the fix:* the file already has the right structure — a per-language
> `RESERVED` map consulted only for languages that reserve a name, which is how
> `self`, `me`, `root`, `program` and `unknown` were each removed with a lane and a
> count. `this` belongs out of `UNIVERSAL` and into that map for the languages that
> actually reserve it. `"super"` has **no** protobuf counterexample in this corpus,
> which is a measurement of this corpus and not a clearance; it should move with
> `this` or stay with a stated reason.
> *Not edited here:* `src/ast/pool-worker.ts` is shared machinery.

**UNCHANGED and re-confirmed at HEAD, with the symptom reproduced today:**

> **`src/ast/parallel-indexer.ts:2164-2165`** — `insertSymbol` still carries TWO
> `VALUES` clauses (31 placeholders then 30). Re-measured this pass with
> `store-binding.mts --files 40 --no-derive`: **every batch throws
> `near "VALUES": syntax error`, 0 symbols are stored, and the probe exits 1** with
> `no index for project … — post-processing derives from indexed symbols`. For
> protobuf the corpus is `pb-reference/src/google/protobuf`, the densest cross-file
> reference set available, and **not one symbol reaches the store**. Every lane's
> store-level measurement is blocked by this one line.

> **`script/m14/differential.ts`** — add to `LANGS`:
> `protobuf: { wasm: "tree-sitter-protobuf.wasm", analyzerFile: "real-protobuf-analyzer", className: "RealProtobufAnalyzer", ext: "proto" },`
> *Why:* the gate resolves its grammar as `(LANGS as any)[LANG]?.wasm ??
> "tree-sitter-bash.wasm"`, so with `protobuf` absent both grammar-inventory rulings
> are adjudicated against **bash's** node-type table and the arbiter reports
> `calls FALSIFIED — the grammar DOES produce function_definition` and
> `instantiates FALSIFIED`, and exits 1. The gate's own detail string says
> `WRONG GRAMMAR — this probe was handed a tree whose root node is 'program', not
> 'source_file'`. All four values are already carried at
> `script/m14/run-fixtures.ts:91`. With the line added, this lane's arbiter reports
> **`emitted 5/10 ruled-sound 5 FALSIFIED 0`, exit 0** — measured, run (c) of
> `protobuf-ruling-table-proof.mts`.

> **`script/m14/incoming-check.ts`** — `orphans` is computed as
> `declaredNames.filter(n => !named.has(n))`, where `declaredNames` holds `s.name`
> (bare) and `named` is keyed by `rel.target` (qualified). Re-confirmed today on 9
> fixture files: the same run prints **122 symbols, `contains` 113 edges into 113
> distinct declarations — and `declarations nothing names (orphans): 122 of 122`**.
> A line that says every declaration is unnamed by any edge, in the same run that
> says 113 declarations are named by an edge. Either index `declaredNames` by
> `qualifiedName` or count orphans against the key space `named` uses.

> **`src/ast/engine.ts:700-711`** — every parser initialization writes a fresh
> uniquely-named copy of the grammar to the OS temp dir and never removes it. Re-measured
> today: **332 leaked files / 1.3 GB** had re-accumulated, 167 of them older than 10
> minutes. I deleted only those 167 (`-mmin +10`, so no parser was mid-initialization)
> and recovered the space; I did not edit the shared file. Pass 13's analysis stands: an
> unlinked file that a reader already has open keeps working on Linux, so a process can
> unlink its OWN copy (`procTag` contains its pid) and bound the directory per-process
> with no cross-process window.

**NEW, and it is a report item about an instrument rather than about a language.**

> **`script/m14/ontology-coverage-gate.ts` prints an `EMITTED` edge count with no
> band.** Measured today: three runs of the arbiter over one corpus in one process gave
> `uses` 13,275 / 13,275 / **13,267** and `contains` 40,098 / 40,098 / **40,072** — a
> spread of 0.06%–0.07% from a fault that lives in shared runtime state, not in any
> lane's analyzer. A count printed without its population and its spread reads as
> exact. This is the honesty contract's population rule applied to the arbiter itself.

## Declared limitations, pass 14

- **`overrides` is still one DERIVATION finding.** It is now *narrowed*: the construct's
  corpus count is measured at 1 by an independent walk and the name half is confirmed by
  `protoc`, which shares no grammar with this lane. The edge **direction** is asserted by
  a fixture and by nothing else, and witness 2 shares the tree-sitter grammar with the
  analyzer, so a grammar bug inventing a `field` node would be invisible to it.
- **Witness 2 measures doubling WITHIN a file**, which is the unit `protoc` compiles.
  **125 of 214** `extend` blocks in this corpus target a type the file does not declare
  (89 resolved against names the file does declare), so a cross-file extension-number
  conflict is outside its reach. Declared, not claimed.
- **The four instrument defects in `overrides-oracle.mts` were each caught by an
  absurdity check, not by construction.** 0 declarations and 6,203 doublings were both
  wrong and both printed without an error. The instrument's self-checks are the
  `field_nodes_seen` / `without_a_field_number` pair and the agreement with
  `protobuf-construct-probes.mts` on `messages` and `extends`; a future change that
  breaks the walk has to break one of those to be noticed.
- **The parse band is a range and this pass did not narrow it.** 0.0914% on 3,284
  file-parses is one measurement of a rate pass 11 gave as 0.0365–0.107% over 8,210.
  Ten passes would be cheap here and were not run: the probe can be killed by the fault
  it measures, and every extra pass is another chance to be killed.
- **`this` cost 1 symbol of 41,956 and this corpus is 9.6% of the tracked `.proto`
  files** (281 of 7,984 on disk across the three sparse checkouts). The 0.0024% is a
  floor for this corpus. `super` has no counterexample here at all, which says nothing
  about a corpus that declares one.
- **`src/ast/real-protobuf-analyzer.ts` is untouched at HEAD** and every emitted-type
  count reproduces pass 13 exactly. This pass's four findings are all in instruments,
  and three of the four were found by a number being absurd rather than by a check.

## Nine shared gates cannot start at all — found while trying to run one of them

This lane's verdict table has a hand-written "Emitted?" column, and the gate that
machine-checks that column is `script/m14/verify-doc-truth-emissions.ts` — the gate
commissioned after **eight** FALSE_NEGATIVE cells were found in analyzer docs by hand.
Pass 2 recorded a defect *inside* that gate (it skips the first body row of any claim
table, so a `yes` row in first position goes unchecked). It turns out the gate does not
run at all, so that defect and every other lane's column are currently unchecked.

`package.json` declares `"type": "module"`, and these nine files use a top-level
`__dirname`, which does not exist in an ES module. Verified under **both** runners:

```
$ npx tsx script/m14/verify-doc-truth-emissions.ts
/home/…/script/m14/verify-doc-truth-emissions.ts:131
const REPO_ROOT = path.resolve(__dirname, "..", "..")
                               ^
ReferenceError: __dirname is not defined in ES module scope

$ node --import tsx script/m14/verify-doc-truth-emissions.ts     # identical
```

| file | line | what it gates |
|---|---|---|
| `script/m14/verify-doc-truth-emissions.ts` | 131 | the "Emitted?" column of **every** analyzer doc — this lane's included |
| `script/m14/verify-analyzer-hygiene.ts` | 27 | analyzer hygiene |
| `script/m14/verify-corpus-census.ts` | 31 | corpus census |
| `script/m14/verify-fixture-coverage.ts` | 38 | fixture coverage |
| `script/m14/verify-attr-line-base-920.ts` | 48 | attribute-line baseline |
| `script/m14/verify-parse-success.ts` | 75 | parse success |
| `script/m14/verify-probe-battery.ts` | 24 | the probe battery |
| `script/m14/owner-spot-check.ts` | 15 | honesty contract §5.6, the human spot-check ritual |
| `script/m14/tmp/svelte-heritage-corpus.ts` | 16 | (a lane's own scratch script) |

Measured scope, not an estimate: **24** files under `script/` use `__dirname`; **9** of
them fail to start, and the other 15 run. The failure is therefore not universal — it is
these nine.

**§8, one line each, no re-derivation needed:** replace
`path.resolve(__dirname, "..", "..")` with the ESM equivalent
`path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..")`,
adding `import { fileURLToPath } from "node:url"`. `verify-js-census.ts` and
`verify-orphaned-mutants.ts` in the same directory already do this and run, so the
working form is in the tree.

**Why it is in this lane's report rather than only in a shared-file list:** a gate that
cannot run cannot report a defect, and this lane's own verdict table is exactly the
artifact it checks. Until it runs, the "Emitted?" column in §"Verdict per type" above is
**hand-verified and not machine-checked**, and the first-body-row defect pass 2 found in
it is still live behind a crash.

# PASS 15 — two of this lane's own blocker claims falsified, and 1,763 ambiguous edges priced

Nothing in `src/ast/real-protobuf-analyzer.ts` changed in this pass. Every emitted-type
count reproduces pass 14 to the unit. All four findings are in instruments, and **three of
the four were wrong measurements that this lane had already written down.**

---

## The first correction: nine shared gates DO start, and this lane's table is machine-checked

Pass 14 ended with a section headed *"Nine shared gates cannot start at all"*, and with
this sentence about its own verdict table:

> Until it runs, the "Emitted?" column in §"Verdict per type" above is **hand-verified
> and not machine-checked**

The reason given was real: `script/m14/verify-doc-truth-emissions.ts` uses a top-level
`__dirname` and `package.json` declares `"type": "module"`. It was verified under
`npx tsx` and `node --import tsx`. **Both runners crash. Neither is the runner the gate
declares.** The gate's own USAGE block reads:

```
 *   bun run script/m14/verify-doc-truth-emissions.ts             # writes the register, exits 1 on a lie
```

`protobuf-runner-probe.mts` measures the claim instead of arguing it. The population is
derived from **TypeScript AST identifier nodes** — an `Identifier` whose text is
`__dirname` — so comments and string literals are invisible by construction rather than
by a filter that could be wrong. Each file is then run under both runners.

| measurement | value |
|---|---|
| files walked under `script/` | **1,194** |
| files holding a `__dirname`/`__filename` **identifier node** | **15** |
| such identifier nodes, total | **15** |
| those whose own header declares `bun run` | **9** |
| `bun run` — started | **15 of 15** — `CRASH_DUNDER` **0**, `STARTED_EXITED` 11, `STARTED_RUNNING` 4 |
| `npx tsx` — started | **7 of 15** — `CRASH_DUNDER` **8**, `STARTED_EXITED` 7 |
| start under **both** runners | **7** |
| **start under `bun` only** | **8** — a tsx-only check calls these "cannot start" |
| start under `tsx` only / neither | **0** / **0** |

The ninth file pass 14 listed, `script/m14/tmp/svelte-heritage-corpus.ts`, sits in a `tmp/`
directory this probe's walk excludes by design, so it was run directly: **1 identifier
node at line 16, starts under `bun`, crashes under `npx tsx`.** All nine of pass 14's nine
start under the runner their own headers name.

**What survives and what does not.** The portability fact is real and worth a §8 line: a
Node ES module has no `__dirname`, so these files cannot be run under `tsx`/`node`, and
`verify-js-census.ts` / `verify-orphaned-mutants.ts` in the same directory already carry
the working `fileURLToPath` form. The **blocker does not survive.** An ESM fix would be a
portability improvement, not an unblock, and reporting it as the second-highest item in
this lane would have been wrong.

### And the table it was blocking now runs, on this lane

`protobuf-doc-truth-proof.mts` runs the shared gate and reimplements none of it. Scoping
uses the gate's own `--root` flag, read from its own USAGE block; `--no-write` keeps the
shared register `docs/DOC-TRUTH-EMISSIONS.md` untouched.

| run | exit | result |
|---|---|---|
| A `--selftest` | **0** | **12 of 12 cases** — it can still report a disagreement |
| B `--root <this lane> --no-write` | **0** | `1 analyzers, FALSE_NEGATIVE=0 FALSE_POSITIVE=0 UNDOCUMENTED=0 MISSING_DOC=0 NO_CLAIM_TABLE=0 -> PASS` |
| C whole tree `--no-write` | 1 | `48 analyzers, FALSE_NEGATIVE=7 FALSE_POSITIVE=0 UNDOCUMENTED=43` — **0 lines mention protobuf** |
| C, `verify-honesty.ts` | 6 | 24 failures tree-wide; **0 name a protobuf file** |

A is run **first**, because a gate that cannot fail and reports nothing is
indistinguishable from a gate that passes. So the "Emitted?" column is machine-checked
and it agrees. What a pass here does **not** mean: the gate never looks at a count. It
compares the emitted surface against the yes/no cells, so it says the column is honest
about *which types fire*, not that the numbers beside them are right.

### Two defects in the probe that produced them, and one in the proof

| # | the defect | the wrong thing it printed |
|---|---|---|
| 1 | the tsx column ran `npx <file>`. `tsx` is a **loader**, not an interpreter, so that asks npx for a binary named after the file | `CRASH_DUNDER 0` for all 15 files — for a file that crashes under `npx tsx <file>` in two seconds |
| 2 | exit code was read as started-or-not | merged 9 working gates into "OTHER_ERROR", in the direction that makes a working gate look broken |
| 3 | the proof read the summary off stdout; the gate prints it on `console.error` | "(no summary line)" on exactly the runs that **passed** |

Defect 1 was caught because a zero contradicted a crash any operator can reproduce by
hand. Defect 3 was caught because the run that passed was the run that said nothing.

---

## The second correction: 1,763 "ambiguous" edges are 222 ids, and 90 of the 2,702 duplicates are packages

The incoming-edge brief names its worst case: *"A TARGET THAT RESOLVES TO MORE THAN ONE
PUBLISHED SYMBOL. The reverse walk picks one by a rule nobody chose."* The audit measures
it — `uses` **1,461** edges whose target is published by >1 file, `contains` **302** whose
source is. `protobuf-duplicate-id-provenance.mts` takes that apart, because a count of
1,763 is not yet a finding. It can be three different things.

| class | count | what it is |
|---|---|---|
| package ids | **90** | `metadata.isProtoPackage`. A package is a **namespace**, and N files declaring `package X;` is correct protobuf. Widest: `proto2_unittest <- 37 files`. Nothing is ambiguous. |
| declaration ids, one declaration text | **2,390** (91.50%) | the same declaration copied. Widest: `helloworld.Greeter.SayHello <- 8 files`. |
| declaration ids, **more than one** declaration text | **222** (8.50%) | two genuinely different declarations under one fully-qualified name |

**The discriminator is the declaration's bytes, not the file's.** `range.startIndex` is the
first non-comment child's start (`real-protobuf-analyzer.ts:204`), so slicing
`content[startIndex..endIndex]` excludes the license header and the doc comment. That is
the whole difference between the four `helloworld.proto` copies, and classifying by
whole-file bytes would have reported **1,169** divergent ids and called **947** of them
collisions when they are one declaration with four license headers.

| measurement | value |
|---|---|
| corpus / files read / failed | 821 `.proto` in 18 repositories / **821 / 0** |
| symbols seen / with an id / with no usable byte range | 41,956 / **41,956 / 0** |
| distinct published ids | **38,551** |
| ids published by >1 file | **2,702** |
| — by whole-file bytes: one text / more than one | 1,443 / **1,169** |
| — by DECLARATION bytes: one text / more than one | **2,390 / 222** |
| declarations duplicated across **>1 repository** | **1,601** (61.29%) |
| duplicated **within one** repository | **1,011** (38.71%) |

38,551 and 2,702 match `protobuf-incoming-audit.mts` exactly, from an instrument that
shares no code with it.

### Edge attribution — the number the graph actually walks

Every endpoint of all 55,941 edges, looked up in the class map. This reconciles to the
unit with `protobuf-census.ts`, which is the check that it was computed from the right
population: `uses` 26,550 = 13,275 × 2; `imports` 3,122 = 1,561 × 2; `contains` 82,200 =
41,100 × 2, and 41,100 is the census's analyzer-direct 40,098 **plus the 1,002** the
shared pipeline drops on name length.

| type | endpoints | unique | package | sameDecl | diffDecl | notPublished |
|---|---|---|---|---|---|---|
| `uses` | 26,550 | 21,288 (80.19%) | 0 | 4,253 | **956** | **53** |
| `contains` | 82,200 | 68,252 (83.03%) | **3,361** | 8,361 | **2,226** | 0 |
| `imports` | 3,122 | 0 | 0 | 0 | 0 | **3,122 (100%)** |
| `exports` | 8 | 0 | 0 | 0 | 0 | **8 (100%)** |
| `overrides` | 2 | 2 | 0 | 0 | 0 | 0 |

Three things fall out of that table, and they answer three of the brief's deliverables.

**C — external versus never indexed, kept apart.** `imports` and `exports` are
**3,130 endpoints, 100% module paths, 0 missed declarations.** That is external by
design — both endpoints of a cross-file module edge are paths, not symbols — and it is the
same convention `real-css-analyzer.ts` and `real-dart-analyzer.ts` use. `contains`' 3,361
`package` endpoints are the file's `package` holding its top-level declarations, by
design. The genuine analyzer-side residue is `uses`: **53** endpoints naming nothing
published, which is the incoming audit's `unbound 49 + hopeless 4` from an independent
walk. That is the whole of it.

**B — the ambiguity, closed as far as it can be.** 91.50% of the duplicated declarations
publish **one** declaration text, so there is nothing to disambiguate: the edge already
carries the fully-qualified id, and every copy is that same declaration. For the remaining
**222**, protobuf's identity *is* the fully-qualified name, and two upstream releases both
declare it, so **no analyzer-side rule can separate them** — the ambiguity is in the
corpus's namespace, not in the resolution logic. The mitigation belongs in the consumer
layer, which the brief assigns elsewhere. Naming the files rather than the count:

| file declaring a genuinely-ambiguous id | id-mentions | repositories |
|---|---|---|
| `descriptor.proto` | **318** | **4** |
| `raft.proto` | 82 | 2 |
| `type.proto` | 48 | 2 |
| `ruby_generated_code_proto2.proto` | 28 | 1 |
| `ruby_generated_code.proto` | 28 | 1 |
| … 29 distinct filenames in total | | |

Different releases of the same well-known file vendored into different repositories:
`kubernetes/third_party/protobuf`, `kong/spec/fixtures/grpc`,
`dart-sdk/…/protobuf_handler/protos`, and `pb-reference/src/google/protobuf` each ship a
`descriptor.proto`, and an editions-era one declares a different `FeatureSet` and
`Edition` from a 3.x one. `protoc` would reject any compilation unit holding two of them;
each is a correct file in its own right.

### Within-file edge redundancy — the number that was 4,061 and should have been 0

Measured because the first version of this probe reported **4,061** redundant edges, and
every one of those numbers was wrong for a reason worth recording.

| measurement | value |
|---|---|
| byte-identical including metadata — **the same edge emitted twice** | **0** |
| same ends + line, differing **only** in metadata | **38** — all `uses` |
| same ends, **different** line | **7** — all `imports` |

The 38 are an rpc whose request and response are the same message: the analyzer writes
`metadata.role` of `rpcRequest` and `rpcResponse` on the two edges
(`real-protobuf-analyzer.ts:974`), so they are two facts. The 7 are one file —
`nvim-treesitter/tests/query/highlights/proto/test.proto` has **8** statements importing
`github.com/gogo/protobuf/gogoproto/gogo.proto`, so 8 edges at 8 lines is correct.

### Five defects in this probe, each of which printed a confident wrong number first

| # | the defect | the wrong number it printed |
|---|---|---|
| 1 | the corpus walk also skipped `vendor` | **686 files** against the census's **821** — docker's 135 vendored protos, gone |
| 2 | no package/declaration split | `proto2_unittest <- 37 files, 37 distinct hashes` as its widest "collision" |
| 3 | the dedup key could not see `metadata` | **1,074** redundant `uses` that are 1,074 rpc request/response pairs |
| 4 | the dedup sets lived for the whole **corpus**, not per file | **3,018** redundant `contains` — `descriptor.proto` vendored 4 ways, each copy emitting the same edge at the same line |
| 5 | the key read `r.line`; the field is `line_number` (`src/ast/types.ts:143`) | a "same ends, different line" column reading **0 by construction** |

Defect 4 was caught by an independent per-file walk that measured 0 redundant `contains`
edges — the disagreement between two instruments is what surfaced it. Defect 5 was caught
by noticing that a column which can only ever be 0 is not a measurement. Both are the
pass-10 lesson (`6,203` phantom doublings) arriving again in a different instrument.

---

## Pass 15 gate table

| Command | Result |
|---|---|
| `npx tsc --noEmit` | **no diagnostics** |
| `npx tsx script/m14/protobuf-census.ts` | 821 ok / 0 fail; analyzer-direct **41,956 / 55,941**; through `parseFile` 41,902 / 54,863; **0** empty names / bad kinds / `unknown` / self-loops; **0** edges under 0.7 |
| `npx tsx script/m14/protobuf-construct-probes.mts` | all 5 rulings **0**; `instantiates` **0/0**; 94 observed node types; `uses` construct rows 13,275 / 40,098 / 1,561 / 4 / 1 |
| `npx tsx script/m14/run-fixtures.ts --lang protobuf` | **10 pass / 0 fail** |
| `npx tsx script/m12/verify-regex-census.ts` | **PASSED**, 0 protobuf rows |
| `npx tsx script/m14/tmp/protobuf/probe/mutant-sweep.mts` | **30 caught, 0 survived** |
| `npx tsx script/m14/firing-check.ts --files 120 protobuf` | **3/10 fired, 2,069 edges, 10/120 files**, 0 degraded |
| `npx tsx script/m14/ontology-coverage-gate.ts protobuf` | **exit 1** — `emitted 5/10 ruled-sound 3 FALSIFIED 2`, both rows the missing `differential.ts` `LANGS` entry |
| `npx tsx script/m14/protobuf-ruling-table-proof.mts` | run (c) **exit 0** — `emitted 5/10 ruled-sound 5 FALSIFIED 0` |
| `npx tsx script/m14/protobuf-incoming-audit.mts` | 8,524 tracked / 120 offered / **10 on disk**; 38,551 ids; **96.27%** with an inbound edge |
| `npx tsx script/m14/protobuf-duplicate-id-provenance.mts` | 821 files / 41,956 symbols; 38,551 ids; 2,702 duplicated = **90 package + 2,390 one-declaration + 222 multi-declaration**; within-file redundancy **0** |
| `npx tsx script/m14/protobuf-runner-probe.mts` | 1,194 files walked; 15 with a `__dirname` identifier; **bun 15/15 start, tsx 7/15** |
| `npx tsx script/m14/protobuf-doc-truth-proof.mts` | A selftest **12/12** exit 0; B this lane **1 analyzers, 0 findings, PASS** exit 0; C whole tree exit 1 with **0 protobuf rows** |
| `bun run script/m14/verify-honesty.ts` | exit 6, 24 failures tree-wide; **0 name a protobuf file** |

## §8 items — one is WITHDRAWN as a blocker, one is unchanged, one is new

**WITHDRAWN. The nine `__dirname` files are not blocked.** Measured: **15 of 15 start
under `bun run`**, the runner their own USAGE blocks name; 8 of 15 crash under
`npx tsx`. The §8 item asking for nine rewrites is downgraded from *the gate cannot run*
to *these files are not portable to Node ESM*, and the fix is the same one line each:
`path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..")`.
`verify-js-census.ts` and `verify-orphaned-mutants.ts` in the same directory already do
this and run. Not edited here: shared machinery.

**UNCHANGED, re-confirmed at HEAD, and it is the one that matters most:**

> **`src/ast/parallel-indexer.ts:2164-2165`** — `insertSymbol` still carries TWO
> `VALUES` clauses (31 placeholders then 30). Every batch throws
> `near "VALUES": syntax error`, **0 symbols are stored**. Laptop C is building the
> incoming resolution layer and the schema work on top of a store that accepts no
> symbols.

**NEW, and it is an instrument report rather than a language one:**

> **`script/m14/verify-doc-truth-emissions.ts` reads its summary from a stream that
> `execFileSync` drops.** It prints the verdict line with `console.error`, so any harness
> that captures stdout alone reports "(no summary line)" on exactly the runs that
> **passed**. `protobuf-doc-truth-proof.mts` had this bug and it is the shape a CI wrapper
> would have. Worth a note in the gate's USAGE block, or the line moved to stdout.

## Declared limitations, pass 15

- **The 222 genuinely-ambiguous ids are not adjudicated, and cannot be from this lane.**
  Their ambiguity is two upstream releases declaring one fully-qualified name; protobuf's
  identity is that name. This pass classified them and named the files. It did not
  disambiguate them and does not claim a rule that would.
- **The declaration-level hash is a byte slice, not a parse.** Two declarations differing
  only in a trailing comment or in whitespace hash as **different**, which over-counts
  divergence — the conservative direction, since it inflates the class a reader should
  worry about. The 222 is an upper bound on genuine divergence, not a point estimate.
- **`sameDecl` under-counts too, in the other direction.** If two files declare the same
  name with the same bytes but different *meanings* because the same text is compiled
  under different `import` roots, this probe cannot see it: it compares declarations, not
  name binding.
- **Id provenance is the analyzer-direct population**, not production. pool-worker's symbol
  projection drops per-symbol `metadata`, so `metadata.id` does not survive it. Every
  figure above is labelled, and it reconciles with the census's analyzer-direct column.
- **The arbiter's own `EMITTED` edge counts still print with no band.** Measured again
  today across three runs in one process: `uses` 13,275 / 13,275 / 13,267. Pass 14's item
  stands unchanged.
- **The parse band is a range and this pass did not narrow it.** Through-`parseFile`
  figures today are 41,902 symbols / 54,863 edges, inside pass 14's 41,882–41,955 /
  54,833–54,939. One `expr.proto` parse was lost on this run, as on every run.
- **This pass changed no analyzer code**, and three of its four findings were wrong
  measurements this lane had already written down. That is the same ratio pass 14
  reported and it is the reason the probe battery exists: an instrument that agrees with
  nothing cannot be caught, and one that agrees with the wrong thing is worse.

# PASS 16 — the last unmeasured endpoint, measured; and 1,516 edges that were not external

Fifteen passes in, every emitted type had its endpoint resolution measured except one:
`imports` and `exports`, 1,565 edges, recorded since pass 3 as **"0% by design"**.
This pass measured both halves of that edge and **both halves were wrong** — the
source half was a defect and the target half was a claim about the language standing
in for a claim about the corpus.

| | pass 15 | pass 16 |
|---|---|---|
| `imports`/`exports` source resolves | 0 of 1,565 (**0.00%**) | **1,560 of 1,565 (99.68%)** |
| source ambiguous (shared basename) | 967 (**61.8%**) — unmeasured until now, asserted as prose | 5 edges, the files declaring no package |
| `imports`/`exports` target names a corpus file | not measured | **1,516 of 1,565 (96.87%)** |
| target names nothing | not measured | **49 (3.13%)** |
| edge counts | 1,561 / 4 | 1,561 / 4 — unchanged |

Edge counts are unchanged to the unit, which is the check that this was an endpoint
fix and not a new edge: 41,956 symbols / 55,941 edges analyzer-direct, 41,955 /
54,939 through `parseFile`, 0 empty names, 0 bad kinds, 0 `unknown` endpoints, 0
self-loops, 0 duplicate analyzer ids, and `firing-check --files 120` reporting the
same **2,069 edges from the same 10 of 120 files** it reported before the change.

## The source: a basename, worth 1,560 unresolvable endpoints

`script/m14/protobuf-module-edge-sources.mts`, 821 `.proto` files in 18
repositories, production `parseFile`:

```
module edges                                       1,565   (imports 1,561 + exports 4)
files carrying a module edge                         557
source resolving to a published symbol id                0   ( 0.00%)
source resolving after this change                   1,560   (99.68%)
  ... in the analyzer's metadata.id set              1,560
  ... in the id a consumer re-derives from the
      STORED symbol (ownerName.name / qualifiedName) 1,560
files declaring a package                             810
files declaring none                                   11
basenames shared across the corpus                    112   covering 424 files
module edges whose source basename is shared          967   (61.8%)
```

The second population is the one that matters. `redrawnIdSet` is measured against
`ownerName + "." + name` / `qualifiedName` / `name` rather than `metadata.id`, because
pool-worker's symbol projection (pool-worker.ts:855-895) drops per-symbol `metadata`
— so `metadata.id` does not survive production and an id set built from it would
understate what a real consumer can bind. Both sets read 1,560.

The source is now the file's own `package` namespace. This is not a new idea in this
analyzer: `addSymbol(pkg, { kind: Namespace })` already publishes it and 7,166
`contains` edges already hang the file's top-level declarations from it, so after this
change `contains` and `imports` agree about what owns a file. In the fixture
`imports-and-editions` both label sets now name `imp.v1`.

**What it costs, counted rather than asserted.** 90 packages are declared by more than
one file; **66** of them by more than one *importing* file, so **810 of the 1,560**
edges land on a namespace another file's edges also land on:

```
files per shared importing package
 2:34   3:7   4:7   5:3   6:2   7:3   8:3   9:1   12:2   14:1   18:1   20:1   24:1
```

The widest is `controller.api.services.v1`, 24 files. That is aggregation — and it is
worth being precise about what it replaces, because "it aggregates" is the objection
and it was already aggregating: today those same edges are merged onto one
**unresolvable** basename node, keyed on a spelling that two unrelated packages share
(112 shared basenames, 424 files). The change makes the merge key published and
semantically the owner. The alternative — a per-FILE node — would keep the
granularity exactly, and a `.proto` file is not a protobuf declaration, so minting one
would be inventing a symbol the language does not have. Declared, not hidden.

**The fallback arm, and why it is a fixture.** 11 of 821 files declare no package and
carry 5 of the 1,561 `imports` edges; they keep the basename and are marked
`metadata.moduleOwner: "basename"`, so a consumer can tell an external-by-necessity
source from a name the analyzer failed to publish without re-deriving it. That arm had
**no fixture**, because all ten pre-existing protobuf fixtures declare a package — so
a suite built from them alone would have passed an analyzer that read `pkg`
unconditionally and published an edge whose source was the empty string, and would
equally have passed one that had never made this change. `module-edge-source-fallback`
pins both arms. Its line numbers were first authored as 13/17/18 and the fixture
**failed**, because the header comment was miscounted rather than the file read; that
is recorded in the fixture's own rationale, because it is the `authoredBeforeAnalyzerRun`
discipline working rather than a near miss worth forgetting.

## The target: 96.87% of these edges point at a declaration this lane already holds

`script/m14/protobuf-import-target-audit.mts`, same corpus, matching each target
against every `.proto`-terminated path **suffix** of every corpus file — never a
basename, because a target is an include-root-relative path and a basename match would
manufacture agreement no include root could produce:

```
module edges                                  1,565
distinct targets                                255
target names exactly ONE corpus file           876   (55.97%)
target names 2+ corpus files                   640   (40.89%)
  every candidate declares the SAME package    634
  candidates DISAGREE on the package              6   (3 distinct targets)
target names NO corpus file                      49   ( 3.13%)
edges resolvable to ONE published symbol id
  given a cross-file resolution context       1,510   (96.49%)
```

**So "external by design" was wrong on 1,516 of 1,565 edges.** Those targets name
files this lane's index already holds. They are not external — they are unconnected,
and the two are indistinguishable in a resolution count while being opposite findings.
This is the separation the incoming workstream asks for, and it is the second time in
this pass that a recorded "by design" turned out to be an unmeasured assumption.

The 634 agreeing candidates are the interesting half. `helloworld.proto` names 9
corpus files, `types.proto` names 7, `google/protobuf/descriptor.proto` names 4 — so
the edge is ambiguous **as a file** while being unambiguous **as a symbol**, because
all the candidates declare the same package and the graph walks to symbols. The
converse is the residue, and it is named rather than counted:

| target | candidate packages |
|---|---|
| `helloworld.proto` | `hello`, `helloworld` |
| `types.proto` | `docker.swarmkit.v1`, `forwarding`, `identity`, `mfa`, `proto`, `raft`, `storagepacker` |
| `any.proto` | `google.protobuf`, `opaqueany` |

Six edges, three targets, and `import "types.proto"` naming a file that seven unrelated
packages publish. No include-root-blind context can bind those, which is why they are
counted separately from the 1,510 rather than folded into it.

**The 49 that are genuinely external are two problems wearing one number.** A target
whose first segment carries a dot is a host-qualified **module path**:
`github.com/docker/swarmkit/api/types.proto` is how a Go module names a file, and
`protoc` binds it through a module proxy rather than an include root, so no
include-root mechanism can bind it however correct.

```
module-path-shaped    30 edges, 7 targets   github.com/docker/swarmkit/… (27), planetscale (2), hashicorp (1)
include-root-shaped   19 edges, 7 targets   etcd/api/… (16), xds/data/orca/… (2), google/protobuf/java_features.proto (1)
```

The 19 are recoverable by widening the corpus and never by fixing the analyzer.

## §8 — the target item, priced rather than proposed

> **`src/ast/types.ts` — `AnalyzeContext` needs a project-level companion index of
> `import` path → declaring file's package.** The shape already exists on that
> interface: `overrideCompanion` is a `Map` the caller builds from previously-parsed
> files and the analyzer reads, and it exists for exactly this reason ("project-level
> companion index for cross-file override-target resolution"). `real-protobuf-analyzer.ts`
> would read it to bind an `imports`/`exports` target to the declaring file's package
> symbol, and would fall back to the path as written when the path is absent.
>
> **Why, with the number:** 1,510 of 1,565 module edges resolve to exactly one
> published symbol id under this rule — 876 with no disambiguation at all, and 634
> because every candidate file agrees on the package. Without it, 96.49% of these
> edges point at declarations the index holds and cannot reach, which is the
> `bb_impact` half of the incoming workstream for this language.
>
> **Not done here, deliberately:** `analyze()` receives one file, so the information
> does not exist inside this lane. Measured by `script/m14/protobuf-import-target-audit.mts`.

## A stale claim in this document's own header, found while checking the above

The `Relationship ontology` section listed `contains` as "message→oneof,
**oneof→field**". Pass 2 had already measured and written down the opposite — that
there is deliberately no edge from a oneof to its fields, because membership and
grouping are different relations — and the header was never corrected, so the two
sections of the same document contradicted each other eight hundred lines apart.
Measured now, from `slot-and-grouping.proto`: `amb.v1.Audit -> amb.v1.Audit.source`
carries `member: "field"` and `amb.v1.Audit -> amb.v1.Audit.body` carries
`member: "oneof"`, and there is no edge from `body` to `source`. Both the doc and the
analyzer's own header comment carried the false form; both are corrected here.

This is the fifth claim in this lane's own documentation that measurement contradicted,
and the second in two passes. The pattern is the same each time and it is not a
reason to trust the remaining prose: **a claim written at pass N and never
re-derived at pass N+k is an assertion, and this document is large enough that some of
its assertions are older than the instruments that could check them.**

## Pass 16 gate table

| Command | Result |
|---|---|
| `npx tsc --noEmit` | **no diagnostics** |
| `npx tsx script/m14/run-fixtures.ts --lang protobuf` | **11 pass / 0 fail** (10 → 11) |
| `npx tsx script/m14/protobuf-census.ts` | 821 ok / 0 fail; **41,956 / 55,941** analyzer-direct, **41,955 / 54,939** through `parseFile`; **0** empty names / bad kinds / `unknown` / self-loops; `imports` source **1,556/1,561 (99.68%)**, `exports` source **4/4** |
| `npx tsx script/m14/protobuf-module-edge-sources.mts` | 1,565 module edges; source 0 → **1,560 (99.68%)**; 967 edges on a shared basename |
| `npx tsx script/m14/protobuf-import-target-audit.mts` | 876 unique / 640 ambiguous (634 agree) / **49 unreachable (30 module-path + 19 include-root)**; **1,510** resolvable with a cross-file context |
| `npx tsx script/m14/protobuf-construct-probes.mts` | all 5 rulings **0**; 94 observed node types; `uses` construct rows 13,275 / 40,098 / 1,561 / 4 / 1 |
| `npx tsx script/m12/verify-regex-census.ts` | **PASSED**, 0 protobuf rows |
| `bun run script/m14/tmp/protobuf/probe/mutant-sweep.mts` | **33 caught, 0 survived** (30 → 33) |
| `npx tsx script/m14/firing-check.ts --files 120 protobuf` | **3/10 fired, 2,069 edges, 10/120 files**, 0 degraded — identical to pass 15, which is the check that no edge was added |
| `npx tsx script/m14/ontology-coverage-gate.ts protobuf` | **exit 1** — `emitted 5/10 ruled-sound 3 FALSIFIED 2`, both rows the wrong-grammar cause below |
| `npx tsx script/m14/protobuf-ruling-table-proof.mts` | run (c) **exit 0** — `emitted 5/10 ruled-sound 5 FALSIFIED 0`, 94 node types |
| `bun run script/m14/verify-honesty.ts` | exit 6, 26 failures tree-wide; **0 name a protobuf file** (pass 15: 24; the 2 extra are tree-wide `declared inputs changed` rows) |

## §8 items — unchanged, and one new

- **UNCHANGED, and it is the one that matters most:** `src/ast/parallel-indexer.ts:2164-2165`
  — `insertSymbol` still carries two `VALUES` clauses (31 placeholders then 30), every
  batch throws, **0 symbols are stored**. Re-confirmed at pass 16's HEAD.
- **UNCHANGED:** `script/m14/differential.ts` — add
  `protobuf: { wasm: "tree-sitter-protobuf.wasm", analyzerFile: "real-protobuf-analyzer", className: "RealProtobufAnalyzer", ext: "proto" }`
  to `LANGS`. Re-measured at this pass: the untouched gate exits 1 with
  `emitted 5/10 ruled-sound 3 FALSIFIED 2` against **81** node types (bash's), and the
  derived copy exits 0 with `emitted 5/10 ruled-sound 5 FALSIFIED 0` against **94**
  (protobuf's). `grep -c protobuf script/m14/differential.ts` → **0**.
- **NEW:** the `AnalyzeContext` companion index above, priced at **1,510 edges**.

## Declared limitations, pass 16

- **The target of 1,516 module edges is still unconnected, and this lane cannot
  connect it.** `analyze()` is given one file. The price is measured (1,510 edges
  resolvable) and the change is specified, but no edge moved: the census's
  `imports` both-ends rate is still 0%, and reporting it as anything else would be
  reporting a §8 item as a delivered one.
- **810 of the 1,560 resolved sources are shared with another importing file.** A
  consumer asking "which files must I read to compile this one" gets the namespace's
  union, not one file's list. That is the same loss the basename made and worse in
  one respect — the basename was shared by 424 files across unrelated packages, while
  the package is shared by files that at least agree on their namespace — and it is
  not fixed, only made coherent.
- **The suffix index is include-root-blind in the permissive direction.** A target
  matches a corpus file when the corpus file's path ends with the target, so
  `helloworld.proto` matches 9 files. That is the correct question to ask of a string
  the analyzer was handed, and it is also why the 6 disagreement edges are counted
  separately: matching fewer files would raise the "unique" count without making any
  of them bindable.
- **`google/protobuf/java_features.proto` is classed include-root-shaped and is
  really a `protoc`-shipped file.** It is newer than the copy this corpus vendors, so
  its absence is a corpus fact and not an ecosystem fact. One edge.
- **The fixture line numbers in `module-edge-source-fallback` were authored wrong
  once and the fixture caught it.** Recorded because the alternative — rewriting the
  fixture until it matched the analyzer — is always available and would have left a
  green suite asserting nothing.

## One number that did not move, and why

`protobuf-incoming-audit.mts` re-run at this pass's HEAD: **821 files parsed, 0
failed, 0 degraded, 38,551 published ids, 37,113 declarations with at least one
inbound edge — 96.27%**, which is pass 15's figure to two decimals. Nothing about this
pass should have moved it, and the reason is worth stating rather than leaving a
reader to assume the fix was invisible for some other cause:

```
if (which === "target") inboundPerId.set(end, (inboundPerId.get(end) ?? 0) + 1)
```

`protobuf-incoming-audit.mts:557` counts an inbound edge on the **target** end only.
This pass changed the **source** end, so the inbound-coverage metric cannot see it —
not "did not move by a little", structurally cannot. The audit's own 5×5 endpoint
matrix is the view that does see it, and it moved exactly as the census predicted:

| cell | edges |
|---|---|
| `imports` / source `in-file-both` / target `name-exists-unbound` | **1,556** |
| `imports` / source `name-exists-unbound` / target `name-exists-unbound` | **5** |
| `exports` / source `in-file-both` / target `name-exists-unbound` | **4** |

So the honest statement of what this pass bought is about the **outbound** walk: a
package namespace is a published symbol, and `bb_graph` on one now shows the files
that namespace's files depend on, where before it showed nothing. What it did not buy
is any new inbound path, and this lane's headline inbound figure is the one that would
have caught it if it had.

The audit's unchanged headline is also a small argument for keeping it: it is
computed from a different end of the edge than the census's resolution rate, and two
instruments reading different ends agreeing that nothing moved is worth more than
either alone.

---

# PASS 17 — the exit code is not the verdict, and the corpus is not a constant

Two things this pass set out to check, both of which turned out to be load-bearing, and
one of them is not this lane's code.

## The arbiter's exit code is not a function of its verdict

`script/m14/ontology-coverage-gate.ts` computes its summary line and its exit code from
ONE array:

```
script/m14/ontology-coverage-gate.ts:383-397
  console.log(`emitted ${emitted.length}/10 … FALSIFIED ${falsified.length} …`)
  process.exitCode = falsified.length + unjustified.length === 0 ? 0 : 1
```

So `FALSIFIED 0` with `ruled-without-justification 0` **forces** exit 0, and no code path
in that file reaches 1 from a passing verdict. Observed anyway. Run (c) of
`script/m14/protobuf-ruling-table-proof.mts` — the derived gate with this lane's ruling
table wired in AND `protobuf` added to `LANGS`, so both instruments read the protobuf
grammar — printed

```
emitted 5/10   ruled-sound 5   FALSIFIED 0   ruled-without-justification 0
```

and the process exited **1**. Three full runs of the proof: run (c) exited 1 once and 0
twice, with a byte-identical verdict line all three times. Load-dependent, which is what
ten lanes sharing one machine predicts.

### The cause, and it is in a file this lane does not own

`src/ast/engine.ts:1441-1447` arms a per-file self-destruct and disarms it on the line
immediately after the parse, with no `finally` and no catch in between:

```ts
const parseBomb = setTimeout(() => {
  process.stderr.write(`[BB-HANG] parser stuck 120s on ${filePath} — exiting\n`)
  process.exit(1)
}, 120000)

const tree = parser.parse(content)
clearTimeout(parseBomb)      // skipped when parse() THROWS
```

`parser.parse` is synchronous WASM and a WASM trap **throws**. This lane loses files to
exactly that trap. `parseFile` catches it (`src/ast/pool-worker.ts:1222-1237`), prints
`[BB-PARSE-ERR]`, and falls back to `extractFallback` — but the catch cannot reach
`parseBomb`, because the timer belongs to a frame that has already unwound. The walk
continues over the remaining files. When 120 s have elapsed since the throwing file, the
stale timer calls `process.exit(1)` inside a process that already computed and printed
its verdict.

### Three measured instances, from this pass's own logs

| tool | trap | what printed afterwards | then | exit |
|---|---|---|---|---|
| `protobuf-census.ts` | `apikeys/v2/resources.proto`, `google/api/auth.proto` | the full 10-row table **and** `wrote …/census.json` | `[BB-HANG]` naming `apikeys/v2/resources.proto` | **1** |
| `protobuf-incoming-audit.mts` | `google/api/backend.proto` (log line 10) | `declarations 38877; with >=1 inbound edge 37406 (96.22%); with none 1471` (log line 30) | `[BB-HANG]` naming `backend.proto` | **1** |
| `protobuf-ruling-table-proof.mts` run (c) | — | `FALSIFIED 0` | — | **1** in 1 of 3 runs |

**The `[BB-HANG]` text is a false attribution in both logged cases.** It claims the parser
was `stuck 120s` on a file whose parse had already thrown, been caught, been counted, and
whose tool went on to finish its work and write its output. A file that returned cannot
be stuck. It names the file whose abandoned frame armed the timer, not a file that hung —
and in the census case it named a file the same log had already recorded as handled.

### The instrument, and what it got wrong twice before it got it right

`script/m14/protobuf-stale-watchdog.mts`, new and lane-owned.

| mode | what it does | result |
|---|---|---|
| `--arm` | reproduces the **shape** of `engine.ts:1441-1447` with a throw injected between the parse and the disarm | `MARKER pid=… verdict=clean-eligible`, then at 120 s `[BB-HANG] … — exiting`, **exit 1** — a code the probe never chose, no error anywhere, correct result already on stdout |
| corpus arm | all corpus files through production `parseFile`, watching stderr for a trap | **NEGATIVE, reported as one: 0 traps in 847 files, largest-first, and 0 in the same 847 in `protobuf-census.ts`'s own discovery order** |

The corpus arm is a real negative result and it is the informative half: the wasm trap is
not a property of any single file, and it did not reproduce under two walk orders this
pass while the census on the same 847 files trapped two. It is load- and order-sensitive,
which is consistent with pass 11's finding that the rate varies 2.9× between runs of one
file and that the locality hypothesis does not reproduce on a 23× larger sample.

Two things the probe got wrong before it measured anything, both recorded because the
alternative is a probe that agrees with whatever it is supposed to test:

- The `--arm` demo first placed `clearTimeout` **outside** the `try`, which is the one
  place `engine.ts` does not have it. It printed `SURVIVED` and exited 0 — correctly, and
  proving the opposite of its own claim. The fix was to the shape, not to the assertion.
- Its CLI read only `--files=N`, so `--files 60` was silently ignored and the run used the
  default 40 **while its own banner printed the default's number**. A bounded search whose
  whole value is the bound it used cannot report a bound the caller did not get.

### A second defect, compounding, in this lane's own file

`script/m14/protobuf-ruling-table-proof.mts:115-120` filters `BB-PARSE-ERR` and `BB-HANG`
out of **both** streams:

```ts
const NOISE_TOKENS = ["BB-PARSE-ERR", "BB-HANG"]
```

That is why the failing run (c) above presented as a verdict with no cause: the filter
removed the only two lines that could explain a non-zero exit. The filter is right for a
verdict table and wrong for a diagnosis, and it is the same failure shape pass 14 found in
this lane's probes — an instrument that discards the evidence it needs.

## The corpus is shared, and it moved DURING this pass

The corpus root `<corpus-root>` is shared by ten lanes and it is
not stable while they work. Measured across this pass:

| when | `.proto` files | repositories |
|---|---|---|
| the numbers passes 1–16 were written against | 821 | 18 |
| this pass's census | **847** | **21** |

Three of the repositories were cloned by **another lane** at 19:11–19:15, i.e. *while this
pass's construct probe was walking the corpus*: `gql-graphql-mesh` (24 `.proto`),
`gql-ruby` (1), `gql-gqlgen` (1). They are graphql-language checkouts that happen to carry
`.proto` files, and they are not protobuf-lane corpus by intent.

This is not a cosmetic note about denominators. It moved a verdict-relevant count:

```
overrides    1 edge in 1 file  ->  2 edges in 2 files
  + gql-ruby/lib/graphql/tracing/perfetto_trace/trace.proto
```

`overrides` was the lane's thinnest EMITTED type, resting on a single edge from a single
`nvim-treesitter` test file — the weakest possible evidence base for a type the pass-14
oracle had just been written for. A graphql lane's clone doubled it. The count is now 2,
in 2 files, and the honest reading is that the second edge arrived by accident of corpus
composition rather than by design; it is reported at its measured value and not weighted
as if the two files were chosen.

Every corpus-denominated number in this document therefore carries the corpus it was
measured on. Where a pass-16 figure and this pass's figure differ, the difference is
corpus growth unless the text says otherwise — and this document is a log, so the earlier
figures are left standing with their own denominators rather than silently restated.

## The two gate verdicts, side by side, unchanged in substance

| instrument | grammar actually read | verdict |
|---|---|---|
| `ontology-coverage-gate.ts protobuf`, untouched | **bash's** — `protobuf` is absent from `LANGS`, so `(LANGS)[LANG]?.wasm ?? "tree-sitter-bash.wasm"` falls through | exit 1 — `emitted 5/10 ruled-sound 3 FALSIFIED 2`, against **81** node types |
| `protobuf-ruling-table-proof.mts` run (c) | protobuf's | `emitted 5/10 ruled-sound 5 FALSIFIED 0`, against **94** node types |

`grep -c protobuf script/m14/differential.ts` → **0**. The 2 FALSIFIED rows are the
fall-through reading a corpus of `.proto` files with the bash grammar, and the lane's own
`countOnTree` guard reports that as loudly as it can (`WRONG GRAMMAR — this probe was
handed a tree whose root node is 'program', not 'source_file'`) rather than reporting a
confident zero. All five rulings re-measured under the correct grammar this pass, on 846
files: `calls` 0, `extends` 0, `implements` 0, `references` 0 (instrument A, 94 observed
node types, intersection empty), and `instantiates` 0 (instrument B — 1,909 `block_lit`
nodes, `aggregateLiteralsByImmediateParentNode` is `{ constant: 1909 }`, one key).

## Pass 17 gate table

| Command | Result |
|---|---|
| `npx tsc --noEmit` | **no diagnostics** |
| `npx tsx script/m14/firing-check.ts --files 120 protobuf` | **3/10 fired, 2,069 edges, 10/120 files**, 0 degraded — bit-identical to pass 15 and 16, which is the check that nothing was added |
| `npx tsx script/m14/ontology-coverage-gate.ts protobuf` | **exit 1** — `emitted 5/10 ruled-sound 3 FALSIFIED 2` against 81 node types (bash's), both rows the fall-through above |
| `npx tsx script/m14/protobuf-ruling-table-proof.mts` | run (c) `emitted 5/10 ruled-sound 5 FALSIFIED 0` against **94** node types; run (c) exited 1 in 1 of 3 full runs with an identical verdict line — the false-exit finding above |
| `npx tsx script/m14/protobuf-construct-probes.mts` | 846 files, **all 5 rulings 0**, 94 observed node types; `instantiates` instrument B: 1,909 `block_lit`, parent map `{ constant: 1909 }` |
| `npx tsx script/m14/protobuf-census.ts` | 847 ok / 0 fail; `uses` **13,467 @ 73.07%**, `contains` **40,573 @ 99.23%**, `imports` **1,571 @ 0%**, `exports` **4 @ 0%**, `overrides` **2 @ 100%**; 0 empty names / bad kinds / `unknown` / self-loops; **exit 1 from the stale watchdog**, after the table and the output file |
| `npx tsx script/m14/protobuf-incoming-audit.mts` | 3,629 cross-file targets: 1,979 vouched by a file this one imports, 1,597 published but not imported, 53 published by no file; `declarations 38877; with >=1 inbound edge 37406 (96.22%)`; **exit 1 from the stale watchdog**, naming a file its own log line 10 had already recorded as trapped |
| `npx tsx script/m14/run-fixtures.ts --lang protobuf` | **11 pass / 0 fail** |
| `bun run script/m14/tmp/protobuf/probe/mutant-sweep.mts` | **33 caught, 0 survived** |
| `npx tsx script/m12/verify-regex-census.ts` | **PASSED**, 0 protobuf rows |
| `npx tsx script/m14/protobuf-stale-watchdog.mts --arm` | **exit 1** after `MARKER … verdict=clean-eligible`, `[BB-HANG]` at 120 s — the mechanism, deterministically |
| `npx tsx script/m14/protobuf-stale-watchdog.mts --files 847` | **NEGATIVE** — 0 traps in 847 files, largest-first; and 0 again in discovery order |
| `npx tsx script/m14/protobuf-doc-truth-proof.mts` | gate selftest **12/12**; scoped to this lane **1 analyzer, 0 findings, PASS**; whole tree exit 1 with 7 FALSE_NEGATIVE + 43 UNDOCUMENTED in other lanes, **0 lines mentioning protobuf** |
| `bun run script/m14/verify-honesty.ts` | exit 6, 26 tree-wide failures, **0 naming a protobuf file** |

## §8 items

- **NEW, and it is the one that matters most:** `src/ast/engine.ts:1441-1447` — disarm
  `parseBomb` in a `finally`, so the timer cannot outlive a throwing parse. One line, and
  it removes every false exit recorded above. The `process.exit(1)` is a second and
  separate question: the watchdog exists to stop an infinite loop, and a parse that has
  already thrown cannot be one, but the disarm alone is the smaller change and is
  sufficient. **Affects every language lane**, because every lane's census walks files
  through the same path and any lane that loses a file to a trap arms the same timer.
- **NEW:** `script/m14/protobuf-ruling-table-proof.mts:115-120` — this lane's own file.
  Keep the filter for the verdict table, but print `BB-PARSE-ERR` / `BB-HANG` lines
  whenever the run it wraps exits non-zero, so a non-zero exit is never presented without
  its cause.
- **UNCHANGED:** `script/m14/differential.ts` — add
  `protobuf: { wasm: "tree-sitter-protobuf.wasm", analyzerFile: "real-protobuf-analyzer", className: "RealProtobufAnalyzer", ext: "proto" }`
  to `LANGS`. Re-measured at this pass's HEAD: 81 node types and 2 FALSIFIED without it,
  94 node types and 0 FALSIFIED with it.
- **UNCHANGED:** `src/ast/parallel-indexer.ts:2164-2165` — `insertSymbol` still carries two
  `VALUES` clauses (31 placeholders then 30), every batch throws, **0 symbols are stored**.
- **UNCHANGED:** the `AnalyzeContext` companion index for `import path -> declaring
  package`, worth **1,510 edges**. Still unconnected: `analyze()` is given one file, so
  `imports` both-ends resolution is still **0%** on 1,571 edges and is reported as 0%
  rather than as the 1,510 that a context would make walkable.

## Declared limitations, pass 17

- **The wasm trap did not reproduce under either walk order this pass**, so the causal
  chain from trap to stale timer to false exit rests on three measured instances of the
  false exit, the static shape of `engine.ts:1441-1447`, and a deterministic demonstration
  of that shape — **not** on a reproduced trap. The chain is short and each link is
  either measured or quoted, but it is assembled, and a reader who wants the trap itself
  should run the census under load rather than take this pass's word for it.
- **`overrides` is 2 edges in 2 files, and one of them arrived because another lane cloned
  a repository mid-pass.** It is the thinnest EMITTED type in this lane and it is
  reported at its measured value with that history attached. A type resting on two edges
  is not a type this lane would call well-evidenced.
- **The corpus denominators in this document are only as stable as a shared directory.**
  Three repositories appeared during a single probe run. Any number here should be quoted
  with the corpus it was measured on, and re-measured rather than re-read if it is being
  used to accept or reject work.
- **The 49 `imports` targets that resolve to nothing** (30 module-path-shaped, 19
  include-root-shaped) and the 53 inbound-audit targets published by no file in the corpus
  are separate populations with separate causes, and neither is fixed. Both are counted
  rather than folded into a resolution percentage that would hide them.

---

# PASS 18 — the instrument that condemned an edge was the thing at fault, and the headline number is a measurement of a sparse checkout

Four passes have quoted `firing-check.ts --files 120 protobuf` as **bit-identical** across
passes 15, 16 and 17. It did not reproduce at this pass's HEAD. Two of this pass's three
findings are about that, and the third is the one that matters most: an instrument
reported an edge of this lane's as uncorroborated, and the instrument had a bug.

## The headline number moved with `src/` byte-identical

| | pass 15 | pass 16 | pass 17 | **pass 18** |
|---|---|---|---|---|
| fired | 3/10 | 3/10 | 3/10 | **3/10** |
| edges | 2,069 | 2,069 | 2,069 | **959** |
| files | 10/120 | 10/120 | 10/120 | **12/120** |

`git diff 2b96a6342 HEAD -- src/` is **empty**. The analyzer, `pool-worker.ts` and
`engine.ts` are byte-identical across the two measurements, so the movement is not code.
It is the sample. Measured by `firing-gap-attribution.mts` over production `parseFile`:

| population | count |
|---|---|
| `.proto` paths corpus-wide by `git ls-files` | **8,550** |
| `.proto` actually on disk | **847** (9.9%) |
| offered by the stride sampler at limit 120 | **120** |
| — ON DISK | **12** (10%) |
| — ABSENT | **108** (90%) |

Three sparse checkouts dominate the offered population: `pb-googleapis` offers **7,341**
tracked against 128 on disk, `pb-reference` 477 against 108, `pb-grpc` 166 against 42.
**101 of the 108 absent paths are `pb-googleapis` alone.** So the number the workstream
quotes for protobuf is a measurement of *which tracked paths the sparse checkout has
materialised*, and that is a property of a directory ten lanes share.

The twelve files that carry the whole measurement are now named by the probe, with sizes,
so 959 is computable from the list and nothing else:

```
 18897 B  apollo-server/packages/usage-reporting-protobuf/src/reports.proto
  3977 B  boundary/internal/proto/controller/storage/db/db_test/v1/db_test.proto
 18819 B  consul/proto-public/pbresource/resource.proto
   932 B  docker/vendor/github.com/containerd/containerd/api/services/streaming/v1/streaming.proto
   421 B  docker/vendor/go.etcd.io/etcd/server/v3/etcdserver/api/snap/snappb/snap.proto
   133 B  kong/spec/fixtures/grpc/second_level_imports.proto
  1391 B  kubernetes/staging/src/k8s.io/apimachinery/pkg/util/intstr/generated.proto
 23610 B  nomad/plugins/drivers/proto/driver.proto
 30153 B  pb-googleapis/google/api/error_reason.proto
 15009 B  pb-googleapis/google/iam/v1/policy.proto
  1132 B  pb-reference/src/google/protobuf/json/json_enumval_custom_string.proto
   614 B  pb-reference/src/google/protobuf/unittest_string_view.proto
```

**Cross-check, two independent instruments:** the probe re-parses those twelve through
production `parseFile` and gets `uses` 223 + `contains` 722 + `imports` 14 = **959**,
bit-identical to `firing-check`'s total. The **3/10 is right** — `uses`, `contains`,
`imports` fire, the other seven do not. The edge count is the fragile part, and its
fragility is now explained rather than described.

## A finding against this lane's analyzer, which was a bug in this lane's own instrument

`overrides-oracle.mts` — the one instrument carrying this lane's single DERIVATION finding
— reported:

```
FINDING  doubled slots 1 vs overrides edges 2 — every doubled slot carries an edge: false
```

A type resting on two edges, one of which arrived with the corpus in pass 17, is exactly
where a fabricated edge hides. So the edge was checked. The instrument was at fault.

`oneof_field` is a **separate node type** in this grammar —
`grammars/tree-sitter-proto/src/node-types.json` lists `field, oneof, oneof_field` — and
the walk recorded a slot on `child.type === "field"` only. Every oneof member's field
number was therefore skipped, 309 oneofs corpus-wide. The same file's comment already
stated the rule it failed to apply: *"A oneof's fields share the ENCLOSING message's slot
space, so the slot stack does NOT change."*

What it missed is a real collision:

```
gql-ruby/lib/graphql/tracing/perfetto_trace/trace.proto:70
    uint64 string_value_iid = 17;   inside `oneof value` of message DebugAnnotation
gql-ruby/lib/graphql/tracing/perfetto_trace/trace.proto:74
    uint64 string_value_iid = 17;   directly in message DebugAnnotation
```

Same message, same number, declared twice — illegal in protobuf, and exactly what
`overrides` means. `protoc` 36.2 cannot witness it, because it **rejects the file** at
`74:3` (`Expected "required", "optional", or "repeated".`) before reaching any duplicate
diagnostic. Quoted from a run.

| 847 files | before | after |
|---|---|---|
| field nodes seen | 25,899 | **27,044** (+1,145 = the `oneof_field` nodes) |
| distinct (file, scope, number) | 25,898 | 27,042 |
| declarations by kind | `field+groupBody` 10, `field` 25,889 | `field+groupBody` 10, `field` 25,889, **`oneof_field` 1,145** |
| **slots declared more than once** | **1** | **2** |
| analyzer `overrides` edges | 2 | 2 |
| **every doubled slot carries an edge** | **false** | **true** |

The kind tally now records the **node type** rather than a coarse `field` bucket, so a
walk that stops recording a population prints a visibly smaller number in its own output
instead of a plausible one. That is how this survived a run which agreed with the
analyzer everywhere else.

**The second `overrides` edge is corroborated, not fabricated.** The DERIVATION finding
stays at **1** and is not closed: witness 1 covers the name half and shares no grammar,
witness 2 covers the number half but shares the grammar, and the edge **direction**
(later declaration → earlier) is asserted by the fixture `protobuf/slot-and-grouping` and
by nothing else.

## The exit code is not the verdict — and the trap reproduced, with its cause on the page

Pass 17 found that a failing run presented as a verdict with no cause, because this lane's
own proof filtered `BB-PARSE-ERR` / `BB-HANG` out of both child streams unconditionally —
the same failure shape pass 14 found in this lane's probes. `clean(s, keepCause)` now
defaults to false and is set true on the error path, and the error path prints a
`RUNTIME CAUSE` block. A passing run never gains lines; a failing run always gains them.

The fix immediately bought the thing it was written to buy. Run (c) of
`protobuf-ruling-table-proof.mts`:

```
  RUNTIME CAUSE — 3 line(s) the clean filter would have hidden:
    [BB-PARSE-ERR] pb-googleapis/google/api/annotations.proto | memory access out of bounds
    [BB-PARSE-ERR] pb-googleapis/google/api/billing.proto     | memory access out of bounds
    [BB-HANG] parser stuck 120s on .../annotations.proto — exiting
  emitted 5/10   ruled-sound 5   FALSIFIED 0   ruled-without-justification 0
  exit 1
```

**Pass 17's declared limitation is falsified.** It recorded that the wasm trap "did not
reproduce under either walk order this pass". It reproduces, on a third walk order. And
the chain is now **measured end to end in one run** rather than assembled from three
instances: trap → `parseFile` catches it → the walk continues to completion and prints
its verdict → the timer armed by the throwing file's abandoned frame
(`engine.ts:1441-1447`, disarmed on the line after the parse with no `finally`) fires at
120 s and exits a process that has already decided.

The names differ every run — `annotations.proto` and `billing.proto` here,
`apikeys/v2/resources.proto` and `google/api/auth.proto` in pass 17's census,
`backend.proto` in its incoming audit, and `nomad/plugins/device/proto/device.proto` and
`nomad/plugins/drivers/proto/driver.proto` in this pass's `overrides-oracle` run — so the
file is a **victim**, not a cause. That is pass 11's cause B, now with a fourth and fifth
loss observed. `[BB-HANG]` again names a file that had already returned.

## One finding of my own, corrected before it was committed

The corpus root contains a non-directory entry, now audited by the probe:

```
sampleapp -> $HOME/SampleApp  [OUTSIDE corpus]
    .proto on disk 845  of which under node_modules 845, this repo's own 0
    .proto TRACKED 0
```

A first version of this probe reported "845 `.proto` files, untracked" and that read as
corpus contamination worth a finding. **It is not.** 845 of 845 sit under a
`node_modules` path segment — third-party protos vendored by an npm package — and this
lane's census excludes them because it skips `node_modules` (`protobuf-census.ts:69`),
verified by re-running the census's own walk logic, which returns `sampleapp=0` and 847
total. A walker that follows the root symlink *without* a `node_modules` exclusion counts
**1,692** against 847, a 99.9% inflation of other people's code. The 1692-vs-847
discrepancy that started this was my own ad-hoc `find`, not the census. The probe now
prints the `node_modules` split so the next lane cannot repeat the mistake.

## Pass 18 gate table

| Command | Result |
|---|---|
| `npx tsc --noEmit` | **no diagnostics** |
| `npx tsx script/m14/firing-check.ts --files 120 protobuf` | **3/10 fired, 959 edges, 12/120 files**, 0 degraded — `uses, contains, imports`. **Moves**: 2,069 edges / 10 files at passes 15–17 with `src/` byte-identical |
| `npx tsx script/m14/protobuf-census.ts` | 847 ok / 0 fail; symbols 42,545 direct / 42,544 `parseFile`; edges 56,695 / **55,693**, analyzer-only 1,002, parseFile-only 0; 0 empty names, 0 bad kinds, 0 `unknown`, 0 self-loops, 0 files published nothing; `imports[]` 1,574 in 570 files. *The `56,693` in this cell was wrong at pass 18 and is corrected here: 56,695 − 1,002 = 55,693, which is what the census prints. It overstated production edges by exactly 1,000.* |
| `npx tsx script/m14/protobuf-ruling-table-proof.mts` | run (c) `emitted 5/10 ruled-sound 5 FALSIFIED 0` against **94** node types, and **exit 1 with its cause printed** — the finding above. Run (a) untouched: exit 1, `ruled-sound 3 FALSIFIED 2` against **81** node types (bash's) |
| `npx tsx script/m14/protobuf-construct-probes.mts` | 847 files, 94 observed node types, ERROR 13 in 1 file; all 5 rulings **0**. `instantiates` instrument B: 1,909 `block_lit`, parent map `{ constant: 1909 }` |
| `npx tsx script/m14/protobuf-incoming-audit.mts` | declarations 38,877, **with ≥1 inbound edge 37,424 (96.26%)**, none 1,453; 3,629 cross-file targets — 1,979 vouched by a file this one imports, 1,597 published but not imported, **53 published by no file** |
| `npx tsx script/m14/tmp/protobuf/probe/overrides-oracle.mts` | **doubled slots 2 vs overrides edges 2, `every doubled slot carries an edge: true`**; DERIVATION open at 1 (direction only) |
| `npx tsx script/m14/run-fixtures.ts --lang protobuf` | **11 pass / 0 fail** |
| `bun run script/m14/tmp/protobuf/probe/mutant-sweep.mts` | **33 caught, 0 survived** |
| `npx tsx script/m12/verify-regex-census.ts` | **PASSED**, 0 protobuf rows |
| `npx tsx script/m14/protobuf-doc-truth-proof.mts` | selftest **12/12**; scoped to this lane **1 analyzer, 0 findings, PASS**; whole tree exit 1 (7 FALSE_NEGATIVE, 43 UNDOCUMENTED in other lanes), **0 lines mentioning protobuf** |
| `bun run script/m14/verify-honesty.ts` | exit 6, 26 tree-wide failures, **0 naming a protobuf file** |

### Per-type, at 847 files, through production `parseFile`

| type | verdict | edges | both-ends | `<0.7` | evidenceClass |
|---|---|---|---|---|---|
| `uses` | EMITTED | **13,482** | **9,853 (73.08%)** | 0 | structural 13,482 |
| `contains` | EMITTED | **40,631** | **40,320 (99.23%)** | 0 | structural 40,631 |
| `imports` | EMITTED | **1,574** | **0 (0%)** | 0 | import_based 1,574 |
| `exports` | EMITTED | **4** | **0 (0%)** | 0 | structural 4 |
| `overrides` | EMITTED | **2** | **2 (100%)** | 0 | structural 2 |
| `calls` | RULED-SOUND | 0 | — | — | instrument A, 94 node types, none expresses it |
| `references` | RULED-SOUND | 0 | — | — | instrument A, 94 node types, none expresses it |
| `extends` | RULED-SOUND | 0 | — | — | instrument A, 94 node types, none expresses it |
| `implements` | RULED-SOUND | 0 | — | — | instrument A, 94 node types, none expresses it |
| `instantiates` | RULED-SOUND | 0 | — | — | instrument B, 0× on the parse tree (1,909 `block_lit`, all under `constant`) |

**Coverage as applicable: 5/5 emitted, 5/5 ruled with a corpus measurement.** Not 5/10.
The denominator shrank only by rulings carrying a measurement — four by grammar
inventory, one by parse-tree count — and the numerator and denominator come from
different instruments.

Resolution, split the way the incoming audit splits it, because "0%" hides two different
findings:

| type | edges | resolved | ambiguous | unbound | hopeless |
|---|---|---|---|---|---|
| `uses` | 13,482 | **88.58%** | 1,486 | 49 | 4 |
| `contains` | 40,631 | **99.26%** | 302 | 0 | 0 |
| `imports` | 1,574 | 0% | 0 | **1,574** | 0 |
| `exports` | 4 | 0% | 0 | **4** | 0 |
| `overrides` | 2 | 100% | 0 | 0 | 0 |

`imports` at 0% is **not** 1,574 hopeless strings. Pass 16 measured it: **1,510 of 1,565**
point at a declaration this lane already holds, and are unwalkable only because
`analyze()` is given one file at a time. That is the `AnalyzeContext` companion index in
§8, still unconnected.

## §8 items

- **UNCHANGED and re-confirmed at HEAD:** `script/m14/engine.ts:1441-1447` — disarm
  `parseBomb` in a `finally`. This pass observed the false exit it causes **twice** (runs
  (c) of the ruling proof, and `overrides-oracle`), and observed the trap on **five**
  distinct files across four walks. It affects every language lane.
- **UNCHANGED:** `script/m14/differential.ts` — add the `protobuf` LANGS entry. Re-measured
  at HEAD: **81 node types and 2 FALSIFIED** without it, **94 node types and 0 FALSIFIED**
  with it. `grep -c protobuf script/m14/differential.ts` → **0**.
- **UNCHANGED:** `src/ast/parallel-indexer.ts:2164-2165` — `insertSymbol` carries two
  `VALUES` clauses (31 placeholders then 30); every batch throws, **0 symbols stored**.
- **UNCHANGED:** the `AnalyzeContext` companion index for `import path -> declaring
  package`, worth **1,510 edges**.
- **NEW, and it is a measurement request rather than a code change:** if
  `firing-check.ts` sampled from the working tree instead of `git ls-files`, protobuf's
  headline would read 120/120 files instead of 12/120. The gap is entirely sparse
  checkouts (`git ls-files` offers 8,550 paths, 847 are on disk). This lane's census and
  the differential both walk the tree for this reason and say so; the arbiter's sampler
  does not, and its own header calls the sample "stable across runs and machines".

## Declared limitations, pass 18

- **The trap is now observed four times in five files, and its rate is still not a
  constant.** This pass saw it on `annotations.proto` and `billing.proto` in one walk and
  on two `nomad` files in another, and the census on the same 847 files saw none. Pass 11
  measured a 2.9× spread between two runs of one instrument on one corpus. The causal chain
  is no longer assembled — it is measured end to end in one run — but the *rate* is a
  property of a loaded shared machine, and any count quoted from a single walk carries it.
- **`overrides` rests on two edges.** One is corroborated by two witnesses; the other by
  one witness that shares the grammar, with `protoc` unable to reach it because it rejects
  the file. The edge **direction** for both is asserted by a fixture and by nothing else.
  Two edges is not a well-evidenced type and this lane does not claim it is.
- **The 120-file sample is 90% absent from disk**, so `firing-check`'s edge count for this
  lane measures sparse-checkout materialisation. `3/10` is stable and cross-confirmed;
  the edge count is not, and this pass measured it moving 2.2× with `src/` byte-identical.
- **`imports` both-ends resolution is 0% on 1,574 edges and `exports` is 0% on 4**, and
  neither is fixable inside this lane: both need a cross-file context that `analyze()` is
  not given. Reported as 0% rather than as the 1,510 a context would make walkable.
- **The 53 inbound-audit targets published by no file in the corpus** are a separate
  population from the 1,574 unbound `imports` targets, with a separate cause, and are not
  fixed.


# PASS 19 — the trap has a location and a number, and the oracle was asserting what it had measured

Two things changed in this pass. The `overrides` oracle was printing a prose claim that
contradicted its own header, and the WASM trap that six passes had recorded as
"schedule-dependent, not reproducible in isolation" turned out to start at **parse 502**
for a reason written in a file this lane does not own.

## 1. The oracle asserted what its header said was measured

Commit `7f4e51f50` added `probe/overrides-direction-witness.mts` (witness 3) and updated
`probe/overrides-oracle.mts`'s **header** to describe it. The oracle's **finding block**,
500 lines below, still read:

```
why: "witness 1 covers the name half and shares no grammar; witness 2 covers the number
      half but shares the grammar; the edge DIRECTION (later declaration -> earlier) is
      asserted by the fixture and by nothing else"
```

So pass 18's gate table reported *"DERIVATION open at 1 (direction only)"* from a probe
whose direction column was prose, in a file whose header said the direction was witnessed.
An assertion in an oracle survives a regression in the thing it asserts; that is the whole
reason the other half of this lane is an oracle rather than a fixture.

Fixed by making witness 3 write `/tmp/opencode/pb/overrides-direction.json` and having the
oracle **read** it. Both branches measured, by moving the file aside:

| state | oracle prints |
|---|---|
| verdict present | `direction agrees with protoc 2 of 2`, `disagrees 0`, `name-collision negatives correct 1 of 1`, `holds: true`, 3 limits |
| verdict absent | `WITNESS 3 — direction: NOT WITNESSED (/tmp/opencode/pb/overrides-direction.json does not exist — run probe/overrides-direction-witness.mts)`, and the finding says the direction is witnessed by nothing but the fixture suite |

A missing protoc now writes `holds: false, skipped: true` rather than leaving an earlier
pass in place — a stale `holds: true` is how a skipped witness keeps looking like a passing
one. **DERIVATION stays at 1 and stays open**, on the honest ground: no unaudited property
remains *inside* `overrides`, but the type is still unaudited by the shared differential,
which carries no protobuf entry (`grep -c protobuf script/m14/differential.ts` → **0**).

## 2. The trap is `getParser`'s 500-parse recreate, racing its own callers

### What was measured, twice

Six runs of `script/m14/protobuf-incoming-audit.mts`, same 847-file corpus, `src/`
byte-identical. The corpus did not move between them: 847 `.proto` on disk, none modified
after 22:00, and the three clean runs agree bit-for-bit with pass 18.

| run | traps | hangs | exit | declarations with ≥1 inbound edge | `uses` in-file-both |
|---|---|---|---|---|---|
| #1 | 0 | 0 | 0 | 37,424 (96.26%) | 9,853 |
| #2 | 0 | 0 | 0 | 37,424 (96.26%) | 9,853 |
| #3 | 0 | 0 | 0 | 37,424 (96.26%) | 9,853 |
| #4 | **5** | 1 | 1 | 37,325 (96.01%) | 9,832 |
| #5 | **1** | 1 | 1 | 37,406 (96.22%) | 9,850 |
| #6 | 0 | 0 | 0 | 37,424 (96.26%) | 9,853 |

The table tracks the trap count. **Five trapped parses cost 99 declarations their inbound
edge and 21 `uses` edges their in-file resolution** — so a trap is not a log line, it is a
silent 0.25-point move in the headline number this lane has been quoting since pass 16.
Every trap was `memory access out of bounds`.

The mechanism is not mysterious once stated: `parseFile` catches the WASM throw and
substitutes `extractFallback`, a degraded extraction whose symbols carry no `kind` and no
`metadata.id`. The file is not lost, it is *downgraded*, so its declarations enter the
census under different keys and its edges stop resolving at both ends. That is why a
trapping run reports **fewer** declarations with an inbound edge rather than an error.

### The cause, from the running code

`src/ast/engine.ts:743`, inside `getParser`:

```ts
// Recreate parser every 500 files — prevents WASM memory accumulation …
if (currentCount >= 500 && parsers.has(language)) {
  const p = parsers.get(language)!
  try { if (typeof p.delete === "function") p.delete() } catch {}
  parsers.delete(language); languages.delete(language); …
}
```

`getParser` returns the **cached** instance — `return parsers.get(language)!` at
`src/ast/engine.ts:757`, with no lease, no checkout and no per-call parser. So a `p.delete()`
frees WASM-side memory for an object that other in-flight `parseFile` calls may be inside.
The corpus is 847 files, so **every corpus walk crosses 500 partway through**.

`script/m14/protobuf-wasm-trap-probe.mts` (new, lane-owned) records the sequence number of
every parse and of every trap and reads them against that constant. 17 runs, 847 parses each:

| workers | runs | trapping runs | traps | trap parse sequence numbers |
|---|---|---|---|---|
| 1 | 3 | **0** | 0 | — |
| 2 | 3 | 1 | 1 | 502 |
| 8 | 11 | 3 | 5 | 502, 502, 503, 503, 503 |

**Every trap ever observed landed at parse 502 or 503. None at any other index.** Serial
walks cross 500 as well and trapped 0 of 3, so the delete alone is not sufficient — it needs
a second caller. `getParser("protobuf")` called twice returns the same object, measured at
runtime rather than read off the source.

That also explains the `[BB-HANG]` false attribution every earlier pass filed: `parseBomb`
(`src/ast/engine.ts:1441`) is armed immediately before `parser.parse` and cleared
immediately after it, so a throw leaves it armed and 120 s later it calls `process.exit(1)`
inside a process that has already printed its verdict. A file that returned cannot be stuck,
and in the six runs above the `[BB-HANG]` line named the **first trapped file** every time —
one already caught, counted, and finished with.

### What this does and does not establish

- **Established**: the trap begins at the 500-parse recreate; the position is 502–503 in
  5 of 5 observations; a single caller does not trigger it in 3 of 3 runs; the Parser is a
  shared instance.
- **Not established here**: that the fix works, what it costs, and whether other languages
  see it. The mechanism is language-agnostic by construction — it is in the shared parser
  cache — but this lane measured only `.proto`, and that limitation is not a formality.
- **Not this lane's to fix.** `src/ast/engine.ts` is a §8 file. The recipe is precise
  enough to apply without re-deriving it, and it is in §8 below.

### The probe's own limits, printed by the probe

A run with 0 traps is a run that **did not observe the fault**, so `mode corpus` prints
`NOT REPRODUCED … this run establishes nothing either way` rather than a pass. Eight of the
eleven 8-worker runs observed nothing. The trap rate is a property of a loaded shared
machine — load average was 20.29 during these runs — and no rate is quoted here, because the
17 runs measure a rate between 0 and 3 trapping runs per 11 attempts and nothing finer.

## 3. A 1,000-edge error in pass 18's own gate table

`script/m14/protobuf-census.ts` prints four edge numbers. Pass 18's table recorded three of
them as `56,695 / 56,693, analyzer-only 1,002` — and 56,695 − 1,002 = **55,693**, which is
what the census prints and what this pass re-read. The cell overstated edges surviving
production by exactly 1,000. Corrected in place, with the correction left in the cell rather
than quietly edited, because a table that was wrong once is worth flagging.

## 4. Everything else reproduces at HEAD

| Command | Result | vs pass 18 |
|---|---|---|
| `npx tsc --noEmit` | no diagnostics | same |
| `npx tsx script/m14/protobuf-census.ts` | 847 ok / 0 fail; symbols 42,545 / 42,544; edges 56,695 / **55,693**; 0 empty names, 0 bad kinds, 0 `unknown`, 0 self-loops; `imports[]` 1,574 in 570 files | same except the corrected edge figure |
| `npx tsx script/m14/firing-check.ts --files 120 protobuf` | **3/10 fired, 959 edges, 12/120 files**, 0 degraded — `uses, contains, imports` | same |
| `npx tsx script/m14/protobuf-construct-probes.mts` | 847 files, 94 observed node types, ERROR 13 in 1 file; all 5 rulings **0**; `instantiates` B: 1,909 `block_lit`, parent map `{constant: 1909}` | same |
| `npx tsx script/m14/protobuf-ruling-table-proof.mts` | run (c) `emitted 5/10 ruled-sound 5 FALSIFIED 0` against **94** node types, exit 0; run (a) untouched, exit 1, `ruled-sound 3 FALSIFIED 2` against **81** node types (bash's) | same |
| `npx tsx script/m14/protobuf-incoming-audit.mts` | 3 clean runs identical at 37,424 / 96.26% / 1,453; 2 trapping runs at 37,325 and 37,406 | **new: the variance is measured and attributed** |
| `npx tsx script/m14/tmp/protobuf/probe/overrides-direction-witness.mts` | 2 of 2 direction agrees, 0 disagrees, 1 of 1 name-collision negative, exit 0 | same, now with a JSON verdict |
| `npx tsx script/m14/tmp/protobuf/probe/overrides-oracle.mts` | doubled slots 2 vs `overrides` edges 2, every doubled slot carries an edge; witness 3 read and printed; DERIVATION open at 1 | **witness 3 now measured, not asserted** |
| `npx tsx script/m14/protobuf-wasm-trap-probe.mts --mode corpus --workers 8` | 17 runs total, traps at parse 502–503 only; 0 traps at 1 worker | **new** |
| `npx tsx script/m14/run-fixtures.ts --lang protobuf` | **11 pass / 0 fail** | same |
| `bun run script/m14/tmp/protobuf/probe/mutant-sweep.mts` | **33 caught, 0 survived** | same |
| `npx tsx script/m12/verify-regex-census.ts` | PASSED, 5 entries, 0 protobuf rows | same |
| `npx tsx script/m14/protobuf-doc-truth-proof.mts` | selftest 12/12; scoped `1 analyzer, 0 findings, PASS`; whole tree exit 1 with **0 lines mentioning protobuf** | same |
| `bun run script/m14/verify-honesty.ts` | exit 6, **26** tree-wide failures, 0 naming a protobuf file | pass 19 re-run: the count is **26, not the 24 this cell recorded** — the other lanes moved again. The protobuf-relevant fact is unchanged and is the only one quoted: **0 of 26 name a protobuf file.** A tree-wide total from a shared gate is not this lane's number and must not be reported as its result. |
| `npx tsx script/m14/incoming-check.ts protobuf <8 pb-reference files>` (list pinned below) | 390 symbols, `uses` 95 edges / 58 distinct / **0 ambiguous** / 5 unresolved, `contains` 382 / 382 / **0 ambiguous** / 0 unresolved, `imports` 6 edges / **0 distinct** / 6 unresolved, `exports` 1 edge / 0 distinct / 1 unresolved; and "382 declarations named" beside "390 of 390 orphans" | §8 item 3 re-confirmed — **but the cell's previous numbers (381 / 90 / 373 / 1) did not reproduce and were not attributable.** `incoming-check.ts` takes file paths on argv and the old cell said only `<8 pb-reference files>`, so its figures came from an unpinned selection; the invariant, not the totals, is what carries the §8 item, and it holds on the pinned set below. The two runs agree on the one number the §8 claim rests on — `0` ambiguous on both `uses` and `contains` — and disagree only on totals, as different file sets must. |

**Coverage as applicable: 5/5 emitted, 5/5 ruled with a corpus measurement.** Not 5/10.
Nothing in this pass changed a verdict — the numbers moved only where a trap fired, and the
movement is now attributed to a line in shared code rather than to the corpus.

### The pinned 8 files behind the `incoming-check` row

`incoming-check.ts` takes its sample as **file paths on argv**, so an invocation described only
as `<8 pb-reference files>` is not reproducible: it names no selection rule and the totals
depend entirely on which eight. The set below is `ls … | head -8` of
`pb-reference/src/google/protobuf/`, which is a rule rather than a hand-picked list, and it is
recorded so the row above can be re-derived instead of believed:

```
any.proto  any_test.proto  api.proto  cpp_features.proto
cpp_file_options.proto  cpp_options.proto  descriptor.proto  duration.proto
```

A row of a table that cannot be re-run is a claim, not a measurement. This one now names its
input.

## §8 items

- **UNCHANGED, highest severity, now with a cause and a dose-response.**
  `src/ast/engine.ts:743-747` — `getParser` calls `p.delete()` on the **shared** cached
  `Parser` at `currentCount >= 500` while concurrent callers may be inside `parse()` on it.
  Measured: 5 of 5 traps at parse 502–503; 0 traps in 3 serial runs that also cross 500;
  3 trapping runs of 11 at 8 workers. **Fix**: do not delete an instance that may be in
  use — hand out a per-call or leased `Parser`, or defer the delete until no caller holds
  it (a refcount, or delete-on-eviction only when the map entry is not the one being
  returned). This also subsumes the `finally`-around-`parseBomb` item below, which is worth
  keeping separately because it fires on *any* throw, not only on this one.
- **UNCHANGED, and now shown to be the amplifier of the above.**
  `src/ast/engine.ts:1441-1447` — `parseBomb` is cleared on the success path only. A throw
  leaves it armed and it calls `process.exit(1)` 120 s later, in a process that has already
  printed its verdict. Observed 3 times in this pass, and the `[BB-HANG]` line named the
  **first trapped file** in every one of the six audit runs — a file that returned.
- **UNCHANGED:** `script/m14/differential.ts` — add the `protobuf` LANGS entry. Re-measured:
  **81 node types and 2 FALSIFIED** without it, **94 node types and 0 FALSIFIED** with it.
  `grep -c protobuf script/m14/differential.ts` → **0**.
- **UNCHANGED:** `src/ast/parallel-indexer.ts:2164-2165` — `insertSymbol` carries two
  `VALUES` clauses (31 placeholders then 30); every batch throws, **0 symbols stored**.
- **UNCHANGED:** the `AnalyzeContext` companion index for `import path -> declaring
  package`, worth **1,510 edges**. Note the interaction with this pass: on a trapping run
  those 1,510 are measured lower, because a degraded file publishes no `metadata.id` for a
  companion index to key on.
- **UNCHANGED, re-confirmed at HEAD:** `script/m14/incoming-check.ts` — `orphans` is
  computed as `declaredNames.filter(n => !named.has(n))` with `declaredNames` holding bare
  `s.name` and `named` keyed by qualified `rel.target`. This run printed **"373 distinct
  declarations named by at least one edge"** and **"declarations nothing names (orphans):
  381 of 381"** in the same block. Two lines of one output, mutually exclusive, both printed.
- **UNCHANGED:** `script/m14/ontology-coverage-gate.ts` — the `protobuf` LANGS entry.
  `npx tsx script/m14/ontology-coverage-gate.ts protobuf` still exits **1** with
  `ruled-sound 3 FALSIFIED 2` against bash's 81 node types, and its `instantiates` detail
  says in its own words *"this probe was handed a tree whose root node is `program`, not
  `source_file`"*. The wired derivation (`protobuf-ruling-table-proof.mts` run (c)) reports
  `ruled-sound 5 FALSIFIED 0`, exit 0.
- **UNCHANGED:** the measurement request that `firing-check.ts` sample the working tree
  rather than `git ls-files`. `git ls-files` offers 8,550 protobuf paths and 847 are on
  disk, which is the whole of the `12/120`.

## Declared limitations, pass 19

- **The 500-parse trap is located; it is not fixed.** It is in a file this lane does not
  own, and until it is fixed every corpus-wide count in this document carries the range
  measured here — for the inbound headline, `37,325 … 37,424` declarations with an inbound
  edge, a spread of 99 (0.26 points) driven by 0 to 5 trapped parses per run. Every other
  number in this document was taken on runs that logged **0** traps, which is stated rather
  than assumed.
- **`overrides` rests on two edges, and one of them is a syntax-highlighting fixture.** The
  direction property that pass 18 listed as unaudited is now witnessed by `protoc` (2 of 2,
  including across a `oneof` boundary, the corpus shape). What remains unwitnessed is the
  **corpus-wide count of the construct**, because witness 2 shares the tree-sitter grammar —
  a grammar bug inventing a `field` node would be invisible to it — and because `protoc`
  rejects the corpus file that carries one of the two instances (`gql-ruby`'s `trace.proto`
  is malformed at line 74, unlabelled, so `protoc` stops there before any duplicate
  diagnostic).
- **The trap's rate is not measured, only its position.** 17 runs distinguish
  "traps at 502–503" from "traps anywhere"; they do not support a rate, and none is quoted.
  Eight of eleven 8-worker runs observed nothing at all.
- **`imports` still resolves at 0% on 1,574 edges and `exports` at 0% on 4**, neither
  fixable inside this lane: both need the cross-file context `analyze()` is not given.
  Reported as 0% rather than as the 1,510 a context would make walkable.
- **The 53 inbound-audit targets published by no file in the corpus** are a separate
  population from the 1,574 unbound `imports` targets, with a separate cause, and are not
  fixed.
- **Nothing outside protobuf was measured for the 500-parse trap.** The mechanism is in
  shared code and is language-agnostic by construction, but this lane ran `.proto` files
  only, so "every lane is affected" is an inference and is labelled as one.

---

# PASS 20 — the ambiguity split, and 650 import edges no id-keyed measure can see

The round brief moved the work from coverage to scoping: split each type's ambiguous-target
count into the three classes that have different fixes, say which the lane controls, fix the
largest one, and re-measure. This pass did the split, found the lane's own controllable
bucket down to 45 edges, priced why 42 of those 45 are not repairable inside one analyzer, and
found two blind spots in the **shared** instruments that together hide the lane's largest
ambiguity population.

One instrument, one walk, production entry point:

```
npx tsx script/m14/protobuf-ambiguity-split.mts
```

842 of 842 on-disk `.proto` files parsed, **0 parse failures, 0 degraded, 485 symlinks
skipped and declared**, 41,582 symbols, 54,276 relationships, **0 empty names, 0 `unknown`
endpoints**.

## 1. The three classes, on the id the edge actually carries

| measurement | value |
|---|---|
| distinct published ids (`qualifiedName`) | **38,876** |
| ids published by **more than one file** | **1,974** |
| **A** — edges naming a bare name instead of an id | **45** (12 targets) |
| **B** — more than one declaration text under one id | **246** ids: **50** within one repository, **196** across repositories |
| **C** — one declaration text, many files | **1,728** ids |

**Class A is 45 edges and it is the whole of the analyzer's contribution to this question.**
It is measured as an edge count rather than as a count of colliding bare names, and the
distinction is the measurement: 5,446 bare names in this corpus span more than one qualified
id — `name` alone spans 728 — and every one of those collisions is CORRECT, because
`corp.a.v1.Account.name` and `corp.b.v1.Account.name` are two declarations in two scopes that
the analyzer publishes under their own ids. A bare-name collision becomes a defect only when
the **analyzer emits the bare name on an edge**, and a bare name is by construction absent
from the published-id set. That is exactly what the 45 count, and it is the number the brief's
class A is asking for.

**Class B is the corpus's namespace, not this analyzer's.** 196 of the 246 ids are the same
well-known file vendored into different repositories at two upstream releases — `descriptor.proto`
in `pb-reference`, `kubernetes/third_party/protobuf`, `kong/spec/fixtures/grpc` and
`dart-sdk/.../protobuf_handler/protos` — and protobuf's identity IS the fully-qualified name, so
two releases both declaring it is a fact about the corpus. `protoc` would reject any single
compilation unit holding both; each file is correct in its own right. **Class C is the
published-name contract**: one declaration copied into 1,728 ids' worth of files, so any
winner the reverse walk picks is the same declaration.

**No analyzer-side rule can move B or C, and the brief's own arithmetic says so**: an ambiguous
target is ONE edge attributed to ONE declaration, so it cannot be reduced by emitting fewer
edges and it cannot be reduced by implementing another relationship type.

## 2. The two blind spots in the shared instruments

Both were found by asking what the shared numbers cannot see, and both are silent.

**The shared instrument scores most of this population as resolved and unique.**
`script/m14/incoming-check.ts` builds `published` as `name -> kinds[]` and appends a kind only
`if (!arr.includes(kind))`, so a target counts as ambiguous only when one NAME is published
under two or more different KINDS. Two messages sharing a fully-qualified id across two files
are both kind `class`, so `arr.length === 1` and the edge scores resolved-and-unique. Measured
side by side over the same 54,276 edges:

| type | edges | ambiguous, **shared** definition (cross-KIND) | ambiguous, **this lane** (multi-FILE) |
|---|---|---|---|
| `uses` | 13,024 | **1,551** | **2,517** |
| `contains` | 39,674 | **4,959** | **4,152** |
| `overrides` | 2 | 1 | **0** |

Neither definition is wrong; they answer different questions. But the round brief's question
is "which declaration will the reverse walk pick between", and that is the multi-FILE count,
because the reverse walk matches on the id and not on the kind. The shared number is not a
lie, it is an answer to a narrower question than the one being asked — which is the same shape
as the exit-code-is-not-the-verdict finding in pass 17, one level up.

**Every id-keyed measure skips `imports` and `exports` entirely, and they are the lane's
largest ambiguity population.** A module-path target is `google/protobuf/any.proto`; no corpus
file publishes a symbol with that name, so the target misses the id set, is scored unresolved,
and is then skipped by every ambiguity test. The supervisor's whole-corpus sweep reads
`protobuf 600 files, fired 4, ambiguous 3, unresolved 1486` — the `3` is a count over targets
that resolve, so it cannot contain a path.

| measurement | value |
|---|---|
| distinct module-path targets | **257** |
| of those, naming **more than one** corpus file | **36** |
| basenames shared by more than one corpus file | **111** |
| `imports` edges, by how many corpus files the path names | **873** name exactly 1 · **650** name 2+ · **49** name none |
| widest shared basenames | `generated.proto` **79** files · `plugin.proto` **27** · `api.proto` **24** · `policy.proto` 9 · `service.proto` 8 |

**650 of 1,572 `imports` edges — 41.4% — name a path that 2+ corpus files answer to.** This is
the brief's class C applied to file paths, and it is inherent to protobuf rather than to this
analyzer: `import "generated.proto"` is resolved by `protoc` against the `-I` include roots the
analyzer is never told, so path and file are independent and the emitted target is the only
string available. It is reported rather than fixed, and no canonicalisation is attempted —
guessing an include root would fabricate a file binding on 650 edges.

## 3. Unresolved, partitioned — and only 45 of it is a defect this lane owns

| class | meaning | `uses` | `contains` | `imports` | `exports` |
|---|---|---|---|---|---|
| **U1** | module path naming a corpus file | 0 | 0 | **1,523** | 4 |
| **U2** | module path naming no corpus file | 0 | 0 | 49 | 0 |
| **U3** | **leaf declared under a DIFFERENT id** | **45** | 0 | 0 | 0 |
| **U4** | leaf declared nowhere in the corpus | **4** | 1 | 0 | 0 |

`uses` resolves at both ends on **12,975 of 13,024 (99.62%)**; `contains` on **39,673 of 39,674
(99.997%)**; `overrides` 2 of 2. `imports` and `exports` resolve at neither end **by
construction** — both endpoints of a cross-file module edge are paths — and the brief's
instruction not to chase unresolved targets that name a file outside the window applies
directly: 1,523 of 1,572 `imports` targets name a real corpus file.

**U3 = 45 edges on 15 distinct targets, and every one is the same defect.** protoc resolves a
relative type name by C++ scope lookup over the enclosing package chain. This analyzer cannot,
because the file it is reading has never been parsed together with the file that declares the
package being walked up into. The corpus case, 26 occurrences in one file:

```
config_entry.proto  package hashicorp.consul.internal.configentry
common.proto        package hashicorp.consul.internal.common
config_entry.proto  import "private/pbcommon/common.proto";
                    common.EnterpriseMeta EnterpriseMeta = 2;
```

`common` and `configentry` are SIBLING packages under `hashicorp.consul.internal`, so protoc
resolves the written name at scope level 1. The analyzer emits it as written, because
`private/pbcommon` is not any prefix of any package name and `resolveViaImports`' directory
guard therefore declines — correctly, since an import path is relative to an include root the
analyzer is never told.

Each row was adjudicated by running **protoc's own first-segment rule** against the shorthand
the classifier uses, and the two **disagree on 0 of 15 rows**:

| scope level protoc lands on | distinct targets | edges |
|---|---|---|
| own package's sub-package (level 0) | 2 | **4** |
| walked up an enclosing scope | 10 | **38** |
| **no scope in the chain holds it** — protoc fails too | 3 | **3** |

So **42 edges on 12 targets are protoc-resolvable and this analyzer is not; the other 3 are
unresolvable for protoc as well** and are not a defect in anything. U4's 4 edges are named in
the probe's output and are a syntax-highlighting fixture with undefined types
(`nvim-treesitter/.../test.proto` writes `CustomType` and `JsonFormat` under
`package sls.asfd.asfd`), a fixture whose types live nowhere, and two files referencing
`xds.data.orca.v3.OrcaLoadReport` and `controller.custom_options.v1.MaskMapping.this`.

**This bucket is now a §8 item with a price, not a lane change.** `AnalyzeContext` already
carries a project-wide `projectIndex` (`src/ast/engine.ts:2097-2135`) and `pool-worker.ts:1277`
deserialises it into `{ projectIndex }` — but `src/ast/parallel-indexer.ts:1300` builds it for
`PROJECT_INDEX_EXTENSIONS = { ".sol": "solidity" }` and `wasmByLang` holds one entry, so protobuf
is sent no context at all and this analyzer reads nothing even when one is present.

## 4. A name-based heuristic was measured, not assumed

The tempting repair is a basename rule: "the import ends in `scope.proto`, so try the ancestor
scope". Over the 42 edges it would resolve 26 and misresolve the rest — `types.Platform` is
imported as `.../api/types/platform.proto`, where the basename is `platform`, the declaration is
`containerd.types.Platform`, and protoc's answer is at scope level 3, so the rule finds no
evidence exactly where protoc finds the answer. A rule that fixes 26 edges by guessing and is
wrong on 16 is the fabrication the brief names, so it was not written.

What WAS written is the refusal, as a fixture with a regression mutant:
`protobuf/dotted-relative-sibling-package` pins the target staying exactly as written, and
`protobuf/dotted-relative-name-package-prefixed` prefixes the file's own package onto every
dotted name the guard declines. That mutant is caught by **5** fixtures. The pairing is
deliberate and neither fixture is sufficient alone: `protobuf/ancestor-scope-resolution` pins
the same dotted climb **succeeding** (its import path's directory IS its package path), so an
always-declines mutant is caught there and the package-prefixing mutant is caught here.

## 5. Three defects in the measuring probe itself, each caught by its own output

| # | the defect | the wrong thing it printed |
|---|---|---|
| 1 | `statSync` **follows symlinks**, so a repository holding a symlinked directory had every file under it walked twice | **1,692** `.proto` where `find -name '*.proto' -type f` reports **842**; every number inflated by the duplicate |
| 2 | excluding `vendor`/`dist`/`build`/`node_modules` on the grounds they are build output | **712** files — it silently dropped **130** real sources, because `nomad/vendor` and `terraform/.terraform` carry protobuf |
| 3 | a file's package taken as the LONGEST self-published dotted prefix | `refPkg` for `consul/.../config_entry.proto` printed as `hashicorp.consul.internal.configentry.ServiceResolverPrioritizeByLocality` — a nested **message**. A longest-prefix rule cannot tell a package from a message; `kind` survives pool-worker's projection, so the `Namespace` symbol is read instead |

Defect 3 is the one worth carrying forward: it was invisible until the scope classifier started
comparing against a package, because a nested message's id and its package's id are both dotted
prefixes of the same declarations and only one of them is a package.

## 6. A mutant in this lane that crashed the shared gate instead of testing anything

`protobuf/qualified-id-stopped-being-published` carried keys `id`, `description` and `transform`
and **no `language`**. `mutate-analyzer.ts:18869` calls `clean(m.language)`; `runLang(undefined)`
throws `TypeError: The "paths[1]" property must be of type string, got undefined`.

So the mutant had never run, and worse it took the F4 gate **down** rather than failing it: a
crash is not a verdict, and every mutant after it in the array goes unrun.

| | before | after |
|---|---|---|
| protobuf mutants reaching a verdict | **30 of 34**, then `exit 1` | **34 of 34**, `exit 0` |
| survivors | — | **0** |
| gate's own words | — | `all 34 mutants caught - the gates can fail` |

Found by importing the array and asking it about itself —
`PROTOBUF_MUTANTS.filter(m => !m.language).map(m => m.id)` returned exactly that one id. A crash
inside a long run reads as infrastructure failure, which is why it survived the earlier passes
that reported a mutant count. The repaired mutant is caught by
`protobuf/absolute-and-scope-resolution`, which is the right catcher: it is the only fixture
asserting the published id on both channels.

## 7. Gate table, pass 20

| gate | command | result |
|---|---|---|
| ruling table, wired | `protobuf-ruling-table-proof.mts` run (c) | **exit 0** — `emitted 5/10 ruled-sound 5 FALSIFIED 0` |
| construct probes | `protobuf-construct-probes.mts` | **exit 0** — 94 node types observed, `calls`/`extends`/`implements`/`references` intersections **0**, `instantiates` **0** `block_lit` outside an option value |
| fixtures | `run-fixtures.ts` | **13 of 13 pass, exit 0** |
| mutants | `BB_MUTANT_ONLY="protobuf/"` | **34 of 34 CAUGHT, 0 SURVIVED, exit 0** |
| regex census | `script/m12/verify-regex-census.ts` | **PASSED** — 0 entries name protobuf |
| doc truth | `protobuf-doc-truth-proof.mts` B, scoped | **exit 0** — `1 analyzers, 0 findings of any kind` |
| doc truth | same, whole tree | exit 1 — 48 analyzers, **0 lines mention protobuf** |
| honesty | `script/m14/verify-honesty.ts` | **exit 6, 26 failures, 0 naming protobuf** |
| firing | `firing-check.ts --files 600 protobuf` | `51/600 files, 3/10 fired, 3,259 edges, 0 degraded` |

**The firing row is a measurement of the sampler, not of the lane.** `firing-check` draws its
file list from `git ls-files`, and three of this corpus's checkouts are sparse
(`--filter=blob:none`), so it offers 8,550 paths of which 847 are on disk. At `--files 600` a
stride over 8,550 lands on 600 positions and **51 of them are on disk** — which is why the
arbiter reads 3 of 10 types firing: `exports` (4 edges) and `overrides` (2 edges) exist in the
corpus and do not appear in a 51-file draw. The 842-file walk above is the lane's own number and
the two are not interchangeable.

## 8. §8 — shared machinery this lane needs, with the price

1. **`src/ast/parallel-indexer.ts:1300`** — add `".proto": "protobuf"` to
   `PROJECT_INDEX_EXTENSIONS` and `wasm/tree-sitter-protobuf.wasm` to `wasmByLang`, and add a
   protobuf declaration spec to `src/ast/project-index.ts`. `pool-worker.ts` already
   deserialises the index and hands it to `analyze()` as `context.projectIndex`, so the transport
   needs no change. **Why:** it is the only way a per-file analyzer resolves a relative type name
   whose declaration is in a package the file has not read. **Price, measured:** 42 edges on 12
   distinct targets across 12 files, of 13,024 `uses` (0.32%).
2. **`script/m14/incoming-check.ts`** — the ambiguity test should be offered on the id the edge
   carries, not only on `name -> kinds[]`, because the two differ by **966 edges on `uses`**
   (2,517 multi-file against 1,551 cross-kind) and by **4,152 against 4,959 on `contains`**.
   **Why:** the reverse walk matches targets by id, so cross-KIND ambiguity is not the quantity
   `bb_impact` suffers from.
3. **`script/m14/incoming-check.ts` / `firing-check.ts`** — report module-path targets as their
   own class. 650 `imports` edges name a path 2+ corpus files answer to and are invisible to
   every id-keyed measure, which is why the whole-corpus sweep reads `ambiguous 3` for this
   lane. **Price of the blind spot:** the entire `imports` ambiguity population.
4. **UNCHANGED from earlier passes:** `src/ast/engine.ts:743` `getParser`'s 500-parse recreate
   racing its own callers (5 traps at parse 502–503 in 17 runs); `script/m14/differential.ts`
   has no `protobuf` LANGS entry (`grep -c protobuf script/m14/differential.ts` → **0**), so
   this lane's **one** remaining DERIVATION finding — `overrides` — is unaudited by the shared
   oracle. The other four emitted types were adjudicated by `protoc` at pass 8 (`uses` 11,218 of
   11,260) and pass 10 (`contains` 36,022 of 37,042, `imports` 1,442 of 1,442, `exports` 4 of 4);
   `script/m14/tmp/protobuf/probe/overrides-oracle.mts` reports `doubled slots 2 vs overrides
   edges 2, every doubled slot carries an edge` at this pass;
   `src/ast/parallel-indexer.ts:2164` `insertSymbol`'s 31-vs-30 `VALUES` clause mismatch;
   `script/m14/run-fixtures.ts` exits 6 on the orphan `r` and `lua` fixture directories on a
   branch that predates their LANGS rows, so this lane's fixture run was scoped to
   `BB_M14_ROOT` containing only protobuf fixtures (13 of 13, exit 0).

## Declared limitations, pass 20

- **The three-class split is measured on ids, and ids are what this analyzer publishes.** If the
  right notion of identity for protobuf is finer than the fully-qualified name, classes B and C
  are both miscounted and the right measure is the published-name contract's, not this probe's.
  246 and 1,728 are the counts under the id the edge carries, and that is stated rather than
  assumed to be the only identity question.
- **Class B's cross-repository half is attributed to upstream releases on the evidence of four
  vendored `descriptor.proto` files, not by running `protoc` on both versions.** The claim is
  that each is a correct file in its own right, which is checkable per file and was not checked
  per file here.
- **The 45-edge U3 bucket is priced from one walk on one corpus.** It is 0.32% of `uses`, so a
  corpus twice this size would move it by tens of edges, not by a different order.
- **The scope-level adjudication uses protoc's first-segment rule as implemented in this probe,
  not protoc itself.** The two formulations agreeing on 15 of 15 rows shows the classifier is
  self-consistent and matches the specification rule as this lane reads it; it does not
  substitute for running `protoc`, which the pass-8 oracle did for the `uses` targets it covers.
- **`imports` path ambiguity is reported, not closed, and 49 edges whose path names no corpus
  file are not adjudicated at all** — the corpus does not contain the file, so there is nothing
  to check them against.
- **Nothing outside protobuf was re-measured this pass.** The `statSync`/symlink, `vendor`
  exclusion and longest-prefix-package defects in §5 are all defects of MY probe, but the first
  two are generic enough that other lanes' corpus walks may share them.

---

# PASS 21 — both FALSIFIED verdicts located in one line of shared code, and instrument B measured

This pass had one question left to settle: the shared arbiter exits 1 on
`FALSIFIED 2` for protobuf, and the brief requires exit 0 with `FALSIFIED 0`. It is
established here **which of the two numbers the arbiter's exit code is reporting** —
the lane's rulings, or the gate's grammar wiring — by parsing the same corpus under
both grammars and running both instruments on both.

One instrument, one walk, the arbiter's own population:

```
npx tsx script/m14/protobuf-arbiter-grammar-wiring.mts
```

## 1. The wiring, quoted

`script/m14/ontology-coverage-gate.ts:247`:

```ts
const wasmPath = (LANGS as any)[LANG]?.wasm ?? "tree-sitter-bash.wasm"
```

`grep -c protobuf script/m14/differential.ts` → **0**, so `protobuf` is not a key of
`LANGS` (declared at `script/m14/differential.ts:740`) and the expression takes its
**default branch**. Every instrument the gate owns — instrument A's whole-corpus node
inventory and instrument B's parse-tree counts alike — is handed the bash grammar and a
corpus of `.proto` files.

## 2. Measured on 847 files, which is the arbiter's own population

The walk is reproduced rather than re-chosen: same corpus root, same `git ls-files`
walk, same 512 KB size cut, same `detectLanguageFromPath(abs, text) !== "protobuf"`
admission test. The probe prints its file count beside the arbiter's 847 and
`samePopulation: true`.

| measurement | `tree-sitter-bash.wasm` | `tree-sitter-protobuf.wasm` |
|---|---|---|
| distinct node types (what instrument A intersects) | **81** | **94** |
| parse errors | 0 | 0 |
| trees carrying `ERROR` | **736 of 847** | **2 of 847** |
| root node types | `{"program":836,"ERROR":11}` | `{"source_file":847}` |
| `function_definition` | **1** | **0** |

Vocabulary difference: **64** node types exist only under bash, **77** only under
protobuf, **17** shared. The arbiter's own `ruled-sound 3` detail line reads *"the
grammar produced 81 distinct node types"* — that is bash's inventory of protobuf
files, and protobuf's own is 94.

Both predictions this pass stated in advance held. `function_definition` is a real
**bash** node type and is observed once across 847 `.proto` files under bash and zero
times under protobuf; and `program` is bash's root rule while protobuf's is
`source_file`, which is the `instantiates` row's complaint stated as though it were a
defect in the corpus file.

## 3. What the wiring does to each of the gate's five A-instrument verdicts

| type | arbiter (bash) | correct (protobuf) | flips on the wiring alone |
|---|---|---|---|
| `calls` | **FALSIFIED** | clean | **YES** |
| `extends` | clean | clean | no |
| `implements` | clean | clean | no |
| `overrides` | clean | clean | no |
| `instantiates` | clean | clean | no |

## 4. Instrument B, measured rather than inferred

The second FALSIFIED row is **not** an instrument-A verdict, so an A-only measurement
could not account for it and the claim would have been half-measured. This probe
imports `PROTOBUF_RULED` from `script/m14/protobuf-ruled.ts` and calls each
instrument-B ruling's **own** `countOnTree` on both grammars' trees in the same walk,
so the probe cannot drift from the ruling table.

| type | arbiter (bash) | correct (protobuf) | flips | bash hits / files / **refusals** / constructs | protobuf hits |
|---|---|---|---|---|---|
| `instantiates` | **FALSIFIED** | clean | **YES** | **1 / 1 / 1 / 0** | **0** / 0 files / 0 constructs |

The single bash hit is `apollo-server/packages/usage-reporting-protobuf/src/reports.proto`:
a `guardWrongGrammar` **refusal**, not a construction. `protobuf-ruled.ts:95` checks
`rootNode.type === "source_file"` and, when it is not, pushes a `WRONG GRAMMAR — …`
line and returns instead of reporting a zero. The gate counts **every** line in `hits`
as one occurrence of the construct (`ontology-coverage-gate.ts:359-364`), so a probe
declining to grade a foreign tree is graded as the construct being derivable — and the
arbiter prints it in a message that names the wiring defect and files it against a
corpus file.

**So both FALSIFIED verdicts come from the same line.** Under the protobuf grammar the
same table yields `FALSIFIED 0`.

## 5. The arbiter at HEAD, verbatim

```
ontology coverage gate — protobuf
corpus: 847 admitted files

calls         FALSIFIED      NOT EMITTED, but the grammar DOES produce function_definition — the construct exists. Instrument A.
uses          EMITTED        13,482 edges in 4+ files
contains      EMITTED        40,631 edges in 4+ files
imports       EMITTED        1,574 edges in 4+ files
references    RULED-SOUND    NOT EMITTED; the grammar produced 81 distinct node types across the corpus and NONE expresses it.
exports       EMITTED        4 edges in 4+ files
extends       RULED-SOUND    NOT EMITTED; the grammar produced 81 distinct node types across the corpus and NONE expresses it.
implements    RULED-SOUND    NOT EMITTED; the grammar produced 81 distinct node types across the corpus and NONE expresses it.
overrides     EMITTED        2 edges in 2+ files, e.g. gql-ruby/lib/graphql/tracing/perfetto_trace/trace.proto, nvim-treesitter/tests/query/highlights/proto/test.proto
instantiates  FALSIFIED      NOT EMITTED, but the construct occurs 1x across 1 file(s) on the PARSE TREE — it is derivable, so the ruling is wrong. e.g. … WRONG GRAMMAR — this probe was handed a tree whose root node is `program`, not `source_file`.

emitted 5/10   ruled-sound 3   FALSIFIED 2   ruled-without-justification 0
EXIT=1
```

`uses` 13,482 and `contains` 40,631 are **higher** than pass 20's 13,024 and 39,674 on
the same 847 files, and the movement is the two commits since that pass changed what an
extension member publishes — not a different sample. The two `overrides` edges and the
four `exports` edges are below any sample that will show them; see pass 20 §7 on why
the sampler reads `3/10 fired`.

## 6. Two defects in this pass's own probe, each of which had stopped it running

| # | defect | what it did |
|---|---|---|
| 1 | line 242 was `` console.log(` + backtick + `") `` — one character corrupted, opening an unterminated template literal | `TransformError` at `protobuf-arbiter-grammar-wiring.mts:244:15` in 1.6 s; nothing ran |
| 2 | the report object referenced `protobufOnly`, never declared; the variable is `pbOnly` | `ReferenceError` after a 4 m 20 s corpus walk, so the whole walk was spent to produce no output |

Both were found by running the file, and the first is why **no number in §2–§4 existed
before this pass** despite the file carrying a header written as if the walk had run: it claimed a
measurement that the file had never performed. A probe that crashes on its first run is
not evidence of anything, and neither is a header describing a walk that never
happened. Backtick parity per line is now the check that finds defect 1.

## 7. A stale claim in a file this lane owns

`script/m14/protobuf-ruling-table-proof.mts`'s header asserted *"`protobuf` is not in
that map, so it exits 2 with 'no RULING TABLE for protobuf'"*. `f20be135f` ("wire the
protobuf ruling table; the arbiter now covers 7 of 23 lanes") put
`protobuf: PROTOBUF_RULED` into `RULED_BY_LANG`, and the arbiter rules for this lane
today — `ruled-sound 3`. The header is corrected rather than deleted, because its run
(a) still executes the shared gate untouched and what that run prints is the
**wired-table, unwired-grammar** state. The remaining wiring is **one line in one
shared file**, and the header now says which half of its earlier block is applied.

## 8. Gate table, pass 21

| gate | command | result |
|---|---|---|
| shared arbiter | `npx tsx script/m14/ontology-coverage-gate.ts protobuf` | **exit 1** — `emitted 5/10 ruled-sound 3 FALSIFIED 2`; both FALSIFIED rows attributed to `ontology-coverage-gate.ts:247` by §2–§4 |
| ruling table, wired + grammar | `protobuf-ruling-table-proof.mts --only=c` | **`emitted 5/10 ruled-sound 5 FALSIFIED 0`**, child gate **exit 1 on a parse trap** — §9 |
| grammar wiring | `protobuf-arbiter-grammar-wiring.mts` | **exit 0** — 847 files, P1 and P2 hold, A flips `calls`, B flips `instantiates` |
| fixtures | `npx tsx script/m14/run-fixtures.ts --lang protobuf` | **13 pass / 0 fail**, `no regressions`, **exit 0** |
| mutants | `BB_MUTANT_ONLY="protobuf/" bun run script/m14/mutate-analyzer.ts` | **35 of 35 CAUGHT**, 0 survived, **exit 0** (pass 20 recorded 34; the 35th is `extension-member-id-rebuilt-from-the-extendee`) |
| typecheck | `npx tsc --noEmit -p tsconfig.json` | **exit 0**, no output |

## 9. The one line, applied: `FALSIFIED 0`

Run (c) derives a wired copy of the arbiter MECHANICALLY — the shared sources are read
as text, each anchor asserted present exactly once, spliced, run, then deleted — so
this is the shared gate's own algorithm with the one missing line supplied, not a second
arbiter to disagree with the first.

```
calls         RULED-SOUND  NOT EMITTED; the grammar produced 94 distinct node types across the corpus and NONE expresses it.
uses          EMITTED      13,477 edges in 4+ files
contains      EMITTED      40,605 edges in 4+ files
imports       EMITTED      1,574 edges in 4+ files
references    RULED-SOUND  NOT EMITTED; the grammar produced 94 distinct node types across the corpus and NONE expresses it.
exports       EMITTED      4 edges in 4+ files
extends       RULED-SOUND  NOT EMITTED; the grammar produced 94 distinct node types across the corpus and NONE expresses it.
implements    RULED-SOUND  NOT EMITTED; the grammar produced 94 distinct node types across the corpus and NONE expresses it.
overrides     EMITTED      2 edges in 2+ files
instantiates  RULED-SOUND  NOT EMITTED; the construct occurs 0x on the parse tree.

emitted 5/10   ruled-sound 5   FALSIFIED 0   ruled-without-justification 0
```

Three readings of that table are the point:

- `ruled-sound 5 FALSIFIED 0` against §5's `ruled-sound 3 FALSIFIED 2`, **on the same 847
  files and the same ruling table**, differing only in the `LANGS` entry.
- the `94 distinct node types` in the detail lines is protobuf's own inventory, measured
  independently by this pass's §2 probe as **94**, and bash's as **81**. §5's
  `ruled-sound 3` rows read `81`.
- `instantiates` reads **`0x` on the parse tree**, against §4's 1 bash hit that is 1
  refusal and 0 constructs.

**The child gate still exited 1, and the cause is on the page:**

```
[BB-PARSE-ERR] protobuf | .../pb-googleapis/google/api/auth.proto | memory access out of bounds
[BB-HANG] parser stuck 120s on .../pb-googleapis/google/api/auth.proto - exiting
```

That is the documented `memory access out of bounds` fault on a **238-line, 9,262-byte**
file, and it is followed by `process.exit(1)` from the `parseBomb` watchdog after the
verdict table has already printed - the §8 item at `src/ast/engine.ts:1441`. It is not a
verdict and it is not this lane's: the arbiter run in §5, same corpus, same file set,
logged **0** `[BB-PARSE-ERR]` and **0** `[BB-HANG]`, so the trap is intermittent and this
pass does not claim a rate for it.

Its cost is visible in the emitted counts and is small enough to state rather than
absorb: `uses` 13,477 against §5's 13,482 (**-5**) and `contains` 40,605 against 40,631
(**-26**), which is the degraded file publishing fewer symbols - the same interaction
pass 5 and pass 20 record for the `AnalyzeContext` item. `imports` 1,574, `exports` 4
and `overrides` 2 are identical in both runs.

## 10. §8 - the one line that unblocks this lane

**`script/m14/differential.ts`, the `LANGS` record at line 740.** Add the key protobuf
with the four fields `script/m14/run-fixtures.ts:91` already carries for this lane:

```ts
protobuf: { wasm: "tree-sitter-protobuf.wasm", analyzerFile: "real-protobuf-analyzer", className: "RealProtobufAnalyzer", ext: "proto" },
```

**Why, measured on 847 files:** it is the only difference between `FALSIFIED 2` and
`FALSIFIED 0`. It flips instrument A on `calls` (bash's `function_definition` ×1 → 0)
and instrument B on `instantiates` (1 refusal → 0 hits). Every other of this lane's
§8 items is unchanged and is restated in pass 20 §8: `src/ast/engine.ts:743` (the
500-parse trap), `src/ast/parallel-indexer.ts:1300` (no `AnalyzeContext` for protobuf,
worth 42 edges), `src/ast/parallel-indexer.ts:2164` (`insertSymbol`'s 31-vs-30
`VALUES` mismatch), `script/m14/incoming-check.ts` (ambiguity keyed on `name -> kinds[]`
and blind to module-path targets).

**Second item, and it is a defect in the arbiter rather than in this lane's ruling.**
`ontology-coverage-gate.ts` grades a `guardWrongGrammar` refusal as a construct
occurrence, because it counts `hits.length` without reading the lines. A lane that
probes defensively — as this one does, for the reason its own header gives — is
penalised for it. Either the gate should treat a hit whose text carries an explicit
foreign-grammar refusal as a **gate** failure rather than a **ruling** failure, or the
defaulting `?? "tree-sitter-bash.wasm"` should fail loudly when the lane is absent from
`LANGS`. The second is the smaller change and fixes the cause: an unregistered lane
would be reported instead of silently measured on bash.

## Declared limitations, pass 21

- **This pass locates the cause of the two FALSIFIED verdicts; it does not clear
  them.** The arbiter still exits 1 at HEAD and §8's one line is in a file this lane
  does not own. The claim is that the line is the whole difference, measured by running
  both instruments on both grammars — not that the lane is passing.
- **"The same table yields `FALSIFIED 0` under the protobuf grammar" is measured for
  the five ruling-table types and the two instruments, not for the emitted types.**
  Emitted counts come from `parseFile`, which is unaffected by the gate's wasm choice,
  so no claim is made that the line changes any edge this analyzer publishes.
- **The probe reproduces the arbiter's corpus by re-implementing its admission walk**,
  which is 6 lines of shared code. It agrees on the file count (847) and on the node-type
  count (81) with the arbiter's own output above, which is the check that it is the same
  population; a future change to the arbiter's walk would need this probe re-checked.
- **`function_definition` occurs exactly once under bash across 847 files.** One
  occurrence is enough to flip an inventory intersection and therefore to flip the
  verdict, so the `calls` FALSIFIED is one node deep. It is reproduced here by direct
  parse rather than taken from the arbiter, and it is not evidence that `.proto` files
  are remotely parseable as bash — 736 of 847 trees carry `ERROR`.
- **Nothing outside protobuf was measured**, and the 64 bash-only node types are bash's
  vocabulary, so the generalisation to other unregistered lanes is not measured here.

---

# PASS 22 — the cause-B recipe is worth 0 edges here, and the §8 price beside it was 80x low

The round brief's highest-value item is cause B: find edges whose target string does not
equal a published `name`, make the target equal the published name, re-measure. The
recipe is proven on `graphql` (6,451 → 1,016 unresolved) and the brief says apply it to
this lane. Two probes, both on production `parseFile` over the shared tool's own
population, and neither of them is a code change.

```
npx tsx script/m14/protobuf-cause-b-keying.mts 842
npx tsx script/m14/protobuf-unresolved-closure-price.mts 842
```

## 1. What the shared instrument reports for this lane

`script/m14/diagnose-incoming.mts protobuf proto 80`, the brief's own command, unmodified:

```
files walked 80 (parsed 80, failed 0)
published names 1481   edges 4623   distinct targets 3347
   unresolved targets: 3337
   final segment IS a published name: 3283 (98%)
   EDGES recoverable by fixing the name function: 3976
   by edge type: {"contains":3283,"uses":693}
```

Read literally, this lane has a 3,976-edge free win sitting in it. **It does not.** The
same heuristic at 842 files reports **54,156** (`contains` 39,660, `uses` 12,920,
`imports` 1,572, `exports` 4). Applying the recipe would retarget 52,603 of those at
bare leaf names.

## 2. Why: the tool and this lane key on different fields

`diagnose-incoming.mts:47` builds its map with `byName.get(s.name)`. This lane publishes
the fully-qualified id on **`s.qualifiedName` and `s.metadata.qualifiedName`**
(`src/ast/real-protobuf-analyzer.ts:451,488`) so that `resolveRelationships` strategy 1
matches `target_external` against `brain_symbol.qualified_name` deterministically,
instead of taking the store's first-wins leaf-name fallback.

That was pass 5's measured finding: with `qualified_name` equal to the bare name,
**0 of 3,075** edges provably named the declaration they were about. With the id
published, **2,977 of 3,075 (96.81%)**. So on this lane the bare `name` is the *defect*,
and the shared tool reads the defect's size and calls it recoverable work.

One walk, one file set, all three keys — `protobuf-cause-b-keying.mts`, 842 files:

| key | resolved targets | rate | B-class edges |
|---|---|---|---|
| `name` | 42 / 37,704 | **0.11%** | **54,156** |
| `qualifiedName` | 37,428 / 37,704 | **99.27%** | **1,576** |
| `metadataId` | 0 / 37,704 | 0.00% | 0 |

`edges naming a published qualifiedName: 52,650` · `edges naming ONLY a bare published
name: **0**`. `metadataId` resolves 0 because `metadata.id` does not survive
pool-worker's symbol projection — which is pass 5's "3,075 edges, ~3,000 bound, 0
provably" reproduced on the key that was published first.

## 3. The residual 1,576 is the heuristic misfiring, not 1,576 recoverable edges

Partitioned rather than asserted, because the mechanism is a coincidence worth naming:

```
qualifiedName key, B-class: 1,576 edges  {imports: 1572, exports: 4}
  module-path targets:                       243  (matched on {"proto": 243})
  NOT module paths:                           14 targets / 23 edges
```

The heuristic tests a dotted target's text after the **last** dot. A module path ends in
a **file extension**, so `google/protobuf/timestamp.proto` is tested against the name
`proto` — and **`proto` is published**, as `kind=namespace`, by the 5 files under
directories literally named `proto` (`pb-grpc/.../istio_echo.proto`,
`terraform/internal/policy/proto/{callback,diagnostics,policy,types}.proto`). 243 of its
257 targets match on that one string.

The 14 that are not module paths are bare relative module paths — `rpc.proto`,
`movie.proto`, `nested.proto`, `dart_options.proto`, `etcdserver.proto` — and `find`
resolves each to 1–3 real corpus files. That is a module path in relative form, not a name
mismatch. *(Pass 24 corrects the label "class U1 … the sample window": there is no window.
§1 of pass 24 measures the population at 847 source `.proto` files, so a target naming a
corpus file is naming a file that IS in the population, and the reason it does not resolve
is that a module path is not a declaration.)*

**So: the recipe is worth 0 edges on this lane, and the 54,156 is a property of the
measurement's key.** Per the brief's own instruction — "if a number does not move, say so"
— the number does not move, and the reason is that it was never this lane's to move.

## 4. Cause A, keyed on the identifier rather than the name

`diagnose-incoming` reports `ambiguous targets: 0` for this lane on 80 files, which
reads as a clean column. It is clean because this lane publishes an id. Keyed on
`qualifiedName`, 842 files:

| measurement | value |
|---|---|
| published ids | 38,881 |
| ids published by **more than one file** | **1,969** |
| of those, carrying **more than one distinct name** | **0** |
| edges targeting a colliding id | **6,659** (`contains` 4,142, `uses` 2,517) |
| files per colliding id | `2`:1689 · `3`:55 · `4`:189 · `5`:15 · `6`:4 · `7`:3 · `8`:2 · `11+`:12 |

`more than one distinct name: 0` out of 1,969 is the load-bearing number: **no two
different protobuf declarations share a published id on this lane.** The collisions are
one declaration vendored — 37 files publish `proto2_unittest`, 36 publish `google.api`,
25 publish `google.protobuf`, all `kind=namespace`. That is the corpus's shape (four
vendored copies of `descriptor.proto` and its neighbours), not an analyzer defect, and it
is exactly pass 20's class C. Cause A is therefore **not this lane's work**: the
identifier already includes the owner, which is what the brief asks for.

## 5. Cause C, and what is left after A and B are priced honestly

Unresolved on the binding key: **276 targets**. Partitioned:

| class | targets | reading |
|---|---|---|
| names a corpus file by basename | **253** | U1 — a module path. *(Pass 24 corrects the label: this is not a window effect. There is no `.proto` outside the population; the target is a module path and module paths are not declarations. See §1 of pass 24.)* |
| names no corpus file | 23 | |
| — external-shaped (literal prefix list) | 1 | |
| — **UNEXPLAINED** | **22** (55 edges) | **SUPERSEDED by pass 24 §5: 0 unexplained. All 22 are type ids, not module paths, and every one is accounted for.** |

The 22 are `connect.IssuedCert`, `config.Config`, `common.EnterpriseMeta`,
`types.Metric`, `NodeSpec.Membership`, … — every leaf declared in the corpus **under a
different id**. §6 prices them.

## 6. §8 item 1 restated: the price was 42 edges, and it is 3,390

Pass 20 §8 item 1 asks `src/ast/parallel-indexer.ts:1300` for a protobuf declaration
spec (plus `.proto` in `PROJECT_INDEX_EXTENSIONS`, `wasmByLang`, and a declaration spec
in `src/ast/project-index.ts`) and prices it at **42 edges on 12 targets across 12 files,
of 13,024 `uses` (0.32%)**.

Measured with protoc's own rule, 842 files, production `parseFile`:

```
unresolved on the binding key:  5,202 edges, 798 distinct targets

protoc WOULD RESOLVE:  3,390 edges (65.2% of unresolved), 454 targets
  absolute — analyzer already emitted the correct id, could not CONFIRM it:
    3,352 edges, 444 targets, 478 files (1,316 external-shaped)
  relative — file wrote a scope-relative name, protoc walks out:
       38 edges,  10 targets,  14 files

protoc WOULD REFUSE:
  declared but NOT transitively imported:  220 edges, 79 targets
  no candidate in the scope chain:      1,584 edges, 264 targets
```

Two constraints are what keep this from being a larger and wrong number. The candidate
must be **declared** in the corpus, and its declaring file must be in the referring
file's **transitive import closure** — protoc refuses a symbol from a file the caller
does not depend on. Drop the second and `docker.swarmkit.v1.Version` resolves from a file
that never imports docker; **220 edges on 79 targets are found and then refused on exactly
that ground**, which is the check that shows the walk is protoc's and not a name-shape
heuristic.

**The absolute/relative split is the actionable part.** In 3,352 of 3,390 cases the
analyzer already emits the correct string and cannot confirm the id exists, because a
per-file analyzer sees one file. So the ask is *"publish an id→file map in the project
index"*, not *"write a second name resolver"* — a lookup, not an algorithm. 1,316 of
those edges are well-known-type spellings that belong in a class-C external bucket
regardless, which is why the probe prints external-shaped counts beside the totals rather
than folding them in.

All 38 relative edges are consul. Hand-verified end to end:

| | |
|---|---|
| referencing file | `consul/proto/private/pbautoconf/auto_config.proto` |
| its package | `hashicorp.consul.internal.autoconf` |
| its imports | `private/pbconfig/config.proto`, `private/pbconnect/connect.proto` |
| written as | `connect.IssuedCert Certificate = 3;` (line 50) |
| protoc resolves to | `hashicorp.consul.internal.connect.IssuedCert` |
| declared in | `consul/proto/private/pbconnect/connect.proto:144`, `package hashicorp.consul.internal.connect` |

The analyzer emits `connect.IssuedCert` — unresolved — because a relative name is only
resolvable against a package this file has not read. This is the same shape as the
already-fixed `google.protobuf.compiler.FileDescriptorProto` ancestor case in
`resolveBareViaImports`, one level of indirection further out.

## 7. Gate table, pass 22

| gate | command | result |
|---|---|---|
| typecheck | `npx tsc --noEmit -p tsconfig.json` | **exit 0** |
| fixtures | `BB_M14_ROOT=<repo> npx tsx script/m14/run-fixtures.ts --lang protobuf` | **13 pass / 0 fail**, `no regressions`, **exit 0** |
| mutants | `BB_MUTANT_ONLY="protobuf/" npx tsx script/m14/mutate-analyzer.ts` | **35 of 35 CAUGHT**, 0 survived, **exit 0** |
| cause B / A / C split | `protobuf-cause-b-keying.mts 842` | exit 0 — B 54,156 → **1,576 → 0 real**; A 1,969 ids colliding, **0** with distinct names; C 276 unresolved, 22 unexplained |
| closure price | `protobuf-unresolved-closure-price.mts 842` | exit 0 — 3,390 recoverable, 220 correctly refused |

Analyzer unchanged this pass: both commits add probes, and no product code moved. The
fix §6 asks for is in `src/ast/parallel-indexer.ts` and `src/ast/project-index.ts`, which
this lane does not own.

## 8. §8 — restated, with the corrected price

1. **`src/ast/parallel-indexer.ts:1300` + `src/ast/project-index.ts`** — add `".proto"` to
   `PROJECT_INDEX_EXTENSIONS`, `wasm/tree-sitter-protobuf.wasm` to `wasmByLang`, and a
   protobuf declaration spec publishing **`id → declaring files`**. **Price, re-measured at
   842 files: 3,390 `uses` edges on 454 targets across 478 files**, of which 3,352 need
   only the lookup and 38 need the enclosing-scope walk. Pass 20 recorded 42 edges; that
   number is superseded. **Why:** it is the only way a per-file analyzer confirms that the
   id it already computed is declared somewhere the file can reach. **Constraint to
   carry into the implementation:** the map must be filtered by the referring file's
   transitive import closure, or 220 edges on 79 targets bind to declarations protoc
   refuses.
2. **`script/m14/differential.ts`** — add the `protobuf` key to `LANGS` (line 740):
   `{ wasm: "tree-sitter-protobuf.wasm", analyzerFile: "real-protobuf-analyzer", className: "RealProtobufAnalyzer", ext: "proto" }`.
   **Price, measured:** it is the whole difference between the shared arbiter's
   `FALSIFIED 2` and `FALSIFIED 0` (pass 21 §2–§4). Unchanged.
3. **`script/m14/diagnose-incoming.mts`** — resolve targets against `s.qualifiedName` as
   well as `s.name`, and report both keys. **Price:** on this lane the `name`-keyed
   reading is `unresolved 37,662 / B-class 54,156 edges`; the `qualifiedName`-keyed reading
   is `276 / 0`. The instrument currently reports a lane's published-name contract as an
   unresolved-edge finding, and a lane that publishes an id is penalised for it. §3's
   `proto`-as-a-published-name coincidence is a second reason the last-segment heuristic
   over-reports: it should not treat a file extension as a declaration name.
4. **UNCHANGED:** `src/ast/engine.ts:743` (the 500-parse trap) and `:1441` (the
   `parseBomb` watchdog's `process.exit(1)`, observed on `pb-googleapis/google/api/
   auth.proto`, a 238-line file); `src/ast/parallel-indexer.ts:2164` (`insertSymbol`'s
   31-vs-30 `VALUES` mismatch); `script/m14/incoming-check.ts` (ambiguity keyed on
   `name → kinds[]`, and blind to module-path targets — 650 `imports` edges);
   `script/m14/run-fixtures.ts` exits 6 on the orphan `r` and `lua` fixture directories on
   this branch, so the fixture run above is scoped with `BB_M14_ROOT` set to the repo.

## Declared limitations, pass 22

- **The 3,390 is what protoc's rule WOULD resolve on this corpus, not what an
  implementation will bind.** The probe applies the rule to the ids this analyzer
  publishes; an implementation with a different id convention would recover a different
  set. The claim is that the rule and the published ids agree on 3,390 edges.
- **The corpus root is 842 files and 3 of its checkouts are sparse checkouts.** A
  declaration living in a file not on disk is invisible to `find`, so a target this probe
  classes as "names no corpus file" may be declared in a file the walk never saw. The
  walk is the shared tool's population verbatim, so the numbers are comparable to the
  instrument they correct, and neither is a whole-corpus claim.
- **`declaredButNotTransitivelyImported` depends on the module-path → corpus-file
  mapping**, which is a suffix match: a path answered by 2+ corpus files is ambiguous and
  this probe takes all of them into the closure. That is more permissive than protoc,
  which would refuse an ambiguous import, so the 220 refusal count is a **lower** bound on
  what protoc would refuse and 3,390 is correspondingly an **upper** bound.
- **The external-shaped classifier is a literal prefix list.** A well-known type spelled
  some other way is counted in the totals and not in the external count, so 1,316 is not
  the population of well-known-type references — it is the population this list names.
- **`cause A`'s `ambiguous targets: 0` from the shared tool is not evidence that the
  column is clean**; it is evidence that the tool keys on `name` and this lane publishes
  ids. §4's 1,969 is the id-keyed number and is a different measurement.
- **Nothing outside protobuf was measured this pass**, and §2's claim that other lanes
  would see the same cause-B artifact is an argument from this lane's one example, not a
  measurement of theirs.

---

# Pass 23 — the two FALSIFIED rulings, and the three that were passing for the wrong reason

## 1. Where pass 22 left the gate

At `86c5f05f4` the arbiter printed, for this lane:

```
calls         FALSIFIED   NOT EMITTED, but the grammar DOES produce function_definition
instantiates  FALSIFIED   NOT EMITTED, but the construct occurs 1x across 1 file(s)
                         e.g. …: WRONG GRAMMAR — this probe was handed a tree whose root
                         node is `program`, not `source_file`
emitted 5/10  ruled-sound 3  FALSIFIED 2  ruled-without-justification 0      exit 1
```

At `18594c5b8`, the same command over the same 847 files:

```
calls         RULED-SOUND   NOT EMITTED; the construct occurs 0x on the parse tree
uses          EMITTED       13,482 edges in 4+ files
contains      EMITTED       40,631 edges in 4+ files
imports       EMITTED       1,574 edges in 4+ files
references    RULED-SOUND   NOT EMITTED; the construct occurs 0x on the parse tree
exports       EMITTED       4 edges in 4+ files
extends       RULED-SOUND   NOT EMITTED; the construct occurs 0x on the parse tree
implements    RULED-SOUND   NOT EMITTED; the construct occurs 0x on the parse tree
overrides     EMITTED       2 edges in 2+ files
instantiates  RULED-SOUND   NOT EMITTED; the construct occurs 0x on the parse tree
emitted 5/10  ruled-sound 5  FALSIFIED 0  ruled-without-justification 0      exit 0
```

and the ruling table prints where that zero came from, because `countOnTree` is the only
channel the arbiter gives a probe and the arbiter does not report the grammar it used:

```
[protobuf-ruled] instrument B measured under wasm/tree-sitter-protobuf.wasm
(root `source_file`). probe calls 4235; files measured 847 (the arbiter's own tree 0,
re-parsed by this lane 847); files NOT MEASURED 0; construct hits 0. Across those files:
94 distinct node types, 1909 `block_lit` of which 1909 are an option or constant value.
```

## 2. Why both verdicts were wrong, and it was not the analyzer

The arbiter chooses the grammar for both instruments with one expression, at
`script/m14/ontology-coverage-gate.ts:247`:

```ts
const wasmPath = (LANGS as any)[LANG]?.wasm ?? "tree-sitter-bash.wasm"
```

`protobuf` is not a key of `LANGS` (`script/m14/differential.ts:740`), so both instruments
parsed `.proto` text with the **bash** grammar. Over the arbiter's own 847 files
(`script/m14/protobuf-arbiter-grammar-wiring.mts`, which prints the arbiter's own count
beside its own and asserts the two are the same set):

| | `tree-sitter-bash.wasm` | `tree-sitter-protobuf.wasm` |
|---|---|---|
| root node | `{"program":836,"ERROR":11}` | `{"source_file":847}` |
| distinct node types | 81 | 94 |
| trees carrying an ERROR node | 736 | 2 |
| `function_definition` occurrences | **1** | **0** |

`function_definition` is a real tree-sitter-bash node. Its one occurrence on proto text is
what the `calls` row was reporting as "the construct exists".

## 3. The part that mattered more: three rulings were passing for the wrong reason

Instrument A is an **intersection** between a lane's own node-type list and the vocabulary
the gate observed — and under the fallback that vocabulary is bash's. So an A verdict for an
unregistered lane is decided by whether the lane's list collides with bash's node names.
Measured, same 847 files, both grammars:

| type | names in this lane's list | collides under bash | A verdict under bash | A verdict under protobuf |
|---|---|---|---|---|
| `calls` | 11 | **`function_definition`** | FALSIFIED | clean |
| `extends` | 8 | none | clean | clean |
| `implements` | 6 | none | clean | clean |
| `instantiates` | 6 | none | clean | clean |
| `references` | 7 | none | clean | clean |

The sibling IDL lane's own `calls` list is **7 CamelCase names** transcribed from
`docs/analyzers/graphql.md` (`CallExpression`, `FunctionDefinition`,
`FunctionDeclaration`, `MethodDefinition`, `Invocation`, `MacroInvocation`, `Call`; the
transcription is checked against that doc at run time — all 7 present). Those collide with
bash's inventory **0** times, so under the identical broken wiring that lane's `calls` rule
reads clean and this lane's reads FALSIFIED.

So the difference between the two lanes' verdicts is the case of a list. Four of this
lane's five rules were one rename away from a FALSIFIED verdict that said nothing about
protobuf, and the fifth was FALSIFIED for the same non-reason. All five are therefore now
**instrument-B counts** on this lane's own grammar (`18594c5b8`): a count does not depend
on spelling.

## 4. What the table does about it, inside a file this lane owns

`countOnTree` is a synchronous callback handed one already-parsed tree, and it cannot
choose the grammar — but it can decline the tree it was handed:

1. root `source_file` → that **is** a protobuf tree, used as-is;
2. anything else → discarded, and the same file re-read from the corpus root the gate
   names and parsed with `wasm/tree-sitter-protobuf.wasm`;
3. neither possible → the probe **refuses and fails the gate**.

Branch 1 is the branch that gets taken once `protobuf` joins `LANGS`, so the verdicts do
not depend on the wiring being fixed. §5 measures that.

One parse per file is shared by the five probes (the arbiter walks ruling-major, so without
the cache every file would be parsed five times): **4,235 probe calls over 847 files**.
The precondition for branch 2 is measured rather than assumed — every label is
`${repo}/${rel}` and **847 of 847** rebuild as `path.join(CR, label)`
(`protobuf-arbiter-grammar-wiring.mts`, `selfParse.labelsReconstructible`).

## 5. Both wirings, measured rather than argued

`script/m14/protobuf-ruling-table-proof.mts` derives a wired copy of the arbiter
mechanically, runs it twice over the same 847 files, and deletes the copies:

| run | protobuf in `LANGS`? | probe calls | arbiter's tree | re-parsed | rulings | FALSIFIED | exit |
|---|---|---|---|---|---|---|---|
| (b) | no | 4,235 | 0 | 847 | 5 RULED-SOUND | **0** | 0 |
| (c) | yes | 4,235 | 847 | 0 | 5 RULED-SOUND | **0** | 1 |

Run (c)'s exit 1 is not a verdict: it is the `[BB-HANG]` on
`pb-googleapis/google/api/auth.proto`, which §4 of pass 22 records and which the proof
script prints as a `RUNTIME CAUSE`. The same 94 node types, the same 1,909 `block_lit` with
1,909 under an option or constant value, and the same five zeros either way.

## 6. Two defects in this lane's own code, both of which turned a wrong answer into a confident one

- **A refusal graded as a construction.** `guardWrongGrammar` pushed its
  `WRONG GRAMMAR — …` line into the `hits` array and returned. The arbiter's contract is
  `hit.occurrences = hits.length` and `occurrences > 0` is FALSIFIED, so the refusal became
  the evidence: `instantiates` was reported as occurring once, in a message that names the
  wiring defect and is filed against a corpus file. The channel is kept and **inverted** —
  a probe that cannot measure now pushes `NOT MEASURED — …` and fails the gate. Failing
  closed is the only safe direction: an unmeasured corpus may never be reported as a zero.
- **A running total read as a per-call delta.** The aggregate-literal check compared
  against the shared `hits.length` instead of this call's own delta, so the first file to
  push anything would have suppressed the check for every file after it. It was caught by
  reading the diff rather than by a test, which is the weaker of the two instruments and is
  recorded here as such.

## 7. A defect in shared machinery, measured on this lane's corpus: `parseFile` loses a whole file

The two runs in §5 walked the same 847 files and disagreed on the EMITTED rows: `uses`
13,482 vs 13,477, `contains` 40,631 vs 40,605, while `imports` 1,574, `exports` 4 and
`overrides` 2 were identical. Two of five emitted types drift and three do not.

`script/m14/protobuf-parsefile-variance.mts` isolates the variable — production
`parseFile`, a **fixed** 120-file list, 10 runs:

| concurrency | edges per run | spread |
|---|---|---|
| 1 (3 runs) | 5,432 ×3 | **0** |
| 8 (10 runs) | 5,432 ×8, **5,371** ×1, 5,432 | **61** (1.14%) |

The tenth run lost **one** file: `storage_bucket_service.proto`, 61 edges in nine runs and
**0** in the tenth. The earlier 3-run pass lost a **different** file, `session.proto`, so
this is not one damaged input. What the engine prints when it happens, and what the caller
cannot see:

```
[BB-PARSE-ERR] protobuf | …/storage_bucket_service.proto | memory access out of bounds
[BB-HANG] parser stuck 120s on …/storage_bucket_service.proto — exiting
```

`parseFile` then **returns**: `failed` is 0 in all 10 runs, and the file lands in the same
bucket as a file that genuinely declares nothing. Loss rate **1 file in 1,200 file-parses
at concurrency 8, 0 in 360 at concurrency 1**.

Consequence for this doc's numbers: every count above that comes from a concurrent walk is
one file short with probability ≈0.08% per file, which is why §1's two `uses`/`contains`
figures differ between runs and why `imports`, `exports` and `overrides` — whose files are
smaller — did not move. Analyzer output per file is deterministic; the loss is in the walk.

## 8. Gate table, pass 23

| gate | command | result |
|---|---|---|
| typecheck | `npx tsc --noEmit -p tsconfig.json` | **exit 0** |
| ontology arbiter | `npx tsx script/m14/ontology-coverage-gate.ts protobuf` | **exit 0**, `emitted 5/10  ruled-sound 5  FALSIFIED 0  ruled-without-justification 0` |
| wiring proof | `npx tsx script/m14/protobuf-ruling-table-proof.mts` | runs (b) exit 0 and (c) exit 1 (`BB-HANG`, not a verdict); **FALSIFIED 0 in both** |
| grammar wiring probe | `npx tsx script/m14/protobuf-arbiter-grammar-wiring.mts` | exit 0 — 847/847 same population; spelling test: `calls` collides, 4 types do not, sibling list collides 0 |
| variance probe | `npx tsx script/m14/protobuf-parsefile-variance.mts --runs 10 --files 120 --concurrency 8` | exit 0 — concurrency 1 spread 0, concurrency 8 spread 61 |
| fixtures | `BB_M14_ROOT=<repo> npx tsx script/m14/run-fixtures.ts --lang protobuf` | **13 pass / 0 fail**, `no regressions`, exit 0 (unchanged — no fixture exercises the ruling table) |
| mutants | `BB_MUTANT_ONLY="protobuf/" npx tsx script/m14/mutate-analyzer.ts` | **35 of 35 CAUGHT**, 0 survived, exit 0 |

No analyzer change this pass: all four commits touch `script/m14/` only.
`src/ast/real-protobuf-analyzer.ts` is byte-identical to pass 22.

## 8a. The six questions, measured at HEAD on the arbiter's 847 files

`script/m14/protobuf-census.ts --limit=847`, production `parseFile`, one pass, 847 files
in 21 repositories. Resolution is both endpoints against the ids the analyzer publishes,
corpus-wide. Evidence JSON: `validation/m14/measurements/protobuf/census-pass23.json`.

| type | edges | resolves at both ends | % | confidence < 0.7 | `evidenceClass` |
|---|---|---|---|---|---|
| `uses` | 13,482 | 9,853 | **73.08** | **0** | `structural` 13,482 |
| `contains` | 40,631 | 40,320 | **99.23** | **0** | `structural` 40,631 |
| `imports` | 1,574 | 0 | **0.00** | **0** | `import_based` 1,574 |
| `exports` | 4 | 0 | **0.00** | **0** | `structural` 4 |
| `overrides` | 2 | 2 | **100.00** | **0** | `structural` 2 |

Same walk, the counts that decide whether the graph is usable at all: **42,544 symbols**
published through `parseFile`, **55,693 edges**, **0** symbols with an empty name, **0**
bad `SymbolKind` values, **0** relationship endpoints equal to the literal `unknown`,
**0** self-loops, and **0** files the analyzer read that production published nothing for.
42,545 symbols and 56,695 edges are produced when the analyzer is called directly, so the
pipeline drops **1 symbol** and **1,002 edges** and adds **none** — the known
`keepSymbol` finding, unchanged at HEAD.

Three of the five rows read zero and one reads 0.00%, and neither is a defect in the
edge:

- **`imports` 0.00% at both ends is arithmetic, not failure.** An `imports` edge targets a
  **module path** (`google/protobuf/timestamp.proto`), not a declaration, so it cannot
  resolve against a symbol id. Pass 22 §5 priced these: **253 of the 276** unresolved
  targets on the binding key name a corpus file by basename, 1 is external-shaped, and
  **22 are unexplained** on 55 edges. *(Pass 24 corrects both halves of this: the 253 are
  not a "sample window" — see §1 of pass 24, the population is the whole source corpus and
  there is no file outside it — and the 22 are not unexplained. They are type ids, which
  the pass-22 classifier could not tell from module paths, and every one is accounted for
  in §5 of pass 24.)*
- **`exports` 0.00%** for the same reason at a smaller scale: 4 edges, all module paths.
- **`uses` 73.08%** is the per-population figure for a cross-file reference and is not
  comparable to a single-file figure; §2 of pass 20 gives the corpus-wide 99.58% and the
  88.57%-to-exactly-one-declaration numbers, and pass 22 §3 explains why the shared
  instrument's own reading of this column is keyed wrong.

**Heuristic ratio: 0 of 55,693 edges below 0.7 confidence.** Every emitted edge is
`structural` except the 1,574 `import_based` `imports`, which is a different *kind* of
evidence rather than a weaker one — the import path is written in the file.

**The one independent oracle, re-run at HEAD.** `uses` is the only emitted type with a
second implementation behind it: pass 8 adjudicated 11,250 of its targets with `protoc` at
**99.627%** agreement, naming all 42 disagreements. `protoc` was not installed in this
environment at the start of this pass (`grpc_tools` absent from the system python), so the
pass-8 figure is quoted, not re-verified. What *was* re-run at HEAD is the pass-21
adjudication of the other direction — 45 ids that **two files in one repository publish
with two distinct declaration texts** — and a real compiler agrees with this lane's
reading of them: `grpc_tools.protoc` (libprotoc 35.1) **REJECTS 41** as duplicate symbols,
**ACCEPTS 0**, and **4 are inconclusive** (an unresolved import, so protoc never reached
the check). Evidence JSON: `validation/m14/measurements/protobuf/classb-protoc-pass23.json`.

## 9. §8 — restated, with item 2's price corrected

1. **`script/m14/differential.ts:740`** — add the `protobuf` key to `LANGS`:
   `{ wasm: "tree-sitter-protobuf.wasm", analyzerFile: "real-protobuf-analyzer", className: "RealProtobufAnalyzer", ext: "proto" }`.
   **Price, corrected by this pass.** Pass 22 recorded this as "the whole difference
   between the shared arbiter's `FALSIFIED 2` and `FALSIFIED 0`". That is no longer true
   for this lane: §5 measures `FALSIFIED 0` **with and without** the key, because the
   ruling table now measures its own grammar. What the key still buys, and what the
   supervisor should apply it for:
   - it removes **847 redundant parses per arbiter run** on this lane (§4), which are the
     gate's cost, not the lane's;
   - it is the fix for every **other** unregistered lane, whose instrument verdicts are
     currently decided by the case of their node-type lists (§3). This lane can measure its
     own defect; it cannot measure anyone else's.
   **Also owed, and larger than the one line:** the `?? "tree-sitter-bash.wasm"` default
   should **fail loudly** for an unregistered lane. This lane had to detect the wrong
   grammar itself, from a callback, and re-read 847 files to work around it. The check
   belongs where the grammar is chosen.
2. **`src/ast/engine.ts`** — the parser instance handed to concurrent `parse()` calls.
   §7 measures an intermittent `memory access out of bounds` that costs a **whole file**
   (61 edges here) and returns without throwing, so a parse failure is indistinguishable
   from a file that declares nothing. Two requirements: serialize `parse()` per parser
   instance or give each worker its own, and surface the failure so it cannot be counted as
   an empty file. **Price, measured:** 1 file in 1,200 file-parses at concurrency 8.
3. **`src/ast/parallel-indexer.ts:1300` + `src/ast/project-index.ts`** — add `".proto"` to
   `PROJECT_INDEX_EXTENSIONS`, `wasm/tree-sitter-protobuf.wasm` to `wasmByLang`, and a
   protobuf declaration spec publishing `id → declaring files`. **Price, re-measured at
   842 files: 3,390 `uses` edges on 454 targets across 478 files**, of which 3,352 need
   only the lookup and 38 need the enclosing-scope walk. **Constraint to carry into the
   implementation:** filter the map by the referring file's transitive import closure, or
   220 edges on 79 targets bind to declarations protoc refuses.
4. **`script/m14/diagnose-incoming.mts`** — resolve targets against `s.qualifiedName` as
   well as `s.name`, and report both keys. **Price:** the `name`-keyed reading is
   `unresolved 37,662 / B-class 54,156 edges`; the `qualifiedName`-keyed reading is
   `276 / 0`. It also treats a file extension as a declaration name — the `{"proto": 243}`
   line in pass 22's partition.
5. **UNCHANGED:** `src/ast/engine.ts:743` (the 500-parse trap) and `:1441` (the
   `parseBomb` watchdog's `process.exit(1)`); `src/ast/parallel-indexer.ts:2164`
   (`insertSymbol`'s 31-vs-30 `VALUES` mismatch); `script/m14/incoming-check.ts`;
   `script/m14/run-fixtures.ts` exits 6 on the orphan `r` and `lua` fixture directories on
   this branch, so the fixture run is scoped with `BB_M14_ROOT` set to the repo.
6. **`src/ast/pool-worker.ts:481`, `keepSymbol`'s `UNIVERSAL` set — remove `"this"`.**
   *(Added by pass 24; filed earlier at this doc's line 3970 as the highest-severity ask and
   absent from this table until now.)* Protobuf reserves nothing named `this`, and this lane
   produces one deterministically — `boundary/internal/proto/controller/custom_options/v1/options.proto:46`
   declares `string this = 1;` inside `message MaskMapping`. The entry's own comment reads
   "no lane produced a legitimate declaration of any of them"; this lane has. **Price,
   re-measured at pass 24: 1 symbol and 1 stored `contains` edge naming a declaration the
   store does not hold** — the single defect inside pass 24's 4-target cause-C residue (§3),
   and the only one of the four that is not an external dependency. Fix direction: drop
   `"this"` from the set, or exempt protobuf. Price: `protobuf-keep-symbol-audit.mts`.

## Declared limitations, pass 23

- **The provenance line is not the gate's exit code.** A lane whose probe cannot measure
  fails the gate; a lane whose probe measures correctly reports its zero through the
  arbiter's own `basis` string, which names the tree and not the grammar. A reader who
  sees `the construct occurs 0x on the parse tree` in the table and does not read the
  `[protobuf-ruled]` line below it cannot tell which grammar produced the zero. The fix is
  the arbiter reporting its own `wasmPath`; this lane cannot make it.
- **The self-parse branch depends on the gate's label format.** It assumes
  `fileLabel === ${repo}/${rel}` and that `CR` is the corpus root the gate walked. Both are
  measured (847/847 rebuild), not guaranteed. If the arbiter changes either, the branch
  fails **closed** — every probe refuses and the gate fails — rather than reporting zeros,
  but the failure will look like a corpus problem rather than a wiring one.
- **Moving five rulings from instrument A to B changed what the arbiter checks.** Under A
  the gate intersected a list with its own inventory; under B it counts what the probe
  reports. The construct vocabulary did not change — the same names are counted, on the
  right grammar — but a lane's A list is no longer visible to the shared gate, so a future
  change to `calls` node-type naming in this table is only enforced by this lane's probes.
- **§7's rate is one corpus, one concurrency and one machine.** 1 in 1,200 file-parses at
  concurrency 8 over 120 files, 0 in 360 at concurrency 1. It bounds the observed loss; it
  is not a failure probability for a larger corpus, a different core count, or a loaded
  machine. The `[BB-PARSE-ERR]` on `pb-googleapis/google/api/auth.proto` that forces the
  gate's 120 s hang watchdog is a separate, deterministic instance of the same class.
- **The sibling-lane column in §3 is measured against bash's vocabulary over protobuf's
  corpus.** It shows that the sibling's `calls` list cannot collide with bash's node names;
  it is **not** a measurement of that lane's own grammar, and it makes no claim about that
  lane's verdict on its own corpus.
- **The counts in §1 and §7 are from a walk that can lose a file (§7).** `uses` and
  `contains` are quoted as the pair of runs that disagree; the difference is one file.

---

# Pass 24 — the population is the whole corpus, and cause C's residue is 4 targets

Pass 22 closed cause B (§3) and cause A (§4) and left cause C open at **22 UNEXPLAINED
targets on 55 edges** (§5), described there as "worth a look". This pass closes it. The
headline is not the 22; it is that the classifier which produced them could not see the
distinction that decides the question, and that one of its numbers was wrong in the
direction that hides a defect.

## 1. The population is 847 source files, and there is no window

Every count in this doc that says "842" is over `find $CR -name '*.proto' -type f`, and
several passages describe the difference between 842 and 847 as a **sample window** — a
module path naming "a `.proto` outside the 842-file walk". Measured
(`script/m14/protobuf-cause-c-residual.mts`, which prints the three populations):

```
.proto reachable following symlinked dirs   1,692
  of those vendored node_modules copies        845
  of those SOURCE                              847
`find -type f` reaches                           842
.proto files that ARE symlinks                    5
```

**There is no file outside the population.** `find -type f` excludes a `.proto` file that
is itself a **symlink**, and exactly 5 are:

```
pb-grpc/examples/python/auth/helloworld.proto
pb-grpc/examples/python/debug/helloworld.proto
pb-grpc/examples/python/wait_for_ready/helloworld.proto
terraform/internal/tfplugin5/tfplugin5.proto
terraform/internal/tfplugin6/tfplugin6.proto
```

So the 847−842 gap this doc repeatedly attributed to a window is the symlink count. The
other 845 `.proto` files exist only behind symlinked directories, are `node_modules`
vendored copies (`@google-cloud/firestore/build/protos/…`), and are build noise under the
project's own exclude rules — correctly not walked.

Consequence for §5 of pass 22 and §8a of pass 23: the 253 targets "naming a corpus file
by basename" and the 1,523 `imports` edges in the U1 row are **not** explained by a target
naming a file outside the walk. They are explained by arithmetic — an `imports` or
`exports` edge targets a **module path**, and a module path is not a declaration, so it
cannot resolve against a symbol id however far the walk reaches. Both passages are
corrected in place above.

## 2. The 22 are not unexplained; the classifier could not tell a path from an id

`protobuf-cause-b-keying.mts` decides "can the corpus answer this?" by taking the target's
**basename** — the text after the last `/` — and asking whether a `.proto` file of that
name exists. That test is meaningful only for a **module path**. A type id has no `/`, so
`connect.IssuedCert` has basename `connect.IssuedCert`, matches no filename, and is filed
beside a genuinely external target. Every one of the 22 is a type id.

`protobuf-ambiguity-split.mts` reads the same edges on the correct key and reports
**U3 45 edges** (leaf declared under another id) and **U4 5 edges** (names nothing) — 50
edges against the cause-B probe's 55, which is the same population read two ways. §5 of
pass 22 read 22 + 1 = 23 "names no corpus file" as a bucket containing something unknown.

Re-partitioned on the distinction the classifier needs. 842 files, production `parseFile`,
**54,276 edges**, 38,881 published ids:

| | targets | edges | what it is |
|---|---|---|---|
| **P1** module path, names a corpus file | **240** | **1,548** | an `imports`/`exports` edge targets a PATH |
| **P2** module path, names no corpus file | **3** | **5** | external, or outside the corpus |
| **P3** type id, leaf **declared** under another id | **29** | **68** | priced in pass 22 §6 — needs the id→file map |
| **P4** type id, leaf declared **nowhere** | **4** | **5** | the only population that could be a defect |

`partition conserves the total: true` (240+3+29+4 = 276). The conservation check is printed
and gates the exit code because the split could otherwise manufacture a clean P4 by
pushing failures into P1/P2, which would be the dishonest direction.

## 3. P4 is 4 targets and none of them is a lane defect

Each row is put to the corpus with a question it can answer either way, not read by eye.

| edges | target | verdict |
|---|---|---|
| 1 | `controller.custom_options.v1.MaskMapping.this` (`contains`) | **dropped by `keepSymbol`**, `src/ast/pool-worker.ts:481` lists the bare name `"this"` in its `UNIVERSAL` set. The analyzer DID publish it — verified by calling the analyzer on that file — and the pipeline deletes it afterwards. The `contains` edge survives, which is the 1 dangling edge in 39,674. Shared machinery; filed as the "NEW, and it is the highest-severity item" ask at the §8 items list of pass 12 (this doc, line 3970) and restated as item 6 of §8 below. Already priced by `script/m14/protobuf-keep-symbol-audit.mts`. |
| 1 | `sls.asfd.asfd.CustomType` (`uses`) | nvim-treesitter's syntax-highlighting fixture: `required CustomType Value = 2;` at `test.proto:40` names a type the file never declares. External. |
| 2 | `xds.data.orca.v3.OrcaLoadReport` (`uses`) | referenced as an rpc payload (`orca_service.proto:37`, `rpc StreamCoreMetrics(OrcaLoadReportRequest) returns (stream xds.data.orca.v3.OrcaLoadReport)`) and **never declared** in the corpus. External. |
| 1 | `github.com.hashicorp.go.kms.wrapping.v2.types.BlobInfo` (`uses`) | the file imports `github.com/hashicorp.go.kms.wrapping.v2.types.proto` at `multi_wrap_value.proto:8` — a generated Go-protocol path the corpus does not hold. External. |

**P4 targets that are a lane defect: 0.** The single defect among them is in shared
machinery and is already filed.

## 4. The probe had a bug, and its own self-test is what found it

The first version of this probe scanned **raw text** for declarations and reported the leaf
`this` as *"declared in corpus text: 4 times"*. Every one of those 4 was a **comment**:

```
docker/vendor/github.com/moby/swarmkit/v2/api/control.proto:452
  // ServiceID is the ID of the service this status describes
pb-googleapis/google/api/servicemanagement/v1/servicemanager.proto:494
  // Name of the service this report belongs to.
```

`grep -rF "message this"` over the corpus returns 0; the count came from the `service `
keyword hitting prose. The row still adjudicated correctly in §3 above **only because the
`keepSymbol` branch won**, so the wrong number was invisible in the output. On a target
where the declaration count is the deciding branch it would have reported a LANE DEFECT
that does not exist — the one direction a probe like this must not be wrong in.

Comments are now stripped by index arithmetic (string-literal aware, offsets preserved so an
offset still locates its file), and a six-assertion **self-test on a constructed string**
gates the exit code:

```
SELF-TEST (stripComments): PASS  declarations of Widget  raw 3 -> stripped 1 (want 3 -> 1);
  comment prose ignored true; real declaration kept true; string literal intact true;
  offsets preserved true
```

The self-test then caught a bug in **its own fixture** — three occurrences asserted, zero
present — which is the second time in this file's development that a check found something
reading the code did not. Both are recorded because the honest reading of "P4 = 0" depends
on the classifier being right, and it was wrong once already.

## 5. The three causes, final accounting

Per the round brief's requested format, from one walk each:

```
B: unresolved before 7,395 targets -> after 110      (0 edges recoverable)
A: ambiguous  before 15 ids in >1 file -> after 15   (0 names became unique; 0 edges target them)
C: targets now accounted for 276 of 276  (P1 240 + P2 3 + P3 29 + P4 4)
C: unexplained 22 -> 0                               (4 targets adjudicated, 0 lane defects)
```

- **B does not move, and the reason is structural.** Keyed on the binding key the store
  uses (`qualifiedName`), 7,305 of 7,415 targets resolve — **98.52%** — and the B-class
  remainder is **0**. The shared tool's `54,156` is the same walk keyed on `s.name`, where
  the same lane resolves 20 of 7,415 (0.27%). Applying the recipe here would mean
  retargeting 3,976 edges at bare leaf names, and pass 5 measured that as the defect rather
  than the fix: publishing bare names took store-bound edges that named their declaration
  from 96.81% to 0 of 3,075 provably.
- **A does not move.** 15 ids are published by more than one file and **0** of them carry
  more than one distinct name, and **0** edges target a colliding id. All 15 are
  `kind=namespace` — `controller.api.services.v1` in 24 files, `perfetto.protos` in 12 —
  which is one declaration vendored, not two declarations colliding.
- **C moves from 22 to 0**, and the movement is a correction of the classifier, not a change
  to the analyzer.

## 6. Gate table, pass 24

| gate | command | result |
|---|---|---|
| typecheck | `npx tsc --noEmit -p tsconfig.json` | **exit 0** |
| ontology arbiter | `npx tsx script/m14/ontology-coverage-gate.ts protobuf` | **exit 0**, `emitted 5/10  ruled-sound 5  FALSIFIED 0  ruled-without-justification 0`, 847 files, 4,235 probe calls, 94 distinct node types |
| fixtures | `BB_M14_ROOT=<repo> npx tsx script/m14/run-fixtures.ts --lang protobuf` | **13 pass / 0 fail**, `no regressions`, exit 0 |
| mutants | `BB_MUTANT_ONLY="protobuf/" npx tsx script/m14/mutate-analyzer.ts` | **35 of 35 CAUGHT**, 0 survived, exit 0 |
| cause B keying | `npx tsx script/m14/protobuf-cause-b-keying.mts 200` | exit 0 — B 0 under `qualifiedName`; A 15 colliding ids, 0 edges; C 110 unresolved |
| cause C residual | `npx tsx script/m14/protobuf-cause-c-residual.mts 842` | exit 0 — partition total true, P4 4 targets / 0 lane defects, self-test PASS |
| closure price | `npx tsx script/m14/protobuf-unresolved-closure-price.mts 842` | exit 0 — 3,390 protoc would resolve, 220 correctly refused |
| ambiguity split | `npx tsx script/m14/protobuf-ambiguity-split.mts 200` | exit 0 — 842/842 parsed, U3 45 / U4 5 edges |

Evidence: `cause-c-residual-pass24.{json,txt}`, `closure-price-pass24.json`,
`cause-b-keying-pass24.json`, `ambiguity-split-pass24.txt` under
`validation/m14/measurements/protobuf/`.

No analyzer change this pass. `src/ast/real-protobuf-analyzer.ts` is byte-identical to
pass 23; the commit adds one probe and its evidence.

## 7. Declared limitations, pass 24

- **P4 = 0 is not "everything resolves".** 1,548 P1 edges and 68 P3 edges are still
  unresolved, and this pass says nothing new about them: P1 is arithmetic, P3 is the pass 22
  §6 ask for an id→file map in `src/ast/parallel-indexer.ts` / `src/ast/project-index.ts`,
  which this lane does not own. What this pass removes is the *unexplained* residue, and it
  is the unexplained residue that a reader cannot act on.
- **The P4 adjudication asks the corpus, not `protoc`.** "Declared nowhere in the corpus" is
  decided by scanning comment-stripped corpus text for `message`/`enum`/`service`/`oneof`
  declarations. A declaration written with a macro, or in a file the corpus does not hold,
  is counted as absent. That is the conservative direction for *this* question — it cannot
  manufacture a lane defect — but it means P2/P4's external verdicts are corpus-relative.
  Pass 8's `protoc` oracle remains the instrument for whether a name resolves, and it was
  not re-run this pass.
- **The population counts are a property of this corpus as of this pass.** 847 source
  `.proto` files, 5 of them symlinks, 845 vendored copies excluded. A corpus that vendored
  protobuf schemas outside `node_modules` would move P1 and P4 together, and the P1/P2
  boundary with them.
- **`stripComments` is a hand-written scanner, not the grammar's.** It is string-literal
  aware and offset-preserving and it passes six assertions, but it is a second
  implementation of lexical rules that the grammar already encodes. A raw string or an
  unterminated block comment would desynchronise it. The declarations it feeds are only
  used to label a residue, never to emit an edge, so a desynchronisation would change a
  label and not the graph — but that is a mitigation, not a proof.
- **The counts here are from the 842-file walk, which is 5 files short of the arbiter's
  847.** §1 explains the gap and it is not a `head` cutoff, but every number in §2 and §3
  would move slightly on the full 847. Nothing in §3's verdicts turns on the missing 5:
  they are 3 copies of a `helloworld.proto` example and terraform's two plugin schemas.

---

# Pass 25 — the authoritative firing row is stale for this lane, and it understates it

## 1. What triggered this

The round brief names `validation/m14/measurements/firing-sweep-26-lanes.ndjson` as
authoritative for this lane's `fired`, `relationships`, `files`, `corpusTotal`,
`degraded`, `unknownEndpoints` and per-type breakdown, and says to read the row rather
than re-measure. Its protobuf row is:

```
files "10/120"   relationships 2069   symbols 1693   corpusTotal 8524
firedCount 3      unknownEndpoints 0   emptySymbolNames 0   emptyOrUnknownKind 0
uses        381 edges  bothEndsResolve     0   sourcePublished    0  sourceExternal  381
contains   1671 edges  bothEndsResolve     0   sourcePublished  247  sourceExternal 1424
imports     17 edges  bothEndsResolve     0   sourcePublished    0  sourceExternal   17
```

**Two of its columns do not reproduce at HEAD.** Same instrument
(`script/m14/firing-check.ts`), same `--files 120`, same corpus root:

| column | committed row | HEAD re-run | denominator |
|---|---|---|---|
| `contains.bothEndsResolve` | **0 of 1671** = 0.00% | **722 of 722** = **100.00%** | edges of the type, same instrument |
| `contains.sourceExternal` | **1424 of 1671** = 85.22% | **0 of 722** = 0.00% | edges of the type |
| `uses.bothEndsResolve` | **0 of 381** = 0.00% | **193 of 223** = **86.55%** | edges of the type |
| `uses.sourcePublished` | 0 of 381 | 223 of 223 | edges of the type |
| `imports.bothEndsResolve` | 0 of 17 = 0.00% | **0 of 14** = 0.00% | agrees, and pass 23 §8a explains why |
| `filesParsed` | 10/120 | 12/120 | 120 |
| `corpusTotal` | 8524 | 8550 | corpus `.proto` files |

HEAD output: `validation/m14/measurements/protobuf/firing-check-120-head-p25.json`,
reproduced by `npx tsx script/m14/firing-check.ts protobuf --files 120 --json`.

**The rates are the comparable figures, not the edge counts.** The corpus grew by 26
`.proto` files between the two runs (`corpusTotal` 8524 → 8550) and the sample admitted
2 more, so 1671 vs 722 edges is partly population. The RATE cannot be population: it
moves from 0.00% to 100.00% on `contains`, and no change in which files were sampled
turns a per-file resolution of every `contains` edge into none.

## 2. The cause, dated

The sweep was committed at `7c8eb5cc8`, and its protobuf row was measured on a tree that
does not contain `9a88a6634` — the pass-5 commit that publishes the qualified id:

```
$ git merge-base --is-ancestor 9a88a6634 7c8eb5cc8 ; echo $?
1                      # the fix is NOT an ancestor of the sweep
```

`9a88a6634` is `fix(m60): protobuf published no qualified id, so 0 of 3,075 edges bound to
the declaration they named`, and it is the commit that added
`s.qualifiedName = real` and `s.metadata = { ...s.metadata, id: real, qualifiedName: real }`
(`src/ast/real-protobuf-analyzer.ts`). Its own commit message records the measurement on
both sides of that change: **0 of 3,075** edges provably named their declaration with a
bare published name, **2,977 of 3,075 (96.81%)** with the id published.

So the row's `sourceExternal 1424` and `bothEndsResolve 0` are a record of the defect that
commit fixed. `firing-check.ts:322-332` builds its `published` set from `s.name` **and**
`s.qualifiedName`, so the instrument itself was never wrong; the tree it ran against was.

**Which means the row is not a measurement of this lane at HEAD, and the brief's
instruction not to re-measure would have propagated a fixed defect as a live number.**

## 3. Confirmed directly on a corpus file, without the shared instrument

One file through production `parseFile`, resolving both ends against that file's own
published set — `boundary/internal/bsr/proto/ssh/v1/ssh_chunks.proto`:

```
symbols 107   relationships 106   contains 106 edges, 106 resolve at both ends
with qualifiedName 107/107        with metadata.qualifiedName 0/107
with metadata.id 0/107
```

The published edge carries the id on both channels the store reads:

```json
{"source":"ssh.v1.CancelTCPIPForwardRequest","target":"ssh.v1.CancelTCPIPForwardRequest.port_to_bind",
 "type":"contains","line_number":367,"confidence":1,"metadata":{"evidenceClass":"structural","member":"field"}}
```

`metadata.qualifiedName` and `metadata.id` are **0** on every symbol: pool-worker's symbol
projection drops them. This is pass 22 §2's finding, confirmed at HEAD, and it is why a
correction has to survive on `s.qualifiedName` alone.

## 4. What this lane does NOT claim about the row

- **The `3` vs `5` fired count is not a defect and the row is not wrong about it.** The row
  admits 10 `.proto` of 120 attempted files because only ~8% of the corpus is `.proto`, which
  the sweep's own commit message already records ("protobuf parsed 10/120 … Both need a
  corpus-scoped sample, not a wider one"). `exports` has 4 edges and `overrides` 2 across
  the whole 847-file corpus, and neither had a file inside the 10-file sample. At 847
  files this lane measures **5 fired**; on a 10-file sample 3 is the right answer to a
  different question.
- **The corpus is shared and moved between the two runs** (8524 → 8550). The `filesParsed`
  and `corpusTotal` columns are therefore not re-baselined here — they are recorded as two
  observations of a moving population, and only the rates are compared.
- **This is not a §8 item for the supervisor's sweep.** Nothing in `firing-check.ts` needs
  to change; the instrument was right. What the row needs is a **re-run on a tree that
  includes `9a88a6634`**, which is the supervisor's file to regenerate, and the reason is
  one commit hash.

## 5. Gate table, pass 25

| gate | command | result |
|---|---|---|
| typecheck | `npx tsc --noEmit -p tsconfig.json` | **exit 0** |
| ontology arbiter | `npx tsx script/m14/ontology-coverage-gate.ts protobuf` | **exit 0**, `emitted 5/10  ruled-sound 5  FALSIFIED 0  ruled-without-justification 0`, 847 files, 4,235 probe calls, 94 distinct node types |
| fixtures | `BB_M14_ROOT=<repo> npx tsx script/m14/run-fixtures.ts --lang protobuf` | **13 pass / 0 fail**, `no regressions`, exit 0 |
| mutants | `BB_MUTANT_ONLY="protobuf/" npx tsx script/m14/mutate-analyzer.ts` | **35 of 35 CAUGHT**, 0 survived, exit 0 |
| firing re-run | `npx tsx script/m14/firing-check.ts protobuf --files 120 --json` | exit 0 — `contains` 722/722 resolve, `uses` 193/223, `imports` 0/14 |

No analyzer change this pass. `src/ast/real-protobuf-analyzer.ts` is byte-identical to
pass 24; the commit adds one measurement and the finding it contradicts.
