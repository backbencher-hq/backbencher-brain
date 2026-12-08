# Is "resolved" true? A verification pass over resolved edges

Author: Muhammad Ishaq Khan

`resolved` has only ever meant `target_symbol_id IS NOT NULL`. Nothing reopened the source
file to ask whether the symbol that id names is the one the line actually refers to. This
document is the measurement, not a fix: **no store was modified** (the verifier opens the
store `mode=ro&immutable=1`, and the falsifier works on a copy).

Verifier: `src/ast/markdown-resolved-edge-verify.py`, read-only, one file, no dependencies
beyond the Python standard library.

---

## 1. THE ANSWER

```
type          resolved   verified OK   WRONG   file-target   unverifiable(reason)
-----------------------------------------------------------------------------------
MARKDOWN
chartjs
  contains        1189         1189       0            0             0
  references        46           46       0            0             0
  uses               1            0       0            1             0
  TOTAL           1236         1235       0            1             0

socket.io
  contains        1536         1531       0            0             5  (null-source-symbol)
  references       138          134       4            0             0
  TOTAL           1674         1665       4            0             5

DATA LANGUAGES (consul: yaml 79 / json 40 / markdown 47 files)
  contains       18514        18513       0            0             1  (null-source-symbol)
  references       316          316       0            0             0
  uses             162          154       0            8             0
  TOTAL          18992        18983       0            8             1
```

**"Resolved" is true in 21,883 of 21,902 resolved rows (99.91%).** Four rows are wrong, and
they are all one mechanism. Everything else verified.

### Receipts (rows touched vs table total)

| corpus | rows in `brain_relationship` | resolved | with source symbol | source NULL | unresolved | checked |
|---|---:|---:|---:|---:|---:|---:|
| chartjs | 1,862 | 1,236 | 1,236 | 0 | 626 | 1,236 |
| socket.io | 3,207 | 1,674 | 1,669 | 5 | 1,533 | 1,669 |
| consul | 23,682 | 18,992 | 18,991 | 1 | 4,690 | 18,991 |

Null `source_symbol_id` rows are counted separately and reported as
`UNVERIFIABLE/null-source-symbol`, never dropped by the inner join. socket.io has 87 such
rows in the table, 5 of them resolved.

---

## 2. THE FOUR WRONG ROWS — one mechanism

All four are in `docs/socket.io-protocol/v5-current.md`, all `references`, all bound by
`r2-bare-name-same-file`.

| anchor written | link at | bound to symbol at | its own `line_number` |
|---|---:|---:|---:|
| `#connection-to-a-namespace-1` | 16 | **110** | **285** |
| `#sending-and-receiving-data-1` | 17 | **162** | **329** |
| `#acknowledgement-1` | 18 | **198** | **396** |
| `#disconnection-from-a-namespace-1` | 19 | **243** | **442** |

### The mechanism, proven from the file

`v5-current.md` declares the same heading twice:

```
line 110:  ### Connection to a namespace     (a subsection)
line 285:  #### Connection to a namespace    (under "Examples")
```

GitHub disambiguates duplicate anchors with an ordinal: the first occurrence is
`#connection-to-a-namespace`, the **second is `#connection-to-a-namespace-1`**. The document
writes both:

```
line   9:  - [Connection to a namespace](#connection-to-a-namespace)     <- first
line  16:    - [Connection to a namespace](#connection-to-a-namespace-1)  <- SECOND
```

The store bound the `-1` link to the symbol at line 110 — the **first** occurrence. The row
therefore contradicts itself: `line_number` = 285 (the analyzer knew which heading the link
meant) while `target_symbol_id` = the symbol at 110 (the name resolver picked the first
match by name). **The binding is wrong and the row carries the evidence of its own
wrongness.** `r2-bare-name-same-file` matches on name alone, and two same-named headings in
one file are exactly the case a name match cannot decide.

Severity: these 4 rows point at the wrong section of the right document. A `mentions`-style
traversal from the examples subsection would not find its own backlinks.

