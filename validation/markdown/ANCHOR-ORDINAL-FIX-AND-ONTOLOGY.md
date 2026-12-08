# The anchor-ordinal defect: fix, and the ontology recommendation

Author: Muhammad Ishaq Khan

Two deliverables. **Part 1** is the fix for the one defect the verification pass found, with
its delta. **Part 2** is a single recommendation on the file-target rows, with the
arithmetic. **Part 3** is the widened data-langs surface, including the distinction the lead
asked for: where a SQL (and XML) reference produces **mis-typed rather than mis-bound** rows.

---

## PART 0 — Correcting the assignment's premise, because it changes where the fix goes

The brief said: *"`src/ast/real-markdown-analyzer.ts` is yours ... the ordinal in the anchor
is thrown away."*

**The analyzer does not throw the ordinal away.** Measured before touching anything:

| corpus | references rows | analyzer picked the occurrence the anchor names |
|---|---:|---:|
| chartjs | 46 | **46** |
| socket.io | 138 | **138** |
| consul | 80 | **80** |
| **total** | **264** | **264** |

`real-markdown-analyzer.ts` resolves `#name-1` through its own `anchorOccurrences` map
(line ~449), registers `name` then `name-1` in order, and stamps the row's `line_number`
with **the correct heading's line**. On the socket.io case it recorded `285`. It was right.

The ordinal is thrown away **downstream**, by `r2-bare-name-same-file`, which matches
`target_external` against symbol names and takes the first hit — it never reads
`line_number`. So the fix belongs in the resolver that can see the contradiction, not in the
analyzer, which has no defect. **I did not change `real-markdown-analyzer.ts`.** Changing the
analyzer could not have fixed this and would have masked it.

### The defect restated, from the store

```
line_number  285   <- what the analyzer recorded (the heading the anchor names)
target        110  <- what r2 bound (a DIFFERENT heading with the same text)
```

The row contradicts itself, and it carries its own proof.

---

## PART 1 — THE FIX (occurrence arm)

`src/ast/markdown-structural-referent.ts`, new `correctedByOccurrence` counter and one
set-based statement. It runs **before** the existing `alreadyBound` skip, because the rows it
repairs are precisely rows another pass already bound.

### The rule, and why it is not a guess

A row is corrected only when **all** hold:

1. `relationship_type = 'references'` — a same-document heading link;
2. `line_number` ≠ the bound symbol's `line_start` (the contradiction);
3. the row's own file declares a `type` symbol **at exactly `line_number`**;
4. that symbol's **name equals the row's `target_external`** — the same name the binding used.

(3)+(4) mean the row's line points at a declaration of the very thing the row says it points
at. The two candidates **share a name**, so this cannot change *which referent* the row is
about — only *which declaration of it*. Nothing is guessed and no name is matched anew. A
row whose at-line symbol has a different name is left alone, because that would be a new
binding decision rather than a correction.

### Delta

| corpus | corrected | before | after |
|---|---:|---|---|
| socket.io | **4** | 134 verified / 4 WRONG | **138 verified / 0 WRONG** |
| chartjs | **0** | clean | clean (no change) |
| consul | **0** | clean | clean (no change) |

```
docs/socket.io-protocol/v5-current.md:285  connection-to-a-namespace-1
   was bound at line 110  ->  now bound at line 285   (name still matches: 0 mismatches)
docs/socket.io-protocol/v5-current.md:329  sending-and-receiving-data-1   162 -> 329
docs/socket.io-protocol/v5-current.md:396  acknowledgement-1              198 -> 396
docs/socket.io-protocol/v5-current.md:442  disconnection-from-a-namespace-1  243 -> 442
```

### The lead's assumption, verified

*"When it carries no ordinal, the first occurrence is correct — verify that assumption; it
may not hold."*

It holds on this population. Of the 264 references rows, **173 carry no ordinal** and every
one binds the first occurrence of its heading, which is what GitHub's unprefixed anchor
names. **0 mismatches with no ordinal, 0 with an ordinal** across three corpora. The ordinal
was the only lossy case, and it is now closed.

### The gate had to be fixed too, and that is a finding

`markdown-structural-referent-gate.ts` assertion 2 required `count(same name, same file) = 1`
— it **failed the four rows the fix had just corrected**. A gate that rejects a correction
because the correction is new is measuring its own age.

Replaced with the stronger positional property the arm actually binds on: the target must be
a `type` symbol in the edge's own file **whose declaration line is the row's `line_number`**.
That rejects a same-named heading at the *wrong line*, which name-uniqueness never examined.
Rows predating the arm keep the old uniqueness rule, separated by `bindingPolicy` rather than
conflated. Gate: **GREEN**, falsifier **3/3 caught** (A, B, C — C now fires, where on
chartjs it was N/A because that corpus has no arm-H bindings).

---

## PART 2 — THE ONTOLOGY RECOMMENDATION

### Recommendation: **(a) keep them as `uses`** — but stop counting them as verified dependencies, and stop letting them into `impact` unlabelled.

Not (b), not (c). The arithmetic:

