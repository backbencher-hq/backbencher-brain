# HTML / CSS / SCSS association bridges — audit (2026-12-28, js-wave3)

**Question:** the stack clusters (`nextjs-fullstack`) name html/css/scss as cluster languages, but
the two-plane bridge extractor (`src/ast/bridge-extract.ts`) had **no arm** for them — an html file
emitted zero bridge facts and cluster coverage reported html/css/scss as languages without facts.

## Measured before (probe `.tmp-report/htmlprobe.mts`, a 3-file html/css/scss project)

- `index.html` (`<link rel=stylesheet href=./style.css>`, `<script src=./app.js>`) → **0** bridge facts
- `style.css` (`@import "./reset.css"`) → **0** bridge facts
- `main.scss` (`@use "./mixins"`, `@import "theme"`) → **0** bridge facts
- `brain_bridge_link` after indexing: **0** links

## Fix (commit e36f98261)

- `extractHtmlResourceFacts` — `<link rel=stylesheet|preload|modulepreload|icon|manifest href>`,
  `<script src>`, `<img src>` name a project file → one `import-path`/`imports` fact (HTML → file).
  Only in-project paths are emitted: a scheme (`https:`, `//`, `mailto:`), an absolute root (`/x`),
  or a non-asset extension is skipped (wrong-claim control probe `.tmp-report/htmlprobe2.mts`
  returned only `./app.js` for a document with two CDN URLs and an `/abs.png`).
- `extractStylesheetImportFacts` — CSS/SCSS `@import`/`@use` string literals → `import-path` facts
  (stylesheet → stylesheet).
- `stringLiterals` learns the CSS `string_value` node (only that grammar spells a quoted string so).
- `inferLanguageFromFile` maps `html/htm/css/scss/sass/vue/svelte` so the self-pairing import-path
  fact infers its target family and the link forms across families.
- Rust/C#/Py/TS arms untouched.

## Measured after

- facts: 5 — `index.html -> ./style.css`, `index.html -> ./app.js`, `style.css -> ./reset.css`,
  `main.scss -> ./mixins`, `main.scss -> theme`; links: **2** (`html -> css`, `html -> javascript`).
- cluster coverage (html+css+scss+js project): `nextjs-fullstack` reports
  `coveredLanguages: ["html","css","scss"]` (was all three missing).
- gates: bridge-contract 33/33, bridge-langs 54/54, bridges fixture 12/12, JS/html/css/scss fixtures
  all pass, tsc 0.

## Vue/Svelte SFC carriers (same extractor, added)

A `.vue`/`.svelte` file uses the SAME `element` / `script_element` / `style_element` nodes as html
for its `<script src>`, `<style src>` and `<img src>` carriers, so `extractHtmlResourceFacts` serves
all three languages (sourceLanguage set to the caller's language). Measured:
`App.vue` with `<script src="./logic.js">`, `<style src="./theme.css">`, `<img src="./a.png">` →
three `import-path` facts (`./logic.js`, `./theme.css`, `./a.png`); same for `App.svelte`.
Inline `<script setup>` / `<style>` bodies stay raw_text and are NOT re-parsed by this extractor —
the analyzer's embedded-polyglot path still covers their internal imports.

## Still open / limits

- Inline `<script setup>` / `<style scoped>` bodies are raw_text in the vue/svelte grammars, so their
  imports remain the embedded-polyglot path (not re-parsed by `extractBridgeFacts`); the analyzer's
  own dependency edges still cover them.
- ~~HTML `<link rel=preload as=font>` and `<source srcset>` are not emitted~~ — **FIXED** (wave-3,
  `4dc21ea34`): the carrier expansion covers `srcset` on `<img>`/`<source>`, `poster`, and
  `<object data>`, and `preload` is in `RESOURCE_RELS`. Re-verified 2027-01-01 (probe
  `.tmp-wave5/htmlprobe.mts`): `<link rel=preload as=font href=./f.woff2>`, `<link rel=stylesheet>`,
  `<source srcset=./s1.webp 1x, ./s2.webp 2x>` and `<img src=./i.png>` emit facts for `./f.woff2`,
  `./a.css`, `./s1.webp`, `./s2.webp`, `./i.png`.
- The two-plane link layer pairs only DIFFERENT families, so a css `@import "./reset.css"` stays a
  fact without a link (same family) — that is the shared pairing rule, not a gap.

## Measured observation for the shared normalize (not changed here)

`fetch('https://external.example.com/api/ext')` emits request `/api/ext`, which pairs with a local
`@app.route('/api/ext')` in a 2-file probe (probe `.tmp-report/htmlprobe.mts` / `htmlb.mts`). The
legacy pass does this deliberately — `normalizeRoutePath` strips the host ("The host is not part of
the contract") — and every lane's route facts use the same normaliser.

IMPORTANT NUANCE (measured in the routes fixture): `validation/cross-language-fixtures/routes/client.ts`
PINS `fetch('http://localhost:5000/api/a')` → `get_a` (verify.mts case 31), so the host-strip is the
intended contract for a LOCAL server. The residual wrong-claim risk is only a NON-local host
(`external.example.com`) pairing with a local route. A narrow safe fix would strip the host only
when it is localhost/127.0.0.1/::1 and keep (or refuse) a foreign host; that changes the shared
normaliser for every lane, so it is a contract decision recorded here rather than changed by the
JS/XL wave.
