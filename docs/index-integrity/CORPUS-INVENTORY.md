# CORPUS INVENTORY — what every lane may measure against

Two corpus roots, both gitignored (`.gitignore:161 /.corpus*/`). Clone more with
`git clone --depth 1 --single-branch` into `.corpus2/`; keep free disk above ~8 GB
(the box ran at 95% before this wave).

## `.corpus/` — 24 repos, cloned before this wave

JS/TS/Go dominated: `prettier` `webpack` `react` `three` `express` `lodash` `underscore`
`jquery` `axios` `vue` `bootstrap` `chartjs` `socket.io` `consul` `nomad` `vault`
`sampleapp` `mongoose` `moment`.

**Language coverage was the constraint every lane hit:**
`.java` 1 · `.cs` 0 · `.cpp` 4 · `.c` 0 · `.lua` 0 · `.scala` 0 · `.r` 0 · `.rb` 0.

That is why the c-family, java, and small-languages lanes could only measure on
constructed corpora and had to say so.

## `.corpus2/` — 9 repos, cloned 2026-12-07 for language breadth

| repo | files | dominant languages | can test |
|---|---:|---|---|
| `flask` | 265 | `.py` 83 | packaged python, relative imports |
| `requests` | 157 | `.py` 37 | packaged python |
| `jekyll` | 835 | `.rb` 162 | **ruby** (was 0) |
| `ggplot2` | 1,198 | `.R` 360 | **R** (was 0) |
| `scalatra` | 328 | `.scala` 235, `.java` 2 | **scala** (was 0) |
| `kong` | 2,562 | `.lua` 1,312, `.py` 15, `.go` 4 | **lua** (was 0) |
| `redis` | 1,990 | `.c` 504, `.lua` 20, `.py` 52, `.rb` 9 | **C** (was 0) |
| `Newtonsoft.Json` | 1,205 | `.cs` 951 | **C#** (was 0) |
| `guava` | 3,368 | `.java` 3,254 | **Java** (was 1) |

Measured with `find -name '*.ext' | wc -l`. Sizes are 3–47 MB; the whole set is ~200 MB.

## Rules

- A corpus is not a fixture. A number measured on a corpus is a statement about a
  population AND an instant; a sample is never a population.
- Count separately any unresolved row whose target lies OUTSIDE the indexed tree —
  that is a sampling artifact, not a defect.
- Indexing costs ~5 min per 76 files on this box. Slice corpora for experiments.
- Never index `~/.bb` (the main store) from a lane; use an isolated `BB_DATA_DIR`
  under the workspace (`.tmp-<lane>/bb-data`), never `/tmp`.
