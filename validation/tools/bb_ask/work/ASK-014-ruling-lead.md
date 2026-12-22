## Lead's independent verification of ASK-014's proposal (2026-12-11, round 2)

Corpus: bettercap (reachable). SampleApp's counts are ask-lead's, cited not re-run.

### 1 · The row's own justification was stale — ask-lead was right to correct it
Original argument: "data kinds are 63% of the vector space". Against the SHIPPED
code-language filter that is no longer true. Measured in the embedding space scoped
to the configured model (`nvidia/nemotron-3.5-embed-8b`, 4096):

  code pool (shipped language filter) : 1,662
  of which proposed-KEEP              : 1,108
  of which proposed-DROP              :   554  (property 321 · struct 131 · variable 60 · constant 42)

So the drop is 33% of the code pool, not 63% of everything. The benefit ask-lead
names — cap reach 26.2% -> 60.4% — is the honest reason, and it survives scrutiny.

### 2 · BUT THE PROPOSED KIND LIST IS WRONG: it drops `struct`
The list is `function, method, class, constructor, module, interface, type, enum`.
It omits `struct`, `trait`, `record`, `macro` — all behaviour-carrying kinds.

Measured on bettercap's code pool: **131 `struct` symbols** would be dropped,
and they are real product types, not data:

  httpPackage       js/http.go
  httpResponse      js/http.go
  AnyProxy          modules/any_proxy/any_proxy.go
  JSSessionRequest  modules/api_rest/api_rest.go
  RestAPI           modules/api_rest/api_rest.go

bettercap is 96.2% Go, which is exactly the corpus where `struct` IS the behaviour
carrier. A filter tuned on SampleApp (Dart-heavy) would silently degrade bb_ask on
every Go/Rust/C project — the same class of defect as ASK-013 itself: a filter that
looks principled and removes the thing you wanted.

### 3 · Corrected numbers
  proposed keep  1,108 / 1,662 = 66.7%,   cap reach at 20,000: ask-lead's 60.4% logic holds for its own pool
  corrected keep 1,239 / 1,662 = 74.6%,   131 more behaviour symbols retained

### 4 · The scope hazard nobody flagged
`class` in the embedding space is overwhelmingly NOT code: measured 6,671 `class`
rows of which yaml 2,705 · scss 2,006 · css 1,016 · xml 483 · json 461 — because CSS
and YAML classes are indexed as `class`. Those are already excluded by the shipped
LANGUAGE filter, so keeping `class` in the KIND filter is harmless today. It is
harmless ONLY because the language filter runs first: the two predicates are
load-bearing together and that must be stated in the code, or a future edit that
drops the language filter resurrects 6k style-sheet symbols as "behaviour".

### VERDICT
Take the query-side kind filter — ask-lead's recommendation is right on mechanism
(reversible, no re-index, doubles cap reach) — but with the kind list CORRECTED to
include `struct`/`trait`/`record`/`macro`, and with the language-filter dependency
documented at the call site.

---

## Ruling (Lead, 2026-12-11 round 2)

**APPROVED FOR IMPLEMENTATION — with the kind list corrected.**

Conditions attached to the implementation:
1. The kind list MUST include `struct`, `trait`, `record`, `macro`. The proposed
   eight kinds would drop 131 real behavioural types on a Go corpus.
2. The language-filter dependency MUST be commented at the call site: `class` is
   only safe to keep because the shipped LANGUAGE filter has already removed the
   6,671 CSS/SCSS/YAML/XML/JSON `class` rows. The two predicates are load-bearing
   together; an edit that drops the language filter must not silently keep the
   kind filter.
3. The answer MUST DECLARE the filter's effect — pool size and retained count
   visible, so a reader can tell a filtered ranking from an unfiltered one.
4. Shown RED on a planted mutant before GREEN (the campaign's standing rule).

Reason it is safe to ship: it removes only non-behaviour symbols, it is
query-side so it needs no re-index and is revertible in one line, and it more than
doubles the fraction of the intended pool the 20,000-row cap can reach.

---

## AMENDMENT 1 — the corrected list must not be a new transcription

While writing the correction above I found `src/lsp/signature.ts:51` already declares
`CALLABLE_TYPES` = `function, method, constructor, procedure, subroutine, getter, setter`,
and `src/lsp/type_inference_surface.ts:488` mirrors it as `CALLABLE_SYMBOL_TYPES`.

Hand-writing a THIRD kind list would be ANLZ-001's defect shape exactly — "the limit
rules were transcribed three times with nothing forcing them to agree" — and today I
had to fix the same class of drift in the docs generator, where a hand-written literal
mode list kept advertising four retired modes (`b60278ac9`).

**So the implementation must DERIVE, not transcribe.** The behaviour kinds are:

  CALLABLE_TYPES  (imported, not copied)
  ∪ { class, struct, trait, record, macro, module, interface, type, enum }

`class` must be in the set because CSS/YAML classes are indexed as `class` and are
excluded only by the language filter that runs alongside; the derivation must be
commented to say so.

Final measured effect on bettercap's code pool (1,662 rows):
  proposed list keeps 1,108  (drops struct 131 + property 321 + variable 60 + constant 42)
  corrected set keeps 1,239  (drops only property 321 + variable 60 + constant 42)