---

## 3. THE LEAD'S QUESTION: file-target rows are MIS-TYPED, not mis-bound

A markdown link `[text](./other.md)` names a **file**. The store resolves it to the target
file's `module` symbol, whose `name` IS the file's `relative_path` and whose span is the
whole document (`line_start=1`, `line_end=184` on the measured row).

**These rows are correctly bound.** The link names `options.md`; the target is `options.md`.
There is no declaration line a link site could name, because the target is the file. Nine
rows landed here (1 chartjs, 8 consul) and they are reported as their own class:

```
docs/general/options.md:68  [uses] -> 'docs/general/options.md'
.github/CONTRIBUTING.md -> '.github/CONTRIBUTING.md'
test/load/README.md -> 'test/load/packer/README.md'
...
```

What is wrong is the **relation**: `uses` asserts "A depends on B", and the store counts the
row as resolved, while the edge's real content is "document A links to document B". No line
can confirm a `uses` claim about a whole-file target, because nothing on any line declares a
dependency on a document — the dependency is the link itself.

So: **not a resolver bug — an ontology decision.** Two different repairs, which is why the
two classes are kept apart:

- **WRONG** (4 rows) → a resolver defect: bind the `-N` ordinal, not the first name match.
- **file-target** (9 rows) → a modelling decision: either the type becomes `references`-like
  for document links, or `uses` keeps them and the report stops counting them as dependency
  edges. `uses` also has 0-of-many verified elsewhere because file targets have no line.

Also answered, from measurement: **anchors ARE modelled.** 80/80 markdown `references` rows
on consul and 46/46 on chartjs carry `metadata.anchor` (the slug as written) plus
`metadata.linkLine` (where the link appears), and every one resolves to a heading whose
slug matches. The anchor surface is not a gap — the ordinal case above is the only place it
breaks.

---

## 4. THE LINE CONTRACT (measured, and it differs by type)

`line_number` does not mean the same thing for every edge. Measured against both endpoints'
declaration lines:

| language | type | rows | `line = target.line_start` | `line = source.line_start` | meaning |
|---|---|---:|---:|---:|---|
| json | contains | 11,634 | 11,634 | 39 | target declaration |
| yaml | contains | 6,298 | 6,298 | 525 | target declaration |
| markdown | contains | 581 | 581 | 45 | target declaration |
| json | uses | 150 | 150 | 0 | target declaration |
| markdown | references | 80 | 80 | 0 | target declaration (the heading) |
| yaml | references | 233 | **0** | **233** | **SITE** |
| yaml | uses | 4 | **0** | **0** | **SITE** |
| markdown | uses | 8 | 0 | 0 | **SITE** |

So the verifier's mode is a **table**, not a guess: `contains`, markdown `references` and
json `uses` are checked by reading the declaration line and matching the name; yaml
`references`, yaml `uses`, json `references` and markdown `uses` are checked by finding the
target's name inside the site's block.

### Markdown's name contract (learned from data, not assumed)

Markdown publishes four site kinds and only one is named by the text on its line:

| symbol kind | name | line |
|---|---|---|
| heading | the heading TEXT | `## Filling modes` |
| table | columns joined by `/` | `\| Mode \| Type \| Values \|` |
| column | one header cell | the same header line |
| code block | `code_block` or `code_block.<lang>` | ` ```javascript ` |

A markdown table with an empty leading cell drops it (`| | Current | Target |` →
`Current/Target`, not `/Current/Target`). A repeated site carries an ordinal suffix
(`Version/Release date#2`) that is stripped before comparison — but the line identity still
distinguishes the occurrences.

### Data-language synthetic names

```
yaml array item : item_<index>       (real-yaml-analyzer.ts:1801)
json array item : <array>[<index>]   (real-json-analyzer.ts arrayItemName)
```

