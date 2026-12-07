# Markdown lane — verified on a real external corpus (chartjs)

The lane's resolver was measured on this repo's own store in round 1. This round measures
it on an **external corpus**: `chartjs` (143 tracked `.md` files, 527 md→md links, `../`
relative paths up to depth 11, docs-site slugified anchors). Indexed in an isolated store,
never the main one.

Corpus copy: `.tmp-md-lane/corpus` (gitignored). Isolated store:
`BB_DATA_DIR=.tmp-md-lane/bb-data`. Main `~/.bb` store never opened for writing.

## Population

| | count |
|---|---:|
| markdown files | 143 |
| referential edges (`uses` + `references`) | 673 |
| bound before | 47 |
| declared external | 140 |
| unresolved before | **486** |

## Defect 1 — CONFIRMED, and worse than a fixture artifact

**The analyzer published every file identity under a wrong root.** The `.git` walk in
`markdownRepoRootOf` climbs past the indexed project when that project has no `.git` of
its own, so `docs/charts/line.md` published `.tmp-md-lane/corpus/docs/charts/line.md`.
The store's `relative_path` is `docs/charts/line.md`, so **the two ends of every
file-level edge spelled different strings and none could bind**.

- 432 of 486 emitted targets carried the `.tmp-md-lane/corpus/` prefix.
- 402 of 486 would bind once the prefix is dropped — i.e. the analyzer was *right about
  which file the link means* and wrong only about the root it measured from.

**Fix (MD-G7):** prefer `context.projectRoot` (already populated in production by
`pool-worker.ts`) over the `.git` walk; keep the walk as fallback so probes/fixtures are
unchanged. This is the same convention the yaml lane uses for `projectRelativePath`.

## Defect 2 — arm-H was never the problem (lead's question answered)

Asked: are there `#anchor` links whose heading exists but is spelled differently
(slugified `my-heading` vs `My Heading`)? **Yes, and they resolve.** chartjs writes 265
same-document anchors; 46 are in paragraphs/headings and **46/46 bind**, with **0
violations** (target is a `type` in the edge's own file, name matches exactly).

They appeared "already bound" in the census only because the store's
`r2-bare-name-same-file` arm reaches them first. With that arm's bindings withdrawn,
my arm-H binds **46/46** on the same real data — so arm-H is real coverage, not a
duplicate of another arm's work.

## Defect 3 — NEW, found and NOT fixed (out of scope)

**Table-cell links are structurally dropped.** `pipe_table_cell` is an opaque leaf with
**zero children** in the block grammar — its text is raw, and the engine's
`extractMarkdownInlineBlocks` never sees an `inline` node inside it. The analyzer's
`pipe_table` branch builds table/column symbols but the DFS `continue`s before descending,
so no cell's links are ever walked.

Measured on chartjs:

| | count |
|---|---:|
| table cells | 2,883 |
| cells containing a markdown link `](` | **387** |
| …of which same-document anchors `](#` | **211** |
| files affected | 30 |

`docs/axes/radial/linear.md` writes 27 links (23 in option tables) and published 4.
Fixing this requires pre-parsing cell text in `engine.ts`, which is **outside this lane's
write scope** and currently carries another lane's uncommitted work. Reported, not patched.
A dead in-analyzer walk was written, measured to bind nothing, and **reverted** rather than
shipped as cosmetic.

## Before / after on the real corpus

| | before | after |
|---|---:|---:|
| bound | **47 / 673** | **449 / 673** |
| arm P | 0 | 402 |
| arm H | 0 (masked by r2) | 46 when the population is exposed |
| unbound with no reason | — | 0 |

Residual 184 → **84** correctly-unresolved, classified:

| class | n | why it must not bind |
|---|---:|---|
| build-generated TypeDoc output (`docs/api/`) | 16 | 0 tracked files; generated at docs build |
| extensionless docs-site routes (`./usage`) | 17 | a route, not a path; `.md` is a site convention |
| genuinely absent path | 51 | nothing in the project declares it |

## Falsification (on the real corpus, not fixtures)

Gate green on the real store (673 rows), then mutations reverted one at a time:

| mutant | changed | caught by |
|---|---:|---|
| A — withdraw every arm-P binding | 402 rows | `4-every-unbound-row-explains-itself`, `5-arm-P-not-vacuous` |
| B — re-point arm-P at a **different** document symbol | 402 rows | `1-file-identity` |
| C — re-point arm-H at a heading **in another file** | 0 rows | **N/A on this corpus** (no bound arm-H rows to mutate) |

C is reported **N/A**, not "caught" — a mutation that changes zero rows measures nothing.
It is caught on the store where arm-H bindings exist (round 1: 3/3).

## Also fixed: two vacuity bugs in the gate itself

- Assertion 5 compared each arm against a **constant from one corpus** (221/56). On chartjs
  it went red because chartjs has no *unbound* anchors — a corpus property, not a defect.
  It now compares against the **candidacy the store itself reports**: unresolved rows that
  name a file identity, and unresolved `references` rows whose own file declares the
  heading. That travels to any corpus.
- The falsifier returned GREEN when its scratch copy held **zero** rows (the main store is
  currently empty), i.e. four vacuous arms in the making. It now refuses an empty
  population by name, and reports `changed` row counts + `N/A` per mutant.

## Refusals

- 16 `docs/api/*` links: build-generated, not in the source tree. Not bound.
- 17 extensionless/slug routes (`./usage` → `usage.md`): binding these means encoding the
  docs site's routing convention, not reading a fact. Not bound.
- 51 absent paths, 3 self-links, 2 same-named-heading-in-another-file coincidences.
- **Table-cell links (387)**: real defect, out of scope (`engine.ts`). Reported.

## Reproduce

```
mkdir -p .tmp-md-lane && cp -r <corpus-md> .tmp-md-lane/corpus
BB_DATA_DIR=$PWD/.tmp-md-lane/bb-data ./bin/bb index .tmp-md-lane/corpus
npx tsx src/ast/markdown-structural-referent-gate.ts        --db <isolated store>
npx tsx src/ast/markdown-structural-referent-gate.ts --falsify --db <isolated store>
```