| corpus | markdown link rows | `externalUri` | `repoRelativePath` | anchors (`references`) | bound to a **module** |
|---|---:|---:|---:|---:|---:|
| chartjs | 673 | 140 | 487 | 46 | **1** |
| socket.io | 1,589 | 1,435 | 11 | 138 | **3** |
| consul | 4,434 | 4,280 | 74 | 80 | **8** |
| **total** | **6,696** | **5,855** | **572** | **264** | **12** |

**12 rows fleet-wide.** That is the entire population the question is about — 0.18% of
markdown link edges. This is a modelling decision about 12 rows, not a backlog.

### The arithmetic against each option

**(c) drop them — rejected on cost/benefit.** Dropping removes 12 correct facts
(`docs/general/options.md` really does link `options.md`) to fix a labelling problem, and it
destroys the only stored record that document A links document B.

**(b) retype as `links_to` — rejected, and this is the load-bearing argument.**

`bb_impact` reads `IMPACT_REL_TYPES = ["calls", "instantiates", "extends", "implements"]`
(`src/lsp/impact.ts:500`). **`uses` is not in it.** So today these 12 edges are already
invisible to impact's default walk — a doc link does *not* currently surface its target as a
dependent. Retyping to `links_to` would:
- make them invisible to a *third* thing (they already are to impact), and
- require every consumer to learn a new relation for 12 rows, and
- `bb_impact`/`bb_graph` accept `relationshipTypes` overrides, so a caller wanting them can
  already ask for `uses` today.

A new relation buys no new capability and costs a vocabulary migration.

**(a) keep as `uses` — chosen.** A document link *is* dependency evidence: A's content is
wrong if B disappears. That is exactly what `uses` means everywhere else in this store. The
two real problems are reporting problems, not relation problems:

1. **The verifier must not count them as line-verified.** A `uses` claim about a whole-file
   target has no declaration line to check, so it is `file-target`, never `OK`. Already done.
2. **The markdown lane should not report `uses` as its resolution rate.** Those 12 rows are
   not evidence that name resolution works — the target is a path, matched by path.

**The trade-off, stated plainly:** with (a) the store keeps a truthful edge and the report
must carry one extra class. With (b) the store gets a cleaner label and every consumer pays
for it, for 12 rows, to fix something `impact` already doesn't read. (a) is right at this
scale; if the file-target population ever reaches the thousands, revisit, because then the
vocabulary cost amortises.

**One concrete recommendation that matters more than the choice:** `bb_impact`'s default set
should be *documented as excluding `uses`* wherever markdown edges are reported, or a reader
will assume "12 bound doc links" means "12 impact edges". They mean 0.

---

## PART 3 — THE WIDENED SURFACE: yaml / json / xml / toml / sql

Four corpora, all indexed by the current binary into isolated stores under `.tmp-md-lane/`.

### Per-corpus tables (receipts: rows touched vs table total)

#### consul — yaml + json + markdown
```
rows in brain_relationship        : 23,682
resolved (target_symbol_id NOT NULL): 18,992
  with a source symbol             : 18,991
  source_symbol_id NULL            :     1
unresolved                         :  4,690   (15 rows with NULL source symbol in table)

type          resolved   verified OK   WRONG  file-tgt  ns-use  unverif
contains         18,514        18,513       0         0       0       1
references          316           316       0         0       0       0
uses                162           154       0         8       0       0
TOTAL            18,992        18,983       0         8       0       1
```

#### sampleapp — sql (441 files) + json + xml + toml + yaml
```
rows in brain_relationship        : 116,637
resolved                           : 116,132
  with a source symbol             : 115,954
  source_symbol_id NULL            :     178
unresolved                         :     505

type          resolved   verified OK   WRONG  file-tgt  ns-use  unverif
contains        108,069       108,068       1         0      27     164
calls             1,902             3       0         0       0   1,899
references        3,858            13       0         0       0   3,845
uses              2,284           116       0         0      15   2,153
exports               3             3       0         0       0       0
imports              15             0       0         0       0      15
overrides             1             0       0         0       0       1
TOTAL           116,132       108,203       1         0      42   8,077
```

**Falsified 40/40** on this store with 0 false positives; **25/25** on each markdown corpus.

### A SECOND defect of the same class, in JSON

The one WRONG row on a clean sampleapp store is **not** a verifier artifact, and it is the
markdown defect again in a different language:

```
test/fixtures/mms_block_claim_vectors.json:129  [contains]
   bound  ->  party_kind declared at line   9   (claim_cases[0].counterparty.party_kind)
   should ->  party_kind declared at line 129   (claim_cases[10].refused_claims[1].party_kind)
```