No line of the file says `item_0`; the line holds the item's value. These are verified by
**position** (the recorded site line), and the rule is recorded as
`synthetic-array-item` so a reader can see how many verdicts rest on it: **1,760 of 18,514**
on consul. Every other `contains` row is verified against the actual declaration text.

---

## 5. FALSIFICATION — the verifier is proven able to fail

`--seed-wrong N` plants N bindings that are **provably** wrong: the replacement target's
name does not appear on the row's line at all. (The first seeder accepted any other symbol in
the same file and planted only 32 catches for 37 seeds — because a table header line
`| Mode | Type | Values |` genuinely declares the column `Mode`, so those seeds were correct
bindings, not defects. The verifier was right to pass them.)

| corpus | seeded | caught | pristine WRONG |
|---|---:|---:|---:|
| chartjs | 25 | **25** | 0 (+1 file-target) |
| chartjs | 40 | **40** | 0 |
| socket.io | 25 | **25** | 4 |
| consul | 40 | **40** | 0 (+8 file-target) |

Three bugs the falsifier caught **in the verifier itself**, all fixed:

1. **A seeder that planted correct bindings** (above) — a falsifier that cannot fail is not
   evidence, and neither is one that fails for the wrong reason.
2. **Circular strictness.** The first version chose its check mode by comparing
   `line_number` to the target's declaration line — but a mutant *replaces the target*, which
   moves that line, which flipped a strict declaration check into a lax site check and let
   3 of 40 planted defects through. The mode is now a static function of
   (relationship type, language), which no re-point can change.
3. **A site window that stopped at the first commented-out list entry.** `# - go-test-arm64`
   sits at the site's own indent and read as a sibling key, truncating a 23-item `needs:`
   list to 11 and reporting 13 correct rows as WRONG. Comments are now skipped; a
   non-dash sibling key at the site's indent still ends the block.

Two more, found while reading the first 2,054-row WRONG result before it could be reported:
json flow-style keys (`"github": { "silent": true }`) and yaml flow mappings
(`- { goos: "linux", goarch: "386" }`) and yaml aliases (`- *check-scan-results`) were all
false positives — every one of those rows is correct in the store.

**The 2,054 → 0 path is the important part of this section.** A verifier that reports 2,054
wrong rows is not evidence either; each number had to be traced to a rule and that rule
traced to the analyzer that writes the name.

---

## 6. WHAT I DID NOT VERIFY

- **Non-document `uses`/`calls` edges in the data-lang store** (json `uses` 150 verified,
  but yaml `calls` 38 and yaml `imports` 290 are unresolved, so nothing to check).
- **`contains` rows whose source language is unhandled** — 0 encountered; the rule exists and
  would report `unhandled-language` rather than pass them.
- **Code languages.** Out of scope this round; the harness generalises (the rule is a
  per-language declaration matcher) but each language needs its own declaration syntax
  measured before its verdicts mean anything.
- **The one `unverifiable`**: a single consul `contains` row with a NULL source symbol.
- **Whether the store is self-consistent across a reindex.** I measured three stores built by
  the current binary; I did not measure how these counts move between binary versions.

---

## 7. REPRODUCE

```
# stores (all under the workspace; never /tmp)
BB_DATA_DIR=$PWD/.tmp-md-lane/bb-data  ./bin/bb index .tmp-md-lane/corpus  --force   # chartjs
BB_DATA_DIR=$PWD/.tmp-md-lane/bb-data2 ./bin/bb index .tmp-md-lane/corpus2           # socket.io
BB_DATA_DIR=$PWD/.tmp-md-lane/bb-data3 ./bin/bb index .tmp-md-lane/corpus3           # consul

python3 src/ast/markdown-resolved-edge-verify.py \
  --db <store>/projects/<id>/brain.db --root <corpus dir>

# falsifier: plant provably-wrong bindings in a COPY and assert they are caught
python3 src/ast/markdown-resolved-edge-verify.py \
  --db <store>/projects/<id>/brain.db --root <corpus dir> --seed-wrong 40
```

`--json` emits the full result including per-rule census and every wrong row.
