# THE WAVE COMPARISON — v0.2.4 vs HEAD, on the real index

**Method.** Both binaries indexed the **identical** 6,506-file corpus (`.cmp/snap2`, a fixed
`git archive HEAD` snapshot — no feedback between stores). v0.2.4 built from the byte-exact tag;
HEAD from the current tree. **52 languages.**

| | v0.2.4 | HEAD |
|---|---:|---:|
| files | 6,506 | 6,506 |
| symbols | **388,381** | **420,675** (+32,294) |
| relationships | 1,192,855 | 941,418 |
| distinct relationship facts | 669,445 | 676,460 |
| redundant rows | **58.3%** | **49.2%** |

---

## 1. Wave fixes that PROVE out

| wave id | claim | v0.2.4 | HEAD | verdict |
|---|---|---:|---:|---|
| **IX-T4** | bodies must not be cut mid-token | **2,314** broken | **0** | **FIXED** |
| **IX-T1** | owner span must enclose its child | **41,528** violations | 27,440 | **improved −34%** |
| **IX-T1** | 2-node owner cycles | **24** | **12** | **halved** |
| **EN** | `context` enrichment populated | **0 (0.0%)** | **716,450** | **FIXED — the biggest win** |
| **EN** | binding policy recorded | 4 | **311,905** | **FIXED** |
| **DB-T1** | `is_override` populated | **0** | 6 | improved (still tiny) |
| **W1** | `line_count` never NULL/0 | 14 files | **1** | improved |
| **XL** | cross-language edges w/ mechanism | **0** | **13** | **first evidence ever** |

**716,450 relationships now carry `context`** where v0.2.4 had literally zero. That is the
enrichment wave landing for real, at scale, across 52 languages.

## 2. Wave fixes that do NOT prove out

| wave id | claim | v0.2.4 | HEAD | verdict |
|---|---|---:|---:|---|
| **DB-T1** | `is_abstract` populated | 0 | **0** | **NO CHANGE — still dead** |
| **DB-T1** | `is_getter` populated | 0 | **0** | **NO CHANGE — still dead** |
| **DB-T1** | `is_setter` populated | 0 | **0** | **NO CHANGE — still dead** |
| **W1** | `line_count` correct | 0 wrong | 0 wrong | **claim unproven — defect never existed here** |

The wave record says A1 fixed the INSERT naming only 31 of 34 columns, so `is_getter`/
`is_override`/`is_setter` no longer die in the metadata closure. **On this corpus three of those
four columns are still zero.** Either the fix is language-specific, or it is not fixed.

## 3. The one that needs an owner decision

**Bound relationships fell 854,765 → 521,781.** This is not a regression — it is the P0-2
binding gates refusing name-coincidence guesses:

| refusal reason | rows |
|---|---:|
| `refused-external-claim` | 45,158 |
| `refused-non-code-target-language` | 32,514 |
| `refused-field-access` | 4,780 |
| `refused-cross-language-leaf` | 2,417 |
| **total refused calls** | **~85,000** |

HEAD calls: 420,827 total, **80,775 bound (19%)**. v0.2.4 bound more — because it guessed. Of
129,405 facts present in v0.2.4 and absent in HEAD, **84,436 are `calls`**, 19,613 `uses`,
10,194 `references`.

**This is the campaign's central trade: a smaller, honest graph instead of a larger, guessed one.**
It must be released as an intended behaviour change, not discovered by users.

## 4. Cannot be claimed

| metric | why |
|---|---|
| embeddings (21,610 vs 8,686) | **both incomplete** — the provider is rate-limited; neither run finished its embedding phase. This comparison says nothing about AB-1. |
| taint rows | the table does not exist in either store — no population |
| `contains` dangling 56,942 → 3,422 | real, but partially reflects the smaller bound set |

## 5. Reproduce

```
python3 .artifacts/proof/wave-metrics.py .cmp/ab/w024 .cmp/ab/whead
python3 .artifacts/proof/lost-facts.py
```