The file declares `party_kind` **98 times** across array items. `r2-bare-name-same-file` took
the first, exactly as it did for the duplicate headings — the row's own `line_number` says
129 and the target is at 9. **JSON duplicate keys are the same disambiguation problem as
markdown duplicate headings**, and the same fix class applies (prefer the declaration at the
row's own line). I did not fix it in this round: the JSON lane's resolver is not my file, and
the markdown arm I added is scoped to `references`/markdown by design. Recorded for whoever
owns it — this is a measured, reproducible second instance.

### The SQL contract, and the distinction the lead asked for

**SQL has no line for its references at all, and that is the finding.**

| language | type | rows | has `line_number` | verifiable by line |
|---|---|---:|---:|---|
| sql | contains | 7,187 | 7,187 | **yes** (all) |
| sql | references | 3,877 | **0** | no |
| sql | uses | 2,406 | **0** | no |
| sql | calls | 1,928 | **0** | no |
| sql | imports | 15 | **0** | no |

12,114 SQL rows (references + uses + calls + imports) carry **no `line_number`**. The reason
is in what they are: the source is the file's `module` symbol (line 1) and the target is a
**table** — `symbol_type='class'` for 4,935 of them. A SQL file's statement `CREATE TABLE x`
is a module-level fact; there is no per-statement line recorded for a reference.

**This is the mis-typed-vs-mis-bound distinction, in SQL form:**

> A SQL reference names a **TABLE**, not a symbol. The table is a real declaration in a real
> file and the binding is unambiguous — there is one `stripe_revenue_entries` in the project
> and the row names it. So these rows are **not mis-bound**. What is wrong is that a table
> reference is published as `references`, which in every code language means "this symbol
> refers to that declaration", carrying a `line_number` no SQL reference has.

**Where it bites:** these rows are **UNVERIFIABLE, not OK** — and that is the honest verdict,
because a check needs a line. `8,077` of sampleapp's `unverifiable` are exactly this
(`no-line-number`), plus `178` `null-source-symbol`. If they were silently counted as OK, the
store would claim 116,132 verified when 8,077 of them were never checked. **They are not
counted as OK.**

**XML produces the same shape twice:**

1. **Namespace targets** — `xmlns:android=…` declares `android` **once** (line 1) and every
   later `android:name=` uses it. 42 rows. The binding is unambiguous; the line is a *use*.
   Classified `ns-use`, never `OK` and never `WRONG`.
2. **Attribute targets** — `<string name="x">` declares element `string` *and* attribute
   `name`. Both are real; a row claiming `name` is right about the attribute. Handled by the
   attribute rule and verified.

**And one more mis-typed shape, in TOML:** the published name is a **dotted path**
(`api.port`) while the line writes only the leaf (`port = 54321`). The row is correctly
bound; comparing the whole path to the line reported **193 correct rows as WRONG** until the
comparison was moved to the leaf.

### Bugs this round found in the verifier (all fixed, all caught by falsification or by reading the WRONG list)

The pattern from last round repeated, and is worth recording as the cost of the method:

| # | bug | symptom |
|---|---|---|
| 1 | TOML dotted-path compared to the whole line | 193 false WRONG |
| 2 | XML rule returned on the element before reaching the attribute branch (dead code) | 20 false WRONG |
| 3 | JSON `calls` are script *use* sites, not declarations | 3 false WRONG |
| 4 | **Duplicate-name exemption let planted mutants through** | 1/25 chartjs, 5/25 socket.io escapes |
| 5 | **Ordinal check compared the row's `line_number` (always right) instead of the bound symbol** | verifier went *blind*: socket.io dropped 4 → 0 WRONG, hiding the defect it was written for |

**#5 is the one to remember.** I fixed the defect, then wrote a check that compared the
ordinal to the analyzer's own record — which is always correct — so the check passed
vacuously and the real rows disappeared from the report. It was caught only by re-running the
**pristine** store, which must still be RED. That is why both directions are run: a fix is
evidenced by pristine-RED and corrected-GREEN, and either one alone proves nothing.

---

## Falsification summary (both directions)

| corpus | pristine | seeded | caught |
|---|---|---|---|
| chartjs | 0 WRONG (+1 file-target) | 25 | **25** |
| socket.io | **4 WRONG** (+5 unverif) | 25 | **25** |
| socket.io (corrected) | **0 WRONG** | 25 | **25** |
| consul | 0 WRONG (+8 file-target) | 25 | **25** |
| sampleapp (sql/xml/toml/json/yaml) | 0 WRONG (+42 ns-use) | 40 | **40** |

Gate: GREEN on the corrected store; falsifier 3/3 mutants caught.

---

## Files changed

- `src/ast/markdown-structural-referent.ts` — the occurrence arm (`correctedByOccurrence`).
- `src/ast/markdown-structural-referent-gate.ts` — assertion 2 made positional + ordinal-aware.
- `src/ast/markdown-resolved-edge-verify.py` — widened to sql/xml/toml, plus the 5 bug fixes.
- `src/ast/real-markdown-analyzer.ts` — **unchanged**, with reason (Part 0).

## Reproduce

```
BB_DATA_DIR=$PWD/.tmp-md-lane/bb-data2 ./bin/bb index .tmp-md-lane/corpus2   # socket.io
python3 src/ast/markdown-resolved-edge-verify.py --db <store> --root <corpus>            # pristine: 4 WRONG
npx tsx -e '...resolveMarkdownStructuralReferents(db, pid)'                             # apply fix
python3 src/ast/markdown-resolved-edge-verify.py --db <corrected> --root <corpus>       # 0 WRONG
npx tsx src/ast/markdown-structural-referent-gate.ts --db <corrected>                   # GREEN
```
