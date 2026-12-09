// C++ Intelligence Engine — Author: Muhammad Ishaq Khan  What this file is: the pure-AST analyzer for C++ (cc/cpp/cxx/c++/hpp/hxx/ipp/inl/cu, routed by
// src/ast/language-detection.ts); it produces the symbols and relationships the graph engine stores,
// and string logic runs only on AST-extracted values, never as a regex on source.
// Relationship types covered (ten, no exclusions): calls, uses, contains, imports, references, exports,
// extends, implements, overrides, instantiates — per-type rulings and emission sites in
// script/m14/spec/cpp-completeness.json (`coverage._emissionSites`) and docs/analyzers/cpp.md.
// Where its scripts and validations live: script/m14/spec/cpp-completeness.json · fixtures
// validation/m14/fixtures/cpp/** (`bun run script/m14/run-fixtures.ts --lang cpp`) · CPP-STATE.md +
// CPP-RESIDUAL.md under validation/m14/verification/ · proposals validation/m14/proposals/cpp-*.md.
// CO-EDIT WHEN THIS FILE CHANGES (the list everybody skips): docs/analyzers/cpp.md · the spec
// JSON · validation/m14/fixtures/cpp/** · script/m14/differential.ts (`deriveCppEdges` — the TRUTH side; an
// emission the oracle does not derive lands as MISSING/UNEXPLAINED) · script/m14/completeness-inventory.ts
// (`cpp` LANG_CONFIG) · src/ast/language-detection.ts · src/ast/engine.ts.
// THE `.h` BOUNDARY: `detectLanguageFromPath` maps `.h` -> `c` by SPELLING and disambiguates by CONTENT at
// language-detection.ts:402; production uses that, but the M14 gate's discovery admits by extension set only,
// so 3,095 cpp-routed headers (87,181 `#define`s, 83% of this lane's `calls` residual) sit outside its
// measured population. Proposed in validation/m14/proposals/cpp-h-routing.md — do NOT fix it here, and do
// NOT touch `T(x)` (a class-type functional construction IS a `calls` edge: cpp/call-target-name-surface-924).
// Grammar: tree-sitter-cpp, a vendored local fork of 0.23.4 (wasm/tree-sitter-cpp.wasm), byte-pinned in
// validation/m14/grammar-pins.json; wired in engine.ts getAnalyzer -> RealCppAnalyzer.

/**
 * CITATION vocabulary — a COPY of `ISO_CPP_STDLIB` from `script/m14/citations.ts` (id `iso-cpp-stdlib`,
 * source ISO/IEC 14882, Lead-committed from this lane's whole-population namespace census `69af5a208`).
 * Analyzers must not import `script/`, so the lane copies the list and a change there must land here;
 * the lane's `cpp-citation-verify.ts` asserts the two lists are IDENTICAL (so the copy cannot drift).
 *
 * CONTRACT: the lane may cite ONLY these exact symbols, and only when its own SOURCE spelling has root
 * `std` (`std::move`, `std::string`, `std::forward<T>`); a listed symbol reached through another root
 * cannot be claimed here. The arbiter verifies the declared root against the committed vocabulary and
 * counts a match as `extOK` / `verifiedBy: "namespace"` — NEVER a resolution; an unlisted claimed root
 * would REFUTE (extFAIL), which is why the vocabulary test is the analyzer-side guard. `absl`/`json`/
 * `testing` are deliberately NOT admitted (vendoring caveat, Lead ruling ).
 */
const CPP_CITATION_STDLIB_ROOTS: ReadonlySet<string> = new Set([
  "move", "string", "max", "infinity", "min", "quiet_NaN", "make_pair", "isnan", "signaling_NaN",
  "swap", "make_tuple", "sort", "to_string", "forward", "make_shared", "make_unique", "size_t",
  "vector", "map", "unordered_map", "set", "pair", "tuple", "optional", "variant", "function",
  "shared_ptr", "unique_ptr", "string_view", "numeric_limits", "find", "begin", "end", "size",
  "copy", "fill", "count", "abs", "fabs", "sqrt", "pow", "floor", "ceil", "round", "log", "exp",
])

/**
 * THE ISO C LIBRARY VOCABULARY — the SAME COMMITTED LIST the C lane cites (`iso-c-stdlib` in
 * `script/m14/citations.ts`), and the reason C++ needs its own claim for it.
 *
 * C++ SOURCE DOES NOT QUALIFY THE C LIBRARY. `memcpy`, `malloc`, `free`, `assert`, `strlen` are called
 * unqualified in real C++ (they are in scope through the C headers and `::` is usually omitted), so the
 * `std`-rooted claim below cannot reach them by construction — its contract is “the source spelling's
 * ROOT must be `std`”. Measured on a 333-file stride through the production analyzer: of 42,923
 * `calls`, **510 name an ISO C library symbol** (`memcpy` 133 · `assert` 126 · `strlen` 49 · `free` 38 ·
 * `memset` 35 · `memcmp` 22 · `strcmp` 19 · `memmove` 13 · `va_end` 10 · `malloc` 6), i.e. ~1.2% of
 * calls — and every one of them was counted UNRESOLVED while the C lane claims the identical rows as
 * `extOK` with the identical vocabulary.
 *
 * CONTRACT, unchanged from the C lane: cite ONLY a listed symbol, cite EXACTLY it (a single-element
 * `languageNamespace`), and only for a spelling that names the C library rather than some other scope.
 * A THIRD-PARTY scope is refused (`foo::malloc` names someone else's function, not the C library's),
 * while the `std` scope is ADMITTED because that is where ISO C++ puts the same function — see
 * `cppIsoCLibraryCite`. `strict-absent` keeps the name model's answer wherever the run declares the
 * name itself — a project that defines `free` wins, the discipline that stopped the `std::move` claim
 * displacing duckdb's own `move`.
 */
const CPP_CITATION_ISO_C_ROOTS: ReadonlySet<string> = new Set([
  "printf", "fprintf", "sprintf", "snprintf", "vprintf", "puts", "putchar", "fputs", "fputc",
  "getchar", "fgets", "fread", "fwrite", "fopen", "fclose", "fflush", "fseek", "ftell",
  "fgetc", "scanf", "sscanf", "malloc", "calloc", "realloc", "free", "exit", "abort",
  "atexit", "getenv", "setenv", "system", "strlen", "strcmp", "strncmp", "strcpy", "strncpy",
  "strcat", "strncat", "strchr", "strrchr", "strstr", "strdup", "memcpy", "memmove", "memset",
  "memcmp", "memchr", "atoi", "atol", "atoll", "strtol", "strtoul", "strtoll", "strtod",
  "strtof", "abs", "labs", "qsort", "bsearch", "pow", "sqrt", "fabs", "floor",
  "ceil", "round", "trunc", "fmod", "sin", "cos", "tan", "log", "log10",
  "exp", "ldiv", "div", "assert", "errno", "FILE", "NULL", "size_t", "ssize_t",
  "ptrdiff_t", "int8_t", "int16_t", "int32_t", "int64_t", "uint8_t", "uint16_t", "uint32_t", "uint64_t",
  "intptr_t", "uintptr_t", "stdin", "stdout", "stderr", "va_list", "va_start", "va_end", "va_arg",
  "offsetof", "bool", "true", "false", "stdbool", "intmax_t", "uintmax_t", "wchar_t", "char16_t",
  "char32_t", "time_t", "clock_t", "div_t", "ldiv_t",
])

/**
 * A committed ISO C library name reached WITHOUT a project scope, or {}.
 *
 * TWO SPELLINGS NAME THE SAME C LIBRARY, and the contract has to admit both:
 *
 *   1. UNQUALIFIED (`printf`, `strncpy`) — in scope through a C header. This was the only admitted
 *      form before the `std::` arm, and it stays the common one in C++ source.
 *   2. `std::`-ROOTED (`std::printf`, `::std::printf`) — the SAME function, reached through the C++
 *      header `<cstdio>`/`<cstring>`/`<cstdlib>`, which is exactly where ISO C reserves those names
 *      in C++. The committed vocabulary `iso-c-stdlib` is the authority for the LEAF; `std` is not a
 *      third-party namespace that could rename it, so the leaf is still the standard library's own.
 *
 * THE OLD GUARD REFUSED BOTH NON-UNQUALIFIED FORMS. `if (t.includes("::")) return {}` was written to
 * stop `foo::malloc` — a project scope's own `malloc` is not ISO C's — but `::` is not a reliable
 * proxy for "some other scope": it also rejects the ONE namespace that HOLDS the C library. Measured
 * on the admitted corpus: 4 C++ translation units carrying NO ISO C call at all, so the corpus prices
 * this at 0 rows — the lane's own fixture population is where it bites, and there all 3
 * `std::`-qualified ISO C call sites (`std::strncpy`, `std::snprintf`, `std::printf`) published NO
 * claim while the identical unqualified row reads `extOK`. The scale is small and stated as small:
 * this is a CORRECTNESS gap in the claim's contract, not a recall win.
 *
 * WHAT STILL REFUSES, and this is the safety half of the contract:
 *   · any OTHER scope (`foo::malloc`, `mylib::free`) — a scope's `malloc` may be someone else's;
 *   · a DEEPER path under `std` (`std::foo::printf`) — ISO C's printf is a direct member of `std`;
 *   · a leaf outside the committed vocabulary;
 *   · a name the run itself declares — carried by `strict-absent` below, not by this test, so a
 *     project that defines `printf` keeps the name model's answer.
 */
function cppIsoCLibraryCite(qualified: string, leaf: string): Record<string, unknown> {
  if (process.env.BB_CPP_CITATION === "0") return {}
  if (leaf === "" || !CPP_CITATION_ISO_C_ROOTS.has(leaf)) return {}
  const t = String(qualified ?? "").trim()
  // `::std::printf` and `std::printf` are the same scope spelled with/without the global qualifier.
  const unqual = t.startsWith("::") ? t.slice(2) : t
  if (unqual === leaf) return { languageNamespace: [leaf], languageNamespacePolicy: "strict-absent" }
  // A `std`-ROOTED spelling whose remainder IS the leaf, and nothing deeper.
  const STD = "std::"
  if (unqual.startsWith(STD) && unqual.length > STD.length && unqual.slice(STD.length).trim() === leaf) {
    return { languageNamespace: [leaf], languageNamespacePolicy: "strict-absent" }
  }
  return {}
}

/** `metadata.languageNamespace` for a call this lane may CITE, or {} — see the block above.
 *
 *  SHIPPED 2026-11-16 — the claim is ON by default. It was flag-gated while the §18.27 narrowing
 *  contract was being measured (a citation may not DISPLACE a name-model answer); that contract is
 *  now carried by `languageNamespacePolicy: "strict-absent"` and the arbiter honours it, so the
 *  claim is safe to emit unasked. Measured before the flip: on the 2-repo corpus 782 rows verify as
 *  `extOK` with 0 refuted, and the whole-population four-bucket partition prices the vocabulary
 *  bucket at 7,962 rows. `BB_CPP_CITATION=0` is the KILL-SWITCH, kept so the pre-claim output stays
 *  reproducible in one environment variable; the citation verifier exercises both arms. */
function cppCitationFacts(qualified: string, leaf: string): Record<string, unknown> {
  if (process.env.BB_CPP_CITATION === "0") return {}
  const isoC = cppIsoCLibraryCite(qualified, leaf)
  if (Object.keys(isoC).length > 0) return isoC
  if (leaf === "" || !CPP_CITATION_STDLIB_ROOTS.has(leaf)) return {}
  let t = String(qualified ?? "").trim()
  if (t.startsWith("::")) t = t.slice(2)
  const lt = t.indexOf("<")          // template arguments are not part of the root
  if (lt > 0) t = t.slice(0, lt)
  if (t.split("::")[0]?.trim() !== "std") return {}
  // NARROWING CONTRACT (Lead , importedName precedent): the companion policy marker says this
  // citation may speak ONLY for a row the NAME MODEL has nothing to say about (project declaration
  // count 0). The arbiter field that honors it was added for cpp rows; without it the claim is a
  // plain namespace claim, so the arm that measures the narrowing must carry the arbiter change.
  return { languageNamespace: [leaf], languageNamespacePolicy: "strict-absent" }
}

/**
 * task-22: the OWNER a qualified callee spelling names, when it names one at all.
 * `StringUtil::Format(...)` names its owner syntactically; `Format(...)` does not. Returns the LAST
 * owner segment (the spelling a class-like symbol carries) and requires a CLEAN `A::B` path whose
 * final segment is the callee leaf — `metadata.qualified` also carries expression text at some sites
 * (`from < (T::min)() ||`), and an owner read out of that would be fabricated.
 */
function qualifiedOwnerSegment(qualified: string, leaf: string): string | null {
  if (qualified === "" || leaf === "") return null
  let depth = 0
  let flat = ""
  for (let i = 0; i < qualified.length; i++) {
    const ch = qualified[i]
    if (ch === "<") depth++
    else if (ch === ">") depth = Math.max(0, depth - 1)
    else if (depth === 0) flat += ch
  }
  const t = flat.trim()
  const cut = t.lastIndexOf("::")
  if (cut <= 0) return null
  const segs = t.split("::").map((x) => x.trim())
  for (const seg of segs) if (!isIdentifierShapeWithDollar(seg)) return null
  if (segs[segs.length - 1] !== leaf) return null
  return segs.length >= 2 ? segs[segs.length - 2] : null
}

/**
 * ≡ /^[A-Za-z_$][\w$]*$/ — ZERO-REGEX identifier shape, and the file's own D5 contract is that this
 * analyzer uses no regular expression (a construction property, not a lint promise: every string
 * rule here is a character scan). Four regex literals crept in with the task-22 project-index work
 * (commit b8a22225d) and the D5 no-regex census — which was last run BEFORE that work — still
 * reported CLEAN, so the recorded evidence was stale rather than the gate being wrong. The census
 * is AST-level and strict, so these four sites are now this helper instead.
 *
 * THE `$` IS DELIBERATE and matches the four sites it replaces exactly: a C++ identifier may
 * contain `$` (it is a permitted identifier character in the standard), and `\w` is
 * `[A-Za-z0-9_]`. A DIFFERENT shape from the class-scoped `isPlainIdentifier` below (which is
 * `^[A-Za-z_]\w*$` — no `$`), so the two are NOT interchangeable and both are kept: the class-scoped
 * one is the CGD19 recovery-artifact guard, this one is the owner/leaf shape guard.
 */
function isIdentifierShapeWithDollar(s: string): boolean {
  if (s.length === 0) return false
  const c0 = s.charCodeAt(0)
  const headOk = (c0 >= 65 && c0 <= 90) || (c0 >= 97 && c0 <= 122) || c0 === 95 || c0 === 36
  if (!headOk) return false
  for (let i = 1; i < s.length; i++) {
    const c = s.charCodeAt(i)
    const ok = (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 95 || c === 36
    if (!ok) return false
  }
  return true
}

/**
 * ≡ t.replace(/[*&\s]+/g, " ").trim() — ZERO-REGEX, and EXACTLY equivalent.
 *
 * A run of one or more `*`, `&`, or whitespace characters becomes ONE space, and the result is
 * trimmed at both ends. The `*` and `&` are the pointer/reference decorations of a written type
 * (`const char*`, `T&`); the whitespace is the spacing inside a type written across lines. The
 * REPLACEMENT is what matters downstream: the caller splits the result on the LAST `::` or space to
 * take a leaf, so a run must collapse to a single separator — replacing each character with its own
 * space would leave `a  b` and the leaf would be `b` either way, but a run of `*&` next to a
 * space would leave `a * & b` and the leaf would be `b` where the regex gives `b` too; the shapes
 * agree because the caller's `lastIndexOf` takes the LAST separator. The one place they could
 * differ is an EMPTY leaf (`const` alone), and both yield "".
 *
 * The regex form was introduced with the task-22 receiver-typing work (commit b8a22225d) and is
 * replaced here because this analyzer's D5 contract is that it uses no regular expression.
 */
function collapseTypeNoise(t: string): string {
  let out = ""
  let pending = false
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    const isNoise = c === "*" || c === "&" || c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\f" || c === "\v"
    if (isNoise) { if (out.length > 0) pending = true; continue }
    if (pending) { out += " "; pending = false }
    out += c
  }
  return out.trim()
}

function stringIncludes(str: string, val: string): boolean {
  return str.indexOf(val) !== -1
}

// Strip `<`, `>`, `"`, and `'` characters from an include-path node text
// (`<vector>` → `vector`, `"Service.h"` → `Service.h`). Pure-String scan —
// replaces the legacy `/[<>"']/g` regex used for include-path extraction.
function stripIncludeChars(text: string): string {
  let out = ""
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c !== "<" && c !== ">" && c !== '"' && c !== "'") out += c
  }
  return out
}

/**
 * THE PACKAGE-SCOPE CLAIM — the C++ lane's half of the fleet's biggest lever.
 *
 * WHAT IT STATES: `packageScope = {package, name}` — "this target is a member of the DEPENDENCY named
 * `package`, and this project declares that dependency". The evidence is the PROJECT'S OWN MANIFEST, so a
 * name from a package the project does not depend on cannot be claimed, and the checkout can refute it.
 *
 * WHY C++ NEEDS ITS OWN MEMBERSHIP TEST (the lane's ruling — CPP-PACKAGE-SCOPE-RULING.md ). Dart's
 * import says `package:json_annotation/…`, so the package is IN the spelling. **A C++ translation unit
 * says which library a name comes from by the HEADER it includes**, and a header names a PATH, not a
 * package. So the C++ analogue of dart's `package:` URI is the `#include` directive, and the test is:
 *
 *   the translation unit includes an EXTERNAL (angle-bracketed) header whose first path segment is the
 *   package's include root, and the governing manifest declares that package.
 *
 * TWO MATCH LEVELS, because the relation between a package's name and its include root is a CONVENTION
 * and the convention does not always hold: STRICT is an equality (case-insensitively, `_`/`-` variants);
 * LOOSE is a word-boundary PREFIX (`nlohmann` for `nlohmann_json`). The package name the claim carries is
 * **the manifest's own spelling**, never the include root — so the arbiter's exact-match verification
 * works by construction and a claim can never be refuted by its own spelling.
 *
 * **THE ATTRIBUTION MUST BE UNAMBIGUOUS, AND THAT IS THE WHOLE RULE.** The include test is a UNIT-level
 * fact: the translation unit includes a header under a package's include root. It does NOT say which
 * header a given NAME came from — the headers of a dependency that is not in the checkout cannot be read.
 * So a unit that includes TWO declared packages' headers attributes its bare names to NEITHER, and the
 * claim is withheld: **the claim fires IFF EXACTLY ONE declared package matches the unit's external
 * include roots.** (The lane's own verifier caught the looser version: a unit that included both
 * `acme/widget.h` and `nlohmann/json.hpp` claimed EVERY bare call as `acme`'s member, which is false for
 * the names that came from the other header. `validation/m14/fixtures/cpp/package-scope/` and
 * `script/m14/cpp-package-scope-verify.ts` pin both directions of the rule.)
 *
 * THE PACKAGE LIST COMES FROM THE CONTEXT (`context.cppPackageScopePackages`), NOT FROM A FILE READ HERE.
 * The manifest is read ONCE, by the gate that has to read it anyway to verify the claim; the analyzer's
 * job is the MEMBERSHIP decision alone. A context with no package list produces no claim — the absence is
 * the report, and the emission is INERT until the gate is wired.
 *
 * FLAG-GATED (`BB_CPP_PACKAGE_SCOPE=1`), METADATA-ONLY, and byte-identical when off — the same contract
 * the citation emission holds, so the accepted D1–D6 behaviour does not move.
 */
/** ONE CHARACTER SWAPPED for another — the ZERO-REGEX way to spell the `_`/`-` package-name variants. */
function swapChar(text: string, from: string, to: string): string {
  let out = ""
  for (let i = 0; i < text.length; i++) out += text[i] === from ? to : text[i]
  return out
}

function cppPackageScopeFacts(
  leaf: string,
  qualified: string,
  includeRoots: ReadonlySet<string>,
  declaredPackages: readonly string[],
): Record<string, unknown> {
  if (process.env.BB_CPP_PACKAGE_SCOPE !== "1") return {}
  if (leaf === "" || qualified === "" || includeRoots.size === 0 || declaredPackages.length === 0) return {}
  // ── THE SOUND CASE, AND ONLY THE SOUND CASE ──────────────────────────────────────────────────
  //
  // A QUALIFIED spelling (`ns::name`) names its own namespace, and the namespace is a SPELLING of the
  // package. A BARE spelling names nothing, and the include test cannot substitute: the test is a
  // UNIT-level fact ("this unit includes a header under a package's include root"), and it does not say
  // WHICH header a given name came from — the headers of a dependency that is not in the checkout cannot
  // be read. **THE LANE'S OWN VERIFIER PRODUCED THE COUNTEREXAMPLE**: a unit that included
  // `<acme/widget.h>` and `<vector>` claimed a name that came from `<vector>` as `acme`'s member. So the
  // BARE spelling is WITHHELD — and with it the whole of bucket D, which is bare by construction.
  //
  // The qualified case has TWO INDEPENDENT SPELLINGS of the same package: the namespace in the source
  // (`acme::make`) and the include root in the checkout (`<acme/widget.h>`). They must AGREE, and exactly
  // one declared package must match — the attribution must be unambiguous.
  const cut = qualified.lastIndexOf("::")
  if (cut <= 0) return {}
  const ns = qualified.slice(0, cut).trim().toLowerCase()
  if (ns.length === 0) return {}
  // The namespace's FIRST segment is the include root it must agree with (`a::b::c` → `a`).
  const sep = ns.indexOf("::")
  const root = (sep >= 0 ? ns.slice(0, sep) : ns).trim()
  if (root.length === 0) return {}
  // THE CHECKOUT'S SPELLING: the unit must include a header under that root.
  if (!includeRoots.has(root)) return {}
  // THE MANIFEST'S SPELLING: exactly one declared package must match that root.
  const matched: string[] = []
  for (const raw of declaredPackages) {
    const pkg = String(raw ?? "").trim()
    if (pkg.length === 0) continue
    const lower = pkg.toLowerCase()
    // STRICT: the root IS the package's name (with the `_`/`-` spellings a package name may take).
    if (root === lower || root === swapChar(lower, "_", "-") || root === swapChar(lower, "-", "_")) { matched.push(pkg); continue }
    // LOOSE: the root is a word-boundary PREFIX of the package's name — `nlohmann` for `nlohmann_json`.
    // The boundary is the same discipline the arbiter uses for a scoped package name: a prefix matches at
    // a word boundary, never inside a longer word.
    if (root.length >= 3 && lower.startsWith(root)) {
      const next = lower.charAt(root.length)
      if (next === "_" || next === "-" || next === "." || next === "/") matched.push(pkg)
    }
  }
  if (matched.length !== 1) return {}
  return { packageScope: { package: matched[0], name: leaf } }
}

/**
 * THE EXTERNAL INCLUDE ROOTS of a translation unit — the first path segment of every angle-bracketed
 * `#include`. A QUOTED include names a file in THIS project, so it is not external provenance; a
 * single-root system header (`<zlib.h>`, `<Python.h>`) names no directory and therefore no package root.
 *
 * A PRE-PASS, and it must be one: the analyzer's main traversal emits a `calls` row when it reaches the
 * call, which can be BEFORE the include that names the library — and an include that comes later in the
 * file is still an include of the translation unit. So the roots are collected from the whole tree first.
 *
 * ZERO-REGEX (the file's D5 contract): every string rule here is a character scan.
 */
function cppExternalIncludeRoots(root: Node): Set<string> {
  const roots = new Set<string>()
  const stack: Node[] = [root]
  while (stack.length > 0) {
    const n = stack.pop()
    if (!n) continue
    if (n.type === "preproc_include") {
      const pathNode = n.childForFieldName("path")
      const raw = (pathNode?.text ?? "").trim()
      if (raw.startsWith("<")) {
        const p = stripIncludeChars(raw).trim()
        const slash = p.indexOf("/")
        if (slash > 0) {
          const seg = p.slice(0, slash).toLowerCase()
          if (seg.length > 0) roots.add(seg)
        }
      }
    }
    for (let i = 0; i < n.childCount; i++) {
      const c = n.child(i)
      if (c) stack.push(c)
    }
  }
  return roots
}


/**
 * PART_OF (R3, per the measured ruling — NO grammar change is taken, because `preproc_include` is a
 * NAMED node type of the served build and the construct is C++'s own).
 *
 * A QUOTED include (`#include "x.h"`) is a FRAGMENT of the including unit: it shares that unit's
 * single scope, imports nothing, and is not resolvable as a separate module — which is the contract's
 * own test for `part_of` (`src/ast/types.ts:148-160`: "a part shares the library's single scope,
 * imports nothing, and cannot be resolved as a separate module"). An ANGLE include (`#include
 * <x.h>`) names ANOTHER MODULE's header, which creates its own binding scope, and stays `imports`.
 * MEASURED over the admitted population: 51,874 include sites = 39,665 QUOTED + 12,209 angle.
 * Instrument: `script/m14/cpp-four-types-census.ts`; results
 * `validation/m14/measurements/cpp-four-types-census.json`.
 *
 * ⇒ AND THE TARGET IS A PATH, NOT THE SPECIFIER, because the fsharp lane measured the same rule on
 * the same construct: "a specifier is a path and no resolver can bind it" — so a `part_of` row that
 * names a specifier will not resolve and a row that names a path might. A quoted specifier is
 * relative to the INCLUDING FILE'S DIRECTORY, so the target is that directory joined with the
 * specifier and normalised (`.` and `..` collapsed). The written specifier is kept in
 * `metadata.specifier` so the directive's own text is still evidence rather than being thrown away.
 *
 * PURE STRING SCAN (the file's D5 contract): no regex.
 */
function cppPartTargetPath(filePath: string, specifier: string): string {
  const dir = filePath.includes("/") ? filePath.slice(0, filePath.lastIndexOf("/")) : ""
  const joined = dir === "" ? specifier : `${dir}/${specifier}`
  const absolute = joined.startsWith("/")
  const out: string[] = []
  for (const seg of joined.split("/")) {
    if (seg === "" || seg === ".") continue
    if (seg === "..") {
      if (out.length > 0 && out[out.length - 1] !== "..") out.pop()
      else out.push("..")
      continue
    }
    out.push(seg)
  }
  return `${absolute ? "/" : ""}${out.join("/")}`
}

/**
 * THE PART'S MODULE SYMBOL — the contract's OTHER half, and the only target the arbiter can bind.
 *
 * `src/ast/types.ts:148-160` says the target is "the part's file **or its module symbol**". This lane
 * first read only the first half and emitted a PATH — and MEASURED **0 resolved of 4,612 `part_of`
 * edges over a 2,000-file stride sample of the eleven-spelling population, 100 % unresolved**. The
 * cause is the target's SPACE, not the rows' correctness: **the arbiter does not resolve paths at all;
 * it resolves TARGET STRINGS AGAINST SYMBOL NAMES.** A specifier is not in that space and neither is
 * an absolute path — which is why the fsharp lane's rule ("a specifier is a path and no resolver can
 * bind it") is only half the story: moving the specifier to a path binds nothing either.
 *
 * ⇒ SO THE TARGET IS THE PART'S MODULE SYMBOL: its file STEM, without directories and without the
 * extension. `"util/Service.h"` ⇒ `Service`. That is the name a C++ translation unit's module is
 * conventionally addressed by, and it is SYMBOL-SHAPED, so the arbiter can bind it when the stem
 * occurs exactly once in the project. THE PATH IS KEPT IN METADATA (`partPath`) so the file identity
 * is not lost — the path is evidence, the stem is the target.
 *
 * PURE STRING SCAN (the file's D5 contract): no regex.
 */
function cppPartSymbol(specifier: string): string {
  const slash = specifier.lastIndexOf("/")
  const base = slash >= 0 ? specifier.slice(slash + 1) : specifier
  const dot = base.lastIndexOf(".")
  const stem = dot > 0 ? base.slice(0, dot) : base
  return stem.trim()
}

// Strip a leading access-specifier keyword from a base-class node text
// (`private Repository` → `Repository`). Pure-String scan — replaces the
// legacy `/^public\s+|^protected\s+|^private\s+/` regex.
function stripAccessSpecifier(text: string): string {
  const lower = text.toLowerCase()
  if (lower.startsWith("public")) return text.slice("public".length).trim()
  if (lower.startsWith("protected")) return text.slice("protected".length).trim()
  if (lower.startsWith("private")) return text.slice("private".length).trim()
  return text.trim()
}

/**
 * D6: the last `::` segment of a type expression, with template arguments and
 * whitespace already out of the way — the base-class leaf the `extends` target
 * must be (CPPD4: template ARGUMENTS are arguments, never the inherited base).
 *
 * This replaces the lane's last two regexes, `/::|\s+/`, which the M12 regex
 * census has been recording as `needs_review` while
 * `docs/analyzers/cpp.md` claimed the analyzer had **zero** regex
 * usages. The census was right and the doc was wrong; a doc that under-reports
 * its own analyzer's text rules is worse than the rules, because it is the
 * artifact a reviewer trusts instead of re-measuring.
 *
 * Pure-String, and it is a SEGMENT split rather than a regex split on purpose:
 * a qualifier is a run of non-separator characters, and the answer is the last
 * one. Single pass, no allocation beyond the segments it keeps.
 */
function lastScopeSegment(text: string): string {
  let start = 0
  let out = ""
  for (let i = 0; i <= text.length; i++) {
    // The sentinel at i === length is a separator, so a name with no separator
    // in it at all (the common `class D : public B`) still lands in `out`.
    const atEnd = i === text.length
    const c = atEnd ? ":" : text[i]
    // `::` is a two-character separator; a lone `:` and any whitespace also end
    // a segment (the recovery shapes write `> :: value , int >`).
    const isSep = c === ":" || c === " " || c === "\t" || c === "\n" || c === "\r"
    if (isSep) {
      if (i > start) out = text.slice(start, i)
      start = i + 1
    }
  }
  return out
}

/**
 * D27: collapse every run of whitespace to ONE space and trim the ends.
 *
 * Pure-String, for the reason `lastScopeSegment` above gives: this analyzer's own D6
 * contract is that its source uses no regular expression, and the rule was stated as
 * a census rather than as an argument — `script/cpp-review/defect-register.ts` counts
 * regex literals in THIS file and fails on any, and `script/cpp-review/source-integrity.ts`
 * re-counts them with a self-test that each assertion can fail.
 *
 * The rule this replaces was a global whitespace-run substitution written as a
 * regular-expression literal — `.replace(<ws-run>, " ").trim()` — introduced by the
 * ontology batch that added `exports`/`imports` and never noticed: that batch's own
 * report said "regex inventory 0 regex literals", and the lane document has said
 * "Zero — re-derived from the analyzer's own source on every defect-register run"
 * since before it. `defect-register.ts` DOES catch it (the character before the
 * literal is the `(` of the call it is an argument of, which is in that gate's
 * position set), so the claim was false for the whole of that batch — and the
 * register could not be run to say so, because its five corpora are absent from this
 * machine. A documented zero that no runnable gate re-derives is the defect the
 * ontology workstream is about.
 *
 * Single pass, one allocation, and it is the same answer: a whitespace run becomes
 * one space, and leading/trailing whitespace is dropped.
 */
function collapseSpaces(text: string): string {
  let out = ""
  let pendingSpace = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    const isWs = c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\f" || c === "\v"
    if (isWs) {
      // A space only matters if something has already been kept, which is what
      // trims the leading run and collapses an interior one without a second pass.
      if (out) pendingSpace = true
      continue
    }
    if (pendingSpace) { out += " "; pendingSpace = false }
    out += c
  }
  return out
}

/**
 * D15: does this `function_definition` exist only because the grammar could not read a
 * macro-decorated class head?
 *
 * Scans the CHILDREN for a specifier that `macroDecoratedClassDecl` recognises rather
 * than reading the `type` FIELD: on this shape the grammar does not populate that field,
 * so a field read never fires and the duplicate publication stood. Verified on the
 * minimal repro — the first version of this guard changed nothing, for exactly that
 * reason.
 */
/**
 * Are these two nodes the same node?
 *
 * `web-tree-sitter` hands back a FRESH JS wrapper for each access to one
 * underlying node, so `a === b` is false for two reads of the same node. Any rule
 * of the form "the child I already have is this child" therefore has to compare
 * EXTENT, and the file has been bitten by this twice: the D15 body skip re-pushed
 * the class body and walked every member twice, and the A2 sibling scan published
 * three classes as the literal string `class BENCHMARK_EXPORT`.
 *
 * Both indexes are offsets into the same source, so `(startIndex, endIndex)` is
 * an identity within one file — and every caller here is within one file.
 */
function sameExtent(a: Node | null | undefined, b: Node | null | undefined): boolean {
  if (!a || !b) return false
  return a.startIndex === b.startIndex && a.endIndex === b.endIndex
}

function isMacroDecoratedClassFunction(node: Node): boolean {
  for (let i = 0; i < node.namedChildCount; i++) {
    const c = node.namedChild(i)
    if (c && macroDecoratedClassDecl(c)) return true
  }
  return false
}


/**
 * D15: a class/struct whose HEAD is decorated by a macro — `class GTEST_API_ Widget {…};`
 *
 * The grammar cannot read this shape, and what it does instead is worse than giving up.
 * It recovers the whole declaration as a FUNCTION:
 *
 *     function_definition
 *       class_specifier "class GTEST_API_"
 *         type_identifier "GTEST_API_"      <- the specifier's name field is the MACRO
 *       identifier "Widget"                  <- the real class name, a bare SIBLING
 *       compound_statement "{ … }"           <- the class BODY
 *
 * Three consequences, all measured. The specifier has no body of its own, so the
 * forward-declaration rule declines it and the CLASS IS NEVER PUBLISHED; the bare sibling
 * identifier reads as a function declarator; and the out-of-line definitions of that
 * class's members (`Widget::reset() {…}`) then resolve their owner by the `Widget::`
 * qualifier to whichever `Widget` symbol exists — the CONSTRUCTOR, since a constructor
 * shares the class's name.
 *
 * MEASURED over the five pinned C++ corpora: **32 macro-prefixed class/struct
 * declarations, and in all 32 the grammar's name field holds the MACRO. None is published
 * as a class.** In `fmt/test/gtest/gmock-gtest-all.cc` alone that is
 * `ScopedFakeTestPartResultReporter`, `SingleFailureChecker`, `UnitTestOptions`,
 * `UnitTestImpl`, `TestSuite`, `TestInfo`, `Expectation`, and more — and it is why
 * `contains UnitTestImpl -> GetGlobalTestPartResultReporter` had an owner whose range was
 * the single line `902-902`, the constructor's declaration.
 *
 * The three conditions below are all required, and the third is what keeps D11 honest:
 *
 *   1. the specifier's own `name` is an ALL-CAPS identifier (a macro spelling);
 *   2. a bare `identifier` is its SIBLING, outside the body — that is the real name; and
 *   3. the parent's `compound_statement` is the CLASS BODY, not a function body.
 *
 * Condition 1 alone would fire on `class X f() { … }`, an elaborated return type, where the
 * compound_statement is the FUNCTION's body — exactly the node D11 exists to stop
 * publishing, so the distinction is load-bearing rather than tidiness. Condition 2 is what
 * separates them: in `class X f() {…}` the `f` sits inside a `function_declarator`, never
 * as a bare sibling of the specifier.
 */
/**
 * Is this identifier a MACRO SPELLING rather than a class's own name?
 *
 * Spelled out in char codes rather than as a pattern because D6 holds the analyzer to
 * ZERO regular expressions in its own source — the regex census is the honesty
 * artifact, and a doc's claim of zero has to be true rather than asserted. The first
 * character must be `A`-`Z`; the rest `A`-`Z`, `0`-`9` or `_`. This is exactly
 * `/^[A-Z][A-Z0-9_]*$/`, which is how the register states it independently.
 *
 * It was written, verified against D6 (0 hits), lost to a file restore during the
 * differential A/B, and committed as the pattern instead — which is how D6 read 1
 * for a whole run after a green check said 0. The check was right; the file that got
 * committed was not the file that had been checked.
 */
function isMacroSpelling(s: string): boolean {
  if (s.length < 1) return false
  const first = s.charCodeAt(0)
  if (first < 65 || first > 90) return false
  for (let i = 1; i < s.length; i++) {
    const c = s.charCodeAt(i)
    const upper = c >= 65 && c <= 90
    const digit = c >= 48 && c <= 57
    if (!upper && !digit && c !== 95) return false
  }
  return true
}

/**
 * ONTOLOGY/D21: the analyzer's NO-NAME SENTINEL.
 *
 * This string is not a name any C++ program can contain, and it is deliberately
 * never PUBLISHED. It appears in exactly three places in this file — the
 * fallbacks for `namespace_definition`, the class/struct/union specifier and
 * `enum_specifier` — and each of the three branches now DECLINES to publish a
 * symbol when the name it read is this sentinel, walking the children with the
 * ENCLOSING scope instead.
 *
 * It is exported as a constant rather than left as three literals because a
 * sentinel compared by string is a sentinel one edit can miss, and because the
 * lane's own fixtures and probes need to name it. `enclosingScopeOf` above
 * already refused to return it as an owner for the same reason.
 */
export const CPP_ANONYMOUS = "anonymous"

function macroDecoratedClassDecl(spec: Node): { name: string; nameNode: Node; body: Node; owner: Node; bases: Node[] } | null {
  if (spec.type !== "class_specifier" && spec.type !== "struct_specifier" && spec.type !== "union_specifier") return null
  // (a) a real specifier carries its own body and needs none of this
  //
  // `field_declaration_list` is the ONLY body node this grammar has. `class_body` is
  // the UPSTREAM tree-sitter-cpp spelling and the pinned fork declares no rule for
  // it: `grammars/tree-sitter-cpp/grammar.js` has no `class_body:` definition, and
  // over the two pinned corpora (128 admitted files) the fork produced
  // `field_declaration_list` 235 times and `class_body` **0** times (`script/cpp-review/language-shape-census.ts`).
  // The seven `c.type === "class_body"` tests this file carried were therefore
  // branches that could never match, which is the dead-branch class the M14 L2
  // precondition names and `script/m14/verify-fixture-coverage.ts` was already
  // reporting as `deadLiterals: class_body`.
  //
  // The coupling is deliberate and stated: the fork is byte-pinned
  // (`validation/m14/grammar-pins.json`, `script/m14/verify-grammar-pins.ts` fails on
  // drift), so the node surface cannot change under this analyzer without a pin
  // failure. If the fork is ever replaced by upstream, these alternatives must come
  // back WITH the grammar change, and the pin is what forces that to be a decision
  // rather than a silent behaviour change.
  for (let i = 0; i < spec.namedChildCount; i++) {
    const c = spec.namedChild(i)
    if (c && c.type === "field_declaration_list") return null
  }
  // (1) the name field must read as a MACRO, not as the class's own name
  const nameField = spec.childForFieldName?.("name")?.text?.trim()
  if (!nameField || !isMacroSpelling(nameField)) return null
  const parent = spec.parent
  if (!parent || parent.type !== "function_definition") return null
  // (3) the parent's compound_statement is the class body
  let body: Node | null = null
  for (let i = 0; i < parent.namedChildCount; i++) {
    const c = parent.namedChild(i)
    if (c && c.type === "compound_statement") { body = c; break }
  }
  if (!body) return null

  // ---- ONTOLOGY/D18, the other two shapes a decorated head is recovered in.
  //
  //   A2 (an inheritance clause)   class BENCHMARK_EXPORT ConsoleReporter : public BenchmarkReporter { … };
  //     ERROR "ConsoleReporter : public"   <- the NAME and the COLON
  //     identifier "BenchmarkReporter"     <- the BASE
  //
  //   A3 (a trailing specifier)    class BENCHMARK_EXPORT PerfCounters final { … };
  //     identifier "PerfCounters"          <- the NAME
  //     ERROR "final"                      <- a KEYWORD, so not a name
  //
  //   A4 (a second head marker)     class BENCHMARK_EXPORT BENCHMARK_INTERNAL_CACHELINE_ALIGNED State { … };
  //     identifier "BENCHMARK_INTERNAL_CACHELINE_ALIGNED"   <- a second MACRO
  //     ERROR "State"                                        <- the NAME
  //
  // The first cut of this rule handled A2 only, by looking for a bare `identifier`
  // sibling and calling it the name. That is the base on A2, the second macro on
  // A4, and the right answer on A1 — measured as SIX declarations deleted or
  // misnamed over the two pinned C++ corpora (`JSONReporter` and `ConsoleReporter`
  // both published as `BenchmarkReporter`; `State` published as
  // `BENCHMARK_INTERNAL_CACHELINE_ALIGNED`; `FunctionBenchmark`, whose base is
// `benchmark::Benchmark`, published nowhere) while the differential stayed quiet,
  // because the oracle asks the same helper.
  //
  // Each arm is keyed on the EVIDENCE rather than on position, in this order, and
  // the first that fires wins:
  //
  //   1. an ERROR holding exactly `identifier` then `:` — the grammar's own account
  //      that a base clause followed the head. The name is in the ERROR and every
  //      name-sibling after it is a BASE.
  //   2. an ERROR holding exactly one `identifier`, and the name-sibling IMMEDIATELY
  //      before it reads as a MACRO — a second head marker, so the name is in the
  //      ERROR. `final` is not a macro spelling, so A3 does not reach this arm.
  //   3. otherwise the first name-sibling that is NOT a macro spelling; and if
  //      every sibling reads as a macro, the first sibling anyway, so a genuinely
  //      all-caps class is still published rather than deleted.
  //
  // A name is never read out of an ERROR that holds anything else, so a recovery
  // that parked unrelated soup here publishes nothing rather than a guess.
  type Sibling = {
    node: Node; error: boolean; errorName: Node | null; hasColon: boolean
    /**
     * C8, MEASURED 2026-10-18. The colon can come BEFORE the identifier inside the ERROR.
     *
     *   A2 (name then base)     `ERROR "ConsoleReporter : public"`              -> colon AFTER the name
     *   C8 (macro ate the name) `ERROR ": public TestPartResultReporterInterface"`
     *                                                                           -> colon FIRST, and its
     *                                                                              identifier is the BASE
     *
     * The first cut treated both as arm 1 because both hold an identifier and a colon, so on the C8 shape it
     * named the class after its BASE: `class GTEST_API_ ScopedFakeTestPartResultReporter : public
     * TestPartResultReporterInterface {` published a symbol named `TestPartResultReporterInterface`, owning the
     * derived class's members. The real name is the bare `identifier` SIBLING before the ERROR
     * (`ScopedFakeTestPartResultReporter`), which arm 3 already knows how to find — arm 1 just has to stand aside.
     */
    colonFirst: boolean
    prevWasMacro: boolean; namedCount: number }
  const siblings: Sibling[] = []
  let prevWasMacro = false
  for (let i = 0; i < parent.namedChildCount; i++) {
    const c = parent.namedChild(i)
    if (!c) continue
    // Compare by EXTENT, never by object identity: `parent.namedChild(i)` returns
    // a fresh JS wrapper per call in this binding, so `c === spec` is false even
    // for the very node `spec` is. The first cut of this branch used identity and
    // put the SPECIFIER itself into the sibling list, so the name came out as the
    // specifier's text — three classes published as the literal string
    // `class BENCHMARK_EXPORT` with `extends` edges pointing at their own NAME.
    // The same trap is recorded for the body's skip at the D15 guard below.
    if (sameExtent(c, spec) || (body && sameExtent(c, body))) continue
    if (c.endIndex > body!.startIndex) continue
    if (c.type === "ERROR") {
      let firstNamed: Node | null = null
      let named = 0
      for (let k = 0; k < c.namedChildCount; k++) {
        const kc = c.namedChild(k)
        if (!kc || !kc.isNamed) continue
        named++
        if (firstNamed === null) firstNamed = kc
      }
      // The `:` token is UNNAMED, so the colon test reads the FULL child list
      // while the name comes from the named list.
      let hasColon = false
      let colonAt = -1
      for (let k = 0; k < c.childCount; k++) {
        const kc = c.child(k)
        if (kc && kc.type === ":") { hasColon = true; colonAt = kc.startIndex; break }
      }
      // C8: the colon BEFORE the identifier means the ERROR is `": public <base>"` — a base clause whose NAME
      // stayed outside the ERROR. Arm 1 must stand aside so arm 3 reads the bare identifier sibling instead.
      const colonFirst = hasColon && firstNamed !== null && colonAt >= 0 && colonAt < firstNamed.startIndex
      // The name is the ERROR's FIRST named child, and the rest of the ERROR is
      // not required to be empty: `: public LIB_EXPORT Base` puts the base's OWN
      // head marker in here too, so demanding a single named child (which the
      // first cut did) missed the shape whenever the base was macro-decorated and
      // re-published the class under its base's name. The `:` is the load-bearing
      // evidence — an identifier followed by a colon at class-head position is an
      // inheritance clause and nothing else is.
      siblings.push({
        node: c, error: true,
        errorName: firstNamed && firstNamed.type === "identifier" ? firstNamed : null,
        hasColon, colonFirst, prevWasMacro, namedCount: named,
      })
      prevWasMacro = false
      continue
    }
    siblings.push({ node: c, error: false, errorName: null, hasColon: false, colonFirst: false, prevWasMacro, namedCount: 0 })
    prevWasMacro = c.type === "identifier" && isMacroSpelling(c.text.trim())
  }

  let nameNode: Node | null = null
  const bases: Node[] = []
  const colonArm = siblings.find((s) => s.error && s.errorName && s.hasColon && !s.colonFirst)
  if (colonArm) {
    nameNode = colonArm.errorName
    const at = siblings.indexOf(colonArm)
    for (let i = at + 1; i < siblings.length; i++) {
      const c = siblings[i].node
      if (c.type === "identifier" || c.type === "qualified_identifier" || c.type === "template_type") bases.push(c)
    }
  } else {
    const attrArm = siblings.find((s) => s.error && s.errorName && s.prevWasMacro)
    if (attrArm) {
      nameNode = attrArm.errorName
    } else {
      const names = siblings.filter((s) => !s.error && (s.node.type === "identifier" || s.node.type === "template_type"))
      const nonMacro = names.find((s) => !isMacroSpelling(s.node.text.trim()))
      nameNode = (nonMacro ?? names[0])?.node ?? null
    }
  }
  // C8: a colon-first ERROR IS the base clause — the identifier inside it is a BASE, not a name. It is only
  // collected when arm 1 stood aside, so a genuine A2 name is never also called a base.
  if (!colonArm) for (const s of siblings) {
    if (!s.error || !s.colonFirst) continue
    for (let k = 0; k < s.node.namedChildCount; k++) {
      const kc = s.node.namedChild(k)
      if (kc && (kc.type === "identifier" || kc.type === "qualified_identifier" || kc.type === "template_type")) bases.push(kc)
    }
  }
  if (!nameNode) return null
  const name = nameNode.text.trim()
  if (!isCppSpelledName(name)) return null
  return { name, nameNode, body, owner: parent, bases }
}


/**
 * D2: the base-class name an `extends` edge may name, or `null` when the base
 * cannot be named — which is the case the analyzer had been publishing anyway.
 *
 * A class cannot inherit from itself. Two real shapes both collapse to the
 * class's own name once the qualifier and the template arguments are removed,
 * and both were emitted as `X extends X` (49 rows over 1,722 real C++ files):
 *
 *   template <unsigned N> struct priority_tag : priority_tag<N - 1> {};
 *   //  -> priority_tag extends priority_tag   (a different INSTANTIATION)
 *
 *   namespace nlohmann { namespace detail {
 *     template <typename T> struct char_traits : std::char_traits<T> {};
 *   }}
 *   //  -> char_traits extends char_traits   (a DIFFERENT CLASS, in std)
 *
 * The second is the worse of the two: the inheritance is real, and the leaf
 * clean that produced the impossible edge is the same clean that threw away the
 * one piece of information the edge carried — which class was inherited from.
 * The override resolver already refused these bases (`if (base === startCls)
 * continue`, with this exact reasoning); the EDGE they were derived from did
 * not. One rule, both places.
 *
 * So the ruling is not "skip self-inheritance" — it is that a base whose leaf
 * equals the derived class's own name has lost the evidence that told them
 * apart, and an edge built on lost evidence is not a weaker edge, it is no
 * edge. Nothing is published, and the class's own base list omits it too, so
 * no override chain can be resolved through a base that does not exist.
 *
 * Exported so the F5 oracle derives `extends` truth with the SAME rule rather
 * than a second copy of the leaf clean and a second answer about the self case
 * (#916's lesson — a copied rule is a second answer, and the two sides
 * cancelling out of every count is how a wrong edge survives a year of gates).
 */
function enclosingFriendDeclaration(node: Node): Node | null {
  let cur: Node | null = node.parent
  let guard = 0
  while (cur && guard++ < 64) {
    if (cur.type === "friend_declaration") return cur
    cur = cur.parent
  }
  return null
}

/**
 * D13: the owner a FRIEND function's body is re-owned to — decided from the walk's
 * own scope stack, which is the single source of a context's name.
 *
 * A friend defined in a class body is NOT a member of that class, so the owning
 * class is skipped outright: no class/struct/union entry can be the answer here,
 * and the nearest entry that is not one (a namespace, an enclosing function) is.
 * When nothing encloses it, the owner is the file-scope sentinel `global` — never
 * the string `anonymous`, which is this analyzer's own no-name SENTINEL and would
 * be indistinguishable from a class whose name the analyzer failed to read (D7's
 * collision note, measured: 239 edges once moved onto it).
 *
 * WHY THE STACK AND NOT THE TREE. This replaced a second reader that walked the
 * ancestors and read a name off the enclosing node's own fields, so it could return
 * text that is not a name at all. A `#define`-opened namespace is the shape that
 * breaks that approach, and it is measured, not hypothesized:
 *
 *   NLOHMANN_JSON_NAMESPACE_BEGIN
 *   namespace detail { class primitive_iterator_t { … friend bool operator==(…) { return lhs.m_it == rhs.m_it; } }; }
 *
 * The grammar swallows the bare macro and the namespace head into ONE
 * `function_definition` whose declarator text is the two words `namespace detail`,
 * and the friend body was published as
 * `uses namespace detail -> m_it`
 * (`include/nlohmann/detail/iterators/primitive_iterator.hpp:72`): a source that is
 * a symbol in no file, so no store can resolve it and no consumer can tell it from
 * a real one. The keyword test the second reader used could not see it — `namespace
 * detail` is not IN the keyword set, it merely contains a keyword — and the stack
 * cannot produce it at all: it holds only scopes whose symbols the walk PUBLISHED,
 * so a recovery that published nothing leaves the file scope behind and the honest
 * answer is `global`.
 */
function friendBodyOwner(
  scopeStack: ReadonlyArray<{ node: Node; name: string; kind: ASTEngine.SymbolKind }>,
  fallback: Node,
): { node: Node; name: string; kind: ASTEngine.SymbolKind } {
  for (let i = scopeStack.length - 1; i >= 0; i--) {
    const scope = scopeStack[i]
    if (
      scope.kind === ASTEngine.SymbolKind.Class ||
      scope.kind === ASTEngine.SymbolKind.Struct ||
      scope.kind === ASTEngine.SymbolKind.Union
    ) {
      continue
    }
    return scope
  }
  return { node: fallback, name: "global", kind: ASTEngine.SymbolKind.Function }
}

/**
 * The names a template PARAMETER LIST binds — one reader for both spellings the
 * grammar produces: a clean `template_parameter_list`, and the `< … >` frame a
 * recovery leaves behind (see `isTemplateParameterListFrame`).
 *
 * A parameter's declared name is the LAST direct `identifier`/`type_identifier`
 * child of the parameter (`typename T` → `type_identifier T`, `int N` →
 * `identifier N`), with a DFS fallback for a shape that wraps the name one level
 * down. A default (`= std::vector<int>`) hangs off a separate node, so it cannot
 * displace the name.
 */
function templateParameterNames(list: Node): Set<string> {
  const names = new Set<string>()
  for (let j = 0; j < list.namedChildCount; j++) {
    const param = list.namedChild(j)
    if (!param) continue
    let declared: Node | null = null
    for (let k = 0; k < param.namedChildCount; k++) {
      const c = param.namedChild(k)
      if (c && (c.type === "identifier" || c.type === "type_identifier")) declared = c
    }
    if (!declared) {
      const stack: Node[] = [param]
      while (stack.length > 0) {
        const n = stack.pop()!
        if (n.type === "identifier" || n.type === "type_identifier") declared = n
        for (let k = 0; k < n.namedChildCount; k++) {
          const c = n.namedChild(k)
          if (c) stack.push(c)
        }
      }
    }
    if (declared?.text) names.add(declared.text)
  }
  return names
}

/**
 * Is this node the `< … >` FRAME of a template parameter list — the shape a
 * recovery leaves when it cannot keep the list as a `template_parameter_list`?
 *
 * Measured (`tests/thirdparty/doctest/doctest.h:2104`, whose whole file is inside
 * one ERROR region): `template <typename Reporter>` is left as an unnamed `template`
 * token followed by `ERROR("<typename Reporter>")`, a preceding sibling of the
 * recovered return type. Its token frame survives intact, and the test is on token
 * TYPES, never on text: the first and last children are `<` and `>`, and the frame
 * carries at least one `typename`/`class` keyword token — which no template
 * ARGUMENT list (`<int>`, `<Foo, Bar>`) carries.
 */
function isTemplateParameterListFrame(node: Node): boolean {
  if (node.childCount < 3) return false
  if (node.child(0)?.type !== "<" || node.child(node.childCount - 1)?.type !== ">") return false
  for (let i = 1; i < node.childCount - 1; i++) {
    const t = node.child(i)?.type
    if (t === "typename" || t === "class") return true
  }
  return false
}

export function extendsTargetName(baseText: string, className: string): string | null {
  const leafOf = (raw: string): string => {
    let t = stripAccessSpecifier(raw)
    const lt = t.indexOf("<")
    if (lt !== -1) t = t.slice(0, lt).trim()
    return lastScopeSegment(t)
  }
  const leaf = leafOf(baseText)
  if (!leaf) return null
  // The class's own name is compared in the SAME namespace the base is compared
  // in, and that is the whole point of the rule. Two callers spell a class
  // differently for a good reason — the analyzer reads the CPPD1 `template_type`
  // base name (`formatter`) while the F5 oracle keeps the head spelling
  // (`formatter<std::byte, Char>`) — and comparing those two literally would let
  // `formatter<std::byte, Char> : formatter<…>` through, re-introducing the
  // impossible self-inheritance the rule exists to refuse. `formatter<std::byte,
  // Char>` IS a `formatter`: a specialization is not a different class in the
  // only sense this edge cares about, which is "did I inherit from myself".
  if (leaf === leafOf(className)) return null
  return leaf
}

/**
 * CPP ORACLE CONTRACT — the rules this analyzer exports FOR the F5 oracle.
 *
 * Eight of these functions are documented above as existing so that truth and
 * analysis cannot disagree, and every one of those doc comments names the oracle
 * as the reason. That intent was documented four times and wired **zero** times:
 * the oracle mirrored the analyzer's **pre-D1** keyword set, then its **pre-D2**
 * extends rule, then missed `destructor_name` in the shared `DECL_PARENT` set and
 * D1's second gate position. Measured cost of that silence, at full coverage over
 * the three repos the lane pins: **387 MISSING rows and 97.6-99.1% coverage**,
 * where the analyzer was right and truth was wrong on every one.
 *
 * A prose convention cannot hold that line, because nothing checks it. So the
 * contract is DECLARED here and enforced from both directions by
 * `script/m14/cpp-oracle-contract.ts`:
 *
 *   1. every export whose doc comment names the oracle must appear below, so a
 *      new rule written with that same careful comment cannot be forgotten; and
 *   2. every name below must have a CONSUMER in the oracle, so a declared
 *      contract cannot sit there unwired — which is precisely how all four of
 *      these died, and how the next one would have died.
 *
 * Direction 2 is the one that matters. An export nothing calls reads as coverage
 * and measures as nothing, which is the sentence this lane has had to learn
 * repeatedly about inert rules.
 */
export const CPP_ORACLE_CONTRACT: readonly string[] = [
  "macroDeclaredBody",              // #919: a macro-declared BODY is a function body
  "isCppSpelledName",               // D1: one set, three gates, one impossibility
  "extendsTargetName",              // D2: a class definition is never a base
  "qualifiedDeclaratorLeaf",        // the qualified declarator's LEAF is the name
  "templateWrappedDeclaratorName",  // CPPD15/16: a wrapped declarator declares
  "recoveredDeclaredName",          // D4: the name beside an error-recovered declarator
  "specifierDeclaredName",          // D7: a specifier's name is its leaf
  "attributeDisplacedEnumName",     // D7: an enum name the attribute displaced
]

import type { Node } from "web-tree-sitter"
import { ASTEngine } from "./engine"
// SOL-21's shared index fact, reused here for the cpp consumption flag (task-22). The helper is the
// same one the Solidity analyzer reads, so two lanes cannot compute the inheritance-closed member view
// differently; it is cheap (a map build over the index) and only invoked when the flag + a complete
// index are both present.
import { buildResolutionTables } from "./project-index"
// The one file-claim helper (importProjectFile), shared with clean/css/html: it returns a
// project-relative path ONLY when the file exists on disk, because an unconfirmed claim is what
// REFUTES. Used here for the include edges (deep review F2).
import { fileClaimForTarget } from "./file-claim"

/**
 * #919: a MACRO-DECLARED BODY — a call-shaped macro standing as the whole
 * heading of a block, where the pinned cpp grammar read the heading as an
 * `expression_statement` whose terminator is MISSING and left the block as a
 * SIBLING `compound_statement`:
 *
 *   TEST(format_test, enum) { EXPECT_EQ(fmt::format("{}", foo), "0"); }
 *   TEST_CASE("iterator class") { SECTION("copy assignment") { … } }
 *   JSON_INTERNAL_CATCH (out_of_range&) { … }
 *
 * The cpp sibling of #917 (the c lane's macro-wrapped heading). Because no
 * `function_definition` exists, the body was inside NO function scope: its
 * locals published as FILE-SCOPE symbols (`variable j`, `variable it` in
 * nlohmann-json's tests, 1,890 of them across 14 files) and every read in the
 * body was attributed to `global` (7,402 edges).
 *
 * The SHAPE is evidence, not a heuristic: a call-shaped statement at namespace
 * scope is not valid C++, and the MISSING terminator is the grammar's own
 * record of the recovery — a real `;` never produces this node. Both arms are
 * required (the missing terminator AND a sibling block), and the rule is
 * exported so the F5 oracle walks the same evidence rather than a copy of it
 * (#916's lesson: leaving truth behind converts the recovery into fabrication).
 *
 * The caller owns the CONTEXT gate (`enclosingFunctionScope() === null`), which
 * is what keeps the shape honest where it is legal code: inside a function body
 * a call statement followed by a block IS valid C++, and there the enclosing
 * function already owns the reads.
 */
export function macroDeclaredBody(body: Node): {
  heading: Node
  macroName: string
  nameNode: Node
} | null {
  if (!body || body.type !== "compound_statement") return null
  // Step back over the recovery's own separators (the same two siblings the c
  // lane's `wrappedBodyAfter` steps over), then require the heading shape.
  let heading: Node | null = body.previousSibling
  for (let i = 0; heading && i < 2 && (heading.isMissing || heading.type === ";"); i++) {
    heading = heading.previousSibling
  }
  if (!heading || heading.type !== "expression_statement") return null
  let missing = false
  for (let i = 0; i < heading.childCount; i++) {
    const c = heading.child(i)
    if (c && c.isMissing) { missing = true; break }
  }
  if (!missing) return null
  const call = heading.namedChild(0)
  if (!call || call.type !== "call_expression") return null
  const macro = call.childForFieldName("function")
  if (!macro || macro.type !== "identifier") return null
  const macroName = macro.text.trim()
  if (!macroName) return null
  return { heading, macroName, nameNode: macro }
}

/**
 * THE NAME A MACRO-HEADING BODY'S SYMBOL MAY CARRY — an IDENTIFIER, derived from the source.
 *
 * The heading text itself (`TEST_CASE("sectioned body")`, `TEST(my_case, keeps_its_locals)`) was
 * published as the symbol's NAME for three rounds. It cannot be: a name is a graph key, and a
 * property audit over a 45-file draw found **419 of 3,144 edge sources (13%)** carrying quotes,
 * spaces and parentheses — every edge inside a macro-declared body then names a key no consumer
 * can address, and every `contains` row from it dangles.
 *
 * THE SOURCE STILL SUPPLIES A REAL IDENTIFIER, and this is the rule that finds it:
 *   * first argument is an IDENTIFIER            — `TEST(my_case, keeps_its_locals)` -> `my_case`
 *     (the test's own name, which IS what the macro generates a function around);
 *   * first argument is a STRING literal         — `TEST_CASE("sectioned body")` -> `sectioned_body`
 *     (the words are the source's; the underscores are the identifier spelling of a space);
 *   * anything else                              — the MACRO's own name (`TEST_CASE`).
 * The full written form stays on the symbol as `metadata.headingText`, so the evidence is never
 * lost, and `expandedFrom: "macro-heading"` still marks the row as generated.
 *
 * NO REGEX: the sanitisation is a character loop, which is this lane's rule for text work.
 */
export function macroHeadingIdentifier(rec: { heading: Node; macroName: string }, fallback: string): string {
  const call = rec.heading.namedChild(0)
  const args = call && call.type === "call_expression" ? call.childForFieldName("arguments") : null
  let first: Node | null = args ? args.namedChild(0) : null
  if (!first) {
    // THE OTHER SPELLING: `TEST(Suite, Name) { … }` parses as a `function_definition` whose DECLARATOR
    // is the macro and whose "parameters" are the macro's arguments, so the name is the first
    // parameter's own identifier. (Reading only the call_expression shape left this spelling named
    // after the macro alone — measured on the fixture before this branch existed.)
    const findDecl = (n: Node, depth = 0): Node | null => {
      if (depth > 4 || !n) return null
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (!c) continue
        if (c.type === "function_declarator") return c
        const deep = findDecl(c, depth + 1)
        if (deep) return deep
      }
      return null
    }
    const decl = findDecl(rec.heading) ?? (rec.heading.type === "function_definition" ? rec.heading : null)
    const params = decl?.childForFieldName?.("parameters") ?? null
    const p0 = params ? params.namedChild(0) : null
    if (p0 && p0.type === "parameter_declaration") first = p0.childForFieldName?.("declarator") ?? p0.namedChild(0)
    else if (p0) first = p0
  }
  const macro = rec.macroName.trim()
  if (!first) return macro || fallback
  // `type_identifier` IS IN THE LIST because that is what the parser calls a macro argument standing
  // in a parameter slot: `TEST(my_case, keeps_its_locals)` reads the two arguments as
  // `parameter_declaration(type_identifier)`, and refusing the shape by its node name published the
  // macro's own name instead of the test's (measured on the fixture before this line).
  if (first.type === "identifier" || first.type === "field_identifier" || first.type === "type_identifier") {
    const t = String(first.text ?? "").trim()
    return t.length > 0 ? t : macro || fallback
  }
  if (first.type === "qualified_identifier") {
    const t = String(first.text ?? "").trim()
    const leaf = t.slice(t.lastIndexOf("::") + 2).trim()
    return leaf.length > 0 ? leaf : macro || fallback
  }
  if (first.type === "string_literal") {
    let out = ""
    let lastUnderscore = false
    for (const ch of String(first.text ?? "")) {
      const isWord = (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || (ch >= "0" && ch <= "9")
      if (isWord) { out += ch; lastUnderscore = false }
      else if (!lastUnderscore && out.length > 0) { out += "_"; lastUnderscore = true }
    }
    // Trailing underscores are stripped by index, not by regex: `out` was just built by the
    // loop above, so its tail is known to be underscores only.
    while (out.length > 0 && out[out.length - 1] === "_") out = out.slice(0, -1)
    if (out.length === 0) return macro || fallback
    if (out[0] >= "0" && out[0] <= "9") out = "_" + out
    return out
  }
  return macro || fallback
}

/**
 * #919: the text the source WRITES for a macro invocation — from the macro's
 * name to the close of its own top-level paren group.
 *
 * Structural slicing is not enough here, and that is measured, not assumed:
 * where recovery swallows the body (and the next heading) into an argument list,
 * `arguments.endIndex` runs far past the heading — nlohmann's
 * `unit-serialization.cpp` has a `TEST_CASE_TEMPLATE(...)` statement spanning
 * lines 169..186 whose real body is left as a SIBLING at 187, so a slice to the
 * argument list's end publishes the body as the definition's NAME. Matching the
 * paren group instead yields exactly what the source writes:
 * `TEST_CASE_TEMPLATE("serialization for extreme integer values", T, int32_t,
 * uint32_t, int64_t, uint64_t)`.
 *
 * The scan skips string/char literals and comments (either can carry parens),
 * is bounded, and REFUSES (null) when the group never closes, when a `{`/`}`/`;`
 * appears before the opening paren (the invocation is not there at all), or when
 * the cap is hit — a heading that cannot be read is never published damaged.
 */
// Character classes as code-point comparisons, not regexes: the M49.R2 census
// keeps every regex in the analyzers accounted for, and an identifier test is
// not worth an entry (the project's direction is fewer text rules, not more).
function isIdentifierChar(code: number): boolean {
  return (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95
}

/**
 * #919: join a multi-line heading into ONE name without touching in-line
 * spacing. Only a line break (with the horizontal whitespace around it) becomes
 * a single space, so a single-line heading is returned byte-for-byte and a
 * string literal inside it (`TEST_CASE("a  b")`) keeps its own text exactly.
 */
function joinHeadingLines(text: string): string {
  let out = ""
  let i = 0
  while (i < text.length) {
    const c = text[i]
    if (c === "\n") {
      while (out.length > 0 && (out[out.length - 1] === " " || out[out.length - 1] === "\t" || out[out.length - 1] === "\r")) out = out.slice(0, -1)
      out += " "
      i++
      while (i < text.length && (text[i] === " " || text[i] === "\t" || text[i] === "\r")) i++
      continue
    }
    out += c
    i++
  }
  return out.trim()
}

/**
 * D17, the arm for a return type the grammar REJOINED to the name. With a macro
 * standing before the return type the grammar cannot place the type and splices it
 * onto the declared name as extra qualifier segments joined by an EMPTY `::`
 * token:
 *
 *     DOCTEST_INTERFACE String operator+(const String& lhs, const String& rhs);
 *     //  function_declarator > qid[ns String, ``, operator_name operator+]
 *
 * `qualifiedDeclaratorLeaf` — which reads that same evidence to split NAME from
 * OWNER — reports the join as phantom by returning `scopeQid: null`. When it does,
 * the qid's own text before the name leaf IS the displaced type, spelled the way
 * the source wrote it. A REAL join (`bool Provider::parse(int)`) returns undefined:
 * nothing was displaced, and that prefix is an owner, not a type.
 */
function phantomQualifierType(nameField: Node | null): string | undefined {
  if (!nameField || nameField.type !== "qualified_identifier") return undefined
  const leaf = qualifiedDeclaratorLeaf(nameField)
  if (!leaf || leaf.scopeQid !== null) return undefined
  const type = collapseSpaces(nameField.text.slice(0, leaf.nameNode.startIndex - nameField.startIndex))
  return type || undefined
}

/**
 * The DECLARED type a `type` field states, with the decorator peeled. The grammar
 * splits the two itself when it can, and says so with a node name:
 *
 *   LIB_API  void Shutdown();           ->  macro_prefixed_type_specifier
 *   DOCTEST_INTERFACE bool operator==()      [macro_specifier LIB_API,
 *                                             primitive_type void/bool]
 *
 * so the type is the specifier's NON-MACRO children's text, JOINED — and joined
 * through `collapseSpaces` because the pieces are separate nodes whose source spacing
 * is the author's alignment (`unsigned` `long` `long` written with padding or across
 * lines), and `returnType` is an overload-resolution input rather than a display
 * field. Returns undefined when nothing but the decorator is there.
 *
 * ONTOLOGY/D17. Reading the whole node verbatim published the MARKER as the type.
 * Measured on the two pinned C++ corpora: **87
 * published `returnType` values are the marker**, e.g.
 * `cpp-sample/include/benchmark/benchmark_api.h` `returnType:
 * "BENCHMARK_EXPORT void"` for `Shutdown` and `returnType: "BENCHMARK_EXPORT"`
 * for `GetBenchmarkVersion` (the declared types are `void` and `std::string`).
 * The out-of-line definition of the same function in `src/benchmark.cc` publishes
 * `void`, so ONE C++ function carried two different return types in one index —
 * not a display slip, because `returnType` is an overload-resolution input and a
 * consumer comparing the two rows sees a contradiction. When the marker is all
 * the node carries the answer is `undefined`: the field is omitted rather than
 * filled with a name that is not a type.
 *
 * ONE READER, and the reconciliation of two. The lane's ontology round wrote this
 * rule a SECOND time as a private method of the same name, with its own reader for
 * the `type` field (`macroNames`-gated, so a macro the file defines LATER was still
 * published as a type). Both were live in their own trees and neither tree could
 * see the other; on the reconciled tree the method had no callers left, so it was
 * removed and its measurement — the 87 counts above — moved HERE, onto the reader
 * that actually runs. `returnType` is an overload-resolution input, so two readers
 * of it is two answers to one question, which is the same defect D19's parameter
 * signature had.
 */
function specifierTypeText(specifier: Node): string | undefined {
  const parts: string[] = []
  for (let i = 0; i < specifier.namedChildCount; i++) {
    const c = specifier.namedChild(i)
    if (c && c.type !== "macro_specifier") parts.push(c.text)
  }
  return collapseSpaces(parts.join(" ")) || undefined
}

/**
 * #924: C++ keywords that name a BUILTIN TYPE. As in the C lane
 * (`C_SPECIFIER_KEYWORDS`), a callee spelled with one of these is a functional
 * cast, never a call: the language has no identifier by that name, so publishing
 * a `calls` edge to it is a fabrication no consumer can resolve. Contextual
 * keywords are deliberately ABSENT — `final`, `override`, `import` and friends
 * are legal identifiers and remain callable.
 */
export const CPP_BUILTIN_TYPE_KEYWORDS: Set<string> = new Set([
  "void", "bool", "char", "char8_t", "char16_t", "char32_t", "wchar_t",
  "short", "int", "long", "float", "double", "signed", "unsigned", "auto",
])

/**
 * Standard library typedefs that are MANDATED to name non-class types.
 *
 * ISO 14882 names these in `<cstdint>` / `<cstddef>`, and every one of them is
 * required to be an integer type (or, for `nullptr_t`, the type of `nullptr`) —
 * so a name spelled this way can NEVER be a class being constructed, in any
 * translation unit that includes the standard header, and the standard reserves
 * the spellings against redeclaration. They are not KEYWORDS (`isCppSpelledName`
 * is right to pass them: `size_t x;` is a real declaration), which is why the
 * `instantiates` gate needs this set of its own — the D1 keyword funnel cannot
 * see them.
 *
 * MEASURED, this is what the set is for: `auto* v = new uint8_t[5];` in
 * cpp-example's `tests/src/unit-deserialization.cpp:551` published
 * `instantiates -> uint8_t` — an array of integers, not a constructed class.
 * One row corpus-wide (21 `instantiates` rows over 465 files), and a target no
 * store can ever resolve to a class symbol, so it is the same impossibility the
 * D1 ruling names, reached through a name the keyword set cannot spell.
 *
 * The DELIBERATELY absent classes are the same as D1's: no `std::`-qualified
 * aliases (`string`, `vector`) are here, because those are class types and a
 * consumer with an index may well resolve them.
 */
export const CPP_NON_CLASS_STANDARD_TYPES: Set<string> = new Set([
  // <cstdint> exact-width
  "int8_t", "int16_t", "int32_t", "int64_t", "uint8_t", "uint16_t", "uint32_t", "uint64_t",
  // <cstdint> least/fast variants
  "int_least8_t", "int_least16_t", "int_least32_t", "int_least64_t",
  "uint_least8_t", "uint_least16_t", "uint_least32_t", "uint_least64_t",
  "int_fast8_t", "int_fast16_t", "int_fast32_t", "int_fast64_t",
  "uint_fast8_t", "uint_fast16_t", "uint_fast32_t", "uint_fast64_t",
  // <cstdint> pointer-width and widest
  "intptr_t", "uintptr_t", "intmax_t", "uintmax_t",
  // <cstddef>
  "size_t", "ptrdiff_t", "nullptr_t",
])

/**
 * D1: EVERY C++ keyword, ISO 14882 [lex.name] through C++23, plus the standard
 * preprocessor operators. #924 enumerated one class of impossible callee — a
 * builtin TYPE keyword, 17 sites over two corpora — and closed it. The full-corpus
 * register then found the class is much larger and the enumeration was the defect,
 * not the fix: **5,496 `calls` edges to keywords** over 1,502 real C++ files,
 * led by `static_cast` (4,812) and `reinterpret_cast` (472), and including
 * `if` (25), `for` (4) and `switch` (6) as CALL TARGETS — a control-flow keyword
 * is not a callee in any language, so those are not a near-miss but a fabrication
 * with no reading at all. Measured per name in
 * `validation/m14/results/archive/cpp-defect-register.json`.
 *
 * The ruling is the C lane's (`C_KEYWORDS`), and it is the same sentence: C++ has
 * no identifier spelled `static_cast`, so a name that is spelled that way names
 * nothing a consumer can resolve, at ANY extraction point — call target, `uses`
 * target, or declared symbol name. One set, three gates, one impossibility.
 *
 * Why the shapes reach here at all: the grammar classifies a cast's operator as
 * an `identifier` callee (`static_cast<int>(x)` is
 * `call_expression[function=template_function[name=identifier(static_cast)]]`),
 * and its ERROR recovery manufactures `call_expression` nodes out of statements
 * whose head is a keyword. The recovery is real; the NAME it yields is not.
 *
 * Contextual keywords are deliberately ABSENT — `final`, `override`, `import`,
 * `concept`(as an identifier is reserved in C++20 but the analyzer's corpora
 * never spell a callable that way), `requires`, `co_await` keep their legal-
 * identifier readings. `operator` is present but only as the EXACT spelling:
 * `operator=`, `operator()` and `operator[]` are ordinary C++ function names and
 * are not in this set, so the analyzer's operator overloads are untouched.
 */
export const CPP_KEYWORDS: Set<string> = new Set([
  // declarations, types, specifiers
  "alignas", "auto", "bool", "char", "char8_t", "char16_t", "char32_t", "class",
  "const", "consteval", "constexpr", "constinit", "decltype", "double", "enum",
  "explicit", "export", "extern", "float", "friend", "inline", "int", "long",
  "mutable", "namespace", "register", "short", "signed", "static", "struct",
  "template", "thread_local", "typedef", "typeid", "typename", "union",
  "unsigned", "using", "virtual", "void", "volatile", "wchar_t",
  // control flow
  "break", "case", "catch", "co_await", "co_return", "co_yield", "continue",
  "default", "do", "else", "for", "goto", "if", "return", "switch", "throw",
  "try", "while",
  // expressions — the CAST family is what #924's type-only set missed
  "const_cast", "delete", "dynamic_cast", "new", "noexcept", "nullptr",
  "reinterpret_cast", "sizeof", "static_assert", "static_cast", "this", "true",
  "false", "operator", "requires", "concept",
  // access
  "private", "protected", "public",
  // alternative tokens (ISO 14882 [lex.digraph], [lex.alternative])
  "and", "and_eq", "bitand", "bitor", "compl", "not", "not_eq", "or", "or_eq",
  "xor", "xor_eq",
  // implementation-reserved spellings and the standard preprocessor operators.
  // None of these is a user-spellable identifier either, and each was measured
  // producing an edge on the corpora (`defined` 34, `__has_include` 42,
  // `__has_cpp_attribute` 6).
  "defined", "__has_include", "__has_cpp_attribute", "asm", "__asm", "__asm__",
  "__declspec", "__attribute__", "__attribute", "__inline", "__inline__",
  "__forceinline", "__restrict", "__restrict__", "__extension__", "__typeof__",
  "__typeof", "__cdecl", "__stdcall", "__thiscall", "__vectorcall", "__int8",
  "__int16", "__int32", "__int64", "__forceinline__", "__declspec__",
  "__builtin_offsetof", "__builtin_va_arg", "__builtin_types_compatible_p",
  "__func__", "__FUNCTION__", "__PRETTY_FUNCTION__",
])

/**
 * D1 (second gate position): is this text a name C++ can spell?
 *
 * Exported because the F5 oracle must answer the SAME question with the SAME set
 * — #916's lesson (leaving truth behind converts a recovery into a fabrication).
 * Kept as a function rather than inlined at the three call sites so the
 * membership test and its justification live in one place.
 */
export function isCppSpelledName(text: string | null | undefined): boolean {
  if (!text) return false
  return !CPP_KEYWORDS.has(text)
}

/**
 * V3 (#924 NAME SURFACE, cpp): IS THIS PUBLISHED SYMBOL NAME A NAME?
 *
 * A function/method symbol's `name` is what every consumer keys on — the arbiter's
 * qualified-name match, the bare-name `count = 1` strategy, `bb_graph`'s node label,
 * `contains`'s member list. So a `name` that is not a NAME is not a cosmetic defect:
 * it is a published identifier nothing can ever match.
 *
 * THE DEFECT THIS EXISTS FOR, MEASURED. `nlohmann-json/include/nlohmann/detail/input/
 * input_adapters.hpp` is a class member with a `#if defined(__cpp_lib_concepts) …`
 * block INSIDE the class body:
 *
 *     static constexpr bool iterator_is_contiguous =
 *         (std::is_same<IteratorType, SentinelType>::value || std::sized_sentinel_for<SentinelType, IteratorType>)
 *
 * The grammar ERROR-recovers that `#if` block into a `declaration`, and the pre-fix
 * analyzer read the parenthesised expression as a declarator and published a METHOD
 * named `"sized_sentinel_for<SentinelType, IteratorType>"` — a TEMPLATE-ID source
 * slice, with a space where the template argument list's comma is. Published, it is a
 * member no consumer can name, and `verify-name-surface-924`'s V3 flags it as what it
 * is: a whitespace-containing symbol name.
 *
 * THE RULE, AND WHY IT IS NOT A FILTER ON THE GATE'S RULE. The gate's V3 tests for
 * WHITESPACE, and a whitespace test would also reject two legitimate C++ spellings —
 * `operator new` and the user-defined-literal form `operator"" _km` — so this
 * predicate is stated in the LANGUAGE's terms instead:
 *
 *   * an `operator` name is a name, whatever it contains: `operator<`, `operator<<`,
 *     `operator<=>`, `operator new`, `operator"" _km`. The prefix is the claim.
 *   * otherwise a C++ identifier is `[A-Za-z_~][A-Za-z0-9_]*` (the `~` for a
 *     destructor's source spelling `~lexer`). It contains NO whitespace and NO angle
 *     bracket, because neither can appear in an identifier. A "name" that holds one is
 *     a multi-token SOURCE SLICE that a recovery path mistook for a declarator.
 *
 * DECLINING IS THE PUBLICATION RULE, NOT A POST-FILTER: the caller does not publish the
 * symbol at all, exactly as `calleeLeafNode` publishes no `calls` edge for a callee the
 * language cannot spell (#924) and D21 publishes no symbol for an unnamed scope. An
 * unnamed construct has no name; inventing one from source text is the fabrication this
 * lane's gates exist to prevent.
 */
export function isPublishableFunctionName(name: string | null | undefined): boolean {
  if (!name) return false
  // NO REGEX: src/ast is held to `script/m14/no-regex-gate.sh` — regex over source
  // text matches comments and string literals, misses nested syntax and breaks
  // silently on the next grammar version, so every analyzer predicate must be
  // stated in character/image terms or read off the AST. These two tests are the
  // predicate's own declaration: an `operator` name is a name by its PREFIX; every
  // other C++ identifier starts with a letter, `_` or `~` and continues with those
  // plus digits. Both are O(length) scans over the string the analyzer already
  // holds, with no pattern compilation and no backtracking.
  if (name.startsWith("operator")) return true
  const isStart = (c: number): boolean =>
    (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 /* _ */ || c === 126 /* ~ */
  const isContinue = (c: number): boolean => isStart(c) || (c >= 48 && c <= 57)
  if (!isStart(name.charCodeAt(0))) return false
  for (let i = 1; i < name.length; i++) if (!isContinue(name.charCodeAt(i))) return false
  return true
}

/**
 * KAD2/TSD2: ARE TWO web-tree-sitter NODES THE SAME NODE?
 *
 * **Never with `===`.** Every `childForFieldName`/`namedChild`/`namedChildren` access returns a
 * FRESH wrapper object around the underlying node, so two wrappers describing the SAME node are
 * `===`-false and a wrapper-identity comparison can only ever be false — a guard written with it is
 * DEAD, and it silently does whatever the un-guarded path does.
 *
 * MEASURED, and not hypothetical — and its FIRST example was wrong in this very file, which is why
 * it is replaced here rather than trusted. The `for_range_loop` branch was written believing that
 * node's `type` field was the RANGE EXPRESSION and its `declarator` field the BODY, i.e. that the
 * two fields had to be EXCLUDED and the first two non-field named children read instead. The pinned
 * grammar was then PROBED directly (2026-11-17, the shipped parser): `for (Widget w : widgets())`
 * reports `type` = type_identifier `Widget` and `declarator` = identifier `w` — the fields name
 * exactly what their names say, so the exclusion dropped the type and the name and the written-type
 * table learned NOTHING for a range-for. Written with `===`, the exclusion guard was dead and the
 * positional scan accidentally produced the right pair; the KAD2 fix made the guard real and the
 * branch became a live gap (`cpp-receiver-wave-verify` measured 5 of 6 shapes). The branch now READS
 * the fields, with the positional scan kept only as a fallback for a grammar whose fields really do
 * point at the range expression and the body.
 *
 * A node's identity is its SPAN: two wrappers describing the same bytes describe the same node.
 * `type` is compared too, because a zero-width node (a missing field) can share a span with its
 * neighbour and only the kind tells them apart.
 */
export function sameTsNode(a: any, b: any): boolean {
  if (!a || !b) return false
  return a.type === b.type && a.startIndex === b.startIndex && a.endIndex === b.endIndex
}

/**
 * ONTOLOGY/D23: is this declaration a PURE VIRTUAL — `virtual T f(...) = 0;`?
 *
 * The member a pure virtual declares is the C++ spelling of an interface
 * operation ([class.abstract]), so this predicate is the substrate both
 * `metadata.isPureVirtual` / `metadata.isAbstract` and any `implements` reading
 * rest on. It is exported so the lane's probes and its oracle can ask the same
 * question of the same node, per #916: a second copy of a rule is a second
 * answer, and the two cancelling out of every count is how the CPPD15
 * self-agreeing `uses num_bits` survived a year of gates.
 *
 * TWO SHAPES, because the grammar produces two, and they occur in the same
 * corpus in the same file:
 *
 *     field_declaration [declarator=function_declarator type=primitive_type]
 *       virtual, primitive_type "bool", function_declarator …          <- `0` direct
 *
 *     declaration [declarator=init_declarator type=primitive_type]
 *       virtual, primitive_type "bool",
 *         init_declarator [declarator=function_declarator value=number_literal]
 *                                                                        <- `0` nested
 *
 * The discriminator is the `= 0` INITIALISER, read off the `value` FIELD of an
 * `init_declarator` (or, in the first shape, off the declaration's own direct
 * children) — never a text shape, because a recovery moves text and the
 * `init_declarator`'s `value` field is what the grammar states.
 *
 * The declarator must be a `function_declarator` in BOTH shapes. A member
 * variable initialised to zero (`virtual int x = 0;`) is not a pure virtual, and
 * a rule that only looks for the literal `0` cannot tell the two apart.
 *
 * The pinned fork DOES declare a `pure_virtual_clause` rule — in
 * `grammars/tree-sitter-cpp/grammar.js` it is `pure_virtual_clause`, a three-token
 * sequence of `=`, the grammar's zero-literal token and `;`, quoted here in words
 * because writing the token the way the grammar file writes it puts a slash-delimited
 * run in THIS comment, and this file's own D6 contract is that it uses no regular
 * expression (see `collapseSpaces` for what that costs when it is forgotten).
 * It is reachable only from `inline_method_definition` and
 * `constructor_or_destructor_definition`, and over the two pinned corpora the
 * fork produced **0** of them while producing 7 pure virtuals in the shapes
 * above. A reader that watches for `pure_virtual_clause` therefore sees nothing,
 * which is exactly what `script/cpp-review/language-shape-census.ts`'s
 * `pure_virtual_in_inherited_class` probe did before ONTOLOGY/D23 — see that file.
 */
export function cppPureVirtualDeclaration(node: Node | null | undefined): boolean {
  if (!node) return false
  if (node.type !== "declaration" && node.type !== "field_declaration" && node.type !== "function_definition") return false
  // shape 1: the declarator IS the function declarator, so the `= 0` is a direct child
  const direct = node.childForFieldName?.("declarator")
  if (direct?.type === "function_declarator" && hasZeroLiteralChild(node)) return true
  // shape 2: the declarator is an `init_declarator` whose VALUE is the `0`
  for (let i = 0; i < node.namedChildCount; i++) {
    const c = node.namedChild(i)
    if (!c || c.type !== "init_declarator") continue
    const value = c.childForFieldName?.("value")
    const inner = c.childForFieldName?.("declarator")
    if (value?.type === "number_literal" && value.text.trim() === "0" && inner?.type === "function_declarator") return true
  }
  return false
}

/** A `0` among this node's DIRECT children — shape 1 of `cppPureVirtualDeclaration`.
 *  `fieldDeclaration`/`init_declarator` also satisfy this, so the caller pairs it
 *  with the `declarator` FIELD test; that pairing is the whole rule. */
function hasZeroLiteralChild(node: Node): boolean {
  for (let i = 0; i < node.childCount; i++) {
    const child = node.child(i)
    if (child && child.type === "number_literal" && child.text.trim() === "0") return true
  }
  return false
}

/**
 * ONTOLOGY `exports`: is this macro SPELLING a shared-library EXPORT marker?
 *
 * C++ before C++20 has no `export` keyword, so the construct that means "this
 * declaration is part of the library's public ABI" is a CONVENTION, written as a
 * macro in the declaration-specifier position:
 *
 *     BENCHMARK_EXPORT void Shutdown();                    <- exported
 *     BENCHMARK_ALWAYS_INLINE std::string join(int);       <- decorated, not exported
 *     typedef void* HANDLE;                                <- an all-caps TYPE, not a macro
 *
 * Measured on the two pinned C++ corpora (128 admitted files, 267 distinct node
 * types): 102 `macro_prefixed_type_specifier` sites and 16 macro-decorated
 * class/struct heads. Reading "an all-caps identifier in type position" as the
 * export marker would have fired on all 118 and been wrong on 44 of them —
 * `BENCHMARK_ALWAYS_INLINE` 17, `BENCHMARK_UNUSED` 4, `HANDLE` 3, `DWORD` 3,
 * `BENCHMARK_NORETURN` 2, `WORD` 2 and the rest. An `exports` edge pointing at
 * `BENCHMARK_ALWAYS_INLINE` asserts an ABI fact that is false, and a fabricated
 * edge is counted as unexplained and poisons `bb_graph`.
 *
 * So the marker is decided on the macro's own NAME, and on underscore-delimited
 * COMPONENTS rather than a substring. `BENCHMARK_EXPORT` -> `EXPORT` yes;
 * `BENCHMARK_ALWAYS_INLINE` -> `ALWAYS`, `INLINE` no; `HANDLE` -> `HANDLE` no.
 * The component set is what a compiler-generated export header spells —
 * `CMAKE_CXX_VISIBILITY_PRESET`/`__declspec(dllexport)` wrappers are named
 * `*_EXPORT`, `*_API`, `*_DLLEXPORT` or `*_VISIBILITY` in every generator this
 * lane can name (CMake `generate_export_header`, autotools `-export-symbols`,
 * abseil's `ABSL_EXPORT`).
 *
 * WHAT THE EDGE ASSERTS, precisely: source = the DECLARED name, target = the
 * macro **as written**, `metadata.exportMacro` = the same spelling. That is a
 * syntactic fact read from a `macro_specifier` node, so `confidence` is 1.0 and
 * the inference (this macro means "exported") is carried by the rule and stated
 * here rather than smuggled into the number. The C lane states it the same way
 * (`module_export` + `exportMacro`, confidence 1.0).
 *
 * Exported for the same reason `isCppSpelledName` and `extendsTargetName` are: a
 * second copy of this rule is a second answer, and the two sides cancelling out
 * of every count is how a wrong edge survives a year of gates (#916).
 */
export const CPP_EXPORT_MARKER_COMPONENTS: ReadonlySet<string> = new Set([
  "EXPORT", "EXPORTS", "EXPORTABLE", "DLLEXPORT", "API", "VISIBILITY", "PUBLIC_API",
])

// The `_`-delimited components of a macro spelling — pure String, no regex (D6).
// (`//` and not `/** … */`: D6 is a character test that counts a slash-delimited run
// wherever the preceding non-space character is in its position set, so a ONE-LINE
// doc comment's own delimiters read as a regex literal. That is a limitation of D6
// rather than of the code, and it is recorded rather than worked around by making the
// detector weaker.)
function identifierComponents(text: string): string[] {
  const out: string[] = []
  let cur = ""
  for (let i = 0; i <= text.length; i++) {
    const c = i < text.length ? text.charCodeAt(i) : 95
    if (c === 95) {
      if (cur) out.push(cur)
      cur = ""
      continue
    }
    cur += text[i]
  }
  return out
}

export function cppExportMarker(macro: string | null | undefined): boolean {
  if (!macro) return false
  const comps = identifierComponents(macro.trim())
  if (comps.length === 0) return false
  for (const c of comps) if (CPP_EXPORT_MARKER_COMPONENTS.has(c)) return true
  return false
}

/**
 * D4: the name the SOURCE writes for a declarator whose `declarator` field the
 * grammar's ERROR recovery displaced — or `null` when the field cannot be read
 * at all, which means nothing is published.
 *
 * A macro access-specifier label is legal C++ and has no node type:
 *
 *   JSON_PRIVATE_UNLESS_TESTED:              <- nlohmann/json.hpp:36
 *     /// iterator as signed integer type
 *     difference_type m_it = (…min)();       <- the REAL declaration
 *
 * The grammar reads the label as a `type`, so the declarator field lands on the
 * TYPE, and the real name is pushed into an adjacent ERROR:
 *
 *   field_declaration [ERR] [type=type_identifier(LABEL), ERROR(":"), comment,
 *                        declarator=field_identifier(difference_type),
 *                        ERROR(identifier(m_it)), "=", init, ";"]
 *
 * The analyzer read the declarator field faithfully and published a `property`
 * named `difference_type` — a name that is a TYPE, colliding with the real
 * `using difference_type = std::ptrdiff_t;` alias in the same class (which is
 * what produced a duplicate `contains` edge), while the declaration that
 * actually exists, `m_it`, was absent from the graph entirely. 10 sites over
 * 1,722 real C++ files; 5 of them are this exact shape with a real, recoverable
 * name.
 *
 * The ruling is that the recovery record is EVIDENCE, not noise. A declarator
 * immediately followed by an ERROR that holds exactly one bare identifier, at a
 * later offset, is the grammar's own account of where the name went. Two
 * deliberate narrownesses keep it from becoming a guess:
 *
 *   - the ERROR must hold EXACTLY ONE named child, and it must be a bare
 *     `identifier` — an expression, a member access or a nested declarator is
 *     soup, and a name is not read out of soup;
 *   - the recovered name must still be a name C++ can spell (`isCppSpelledName`),
 *     which disposes of the `>::value, int >::type = 0 >` template-soup sites
 *     whose ERROR holds `int`.
 *
 * When there is no such identifier the declarator names nothing, and `null` here
 * means the caller publishes no symbol — the C-family CGD19 rule, applied where
 * the grammar has told us outright that it does not know.
 *
 * Exported for the F5 oracle, for #916's reason.
 *
 * The node passed in is the DECLARATION (`field_declaration` / `declaration`);
 * the rule reads the `declarator` field off it and looks at THAT node's
 * siblings, because the displaced name sits beside the declarator inside the
 * declaration — not beside the declaration itself.
 */
export function recoveredDeclaredName(declNode: Node): Node | null {
  if (!declNode.hasError) return null
  const declared: Node | null = declNode.childForFieldName?.("declarator") ?? null
  if (!declared) return null
  let next: Node | null = declared.nextSibling
  // Step over the separators the recovery leaves between the two.
  while (next && (next.isMissing || !next.isNamed)) next = next.nextSibling
  if (!next || next.type !== "ERROR" || next.namedChildCount !== 1) return null
  const inner: Node | null = next.namedChild(0)
  if (!inner || inner.type !== "identifier") return null
  if (inner.startIndex <= declared.startIndex) return null
  if (!isCppSpelledName(inner.text)) return null
  return inner
}

/**
 * D7, arm A: the declared name of a `class`/`struct`/`union` specifier, read from
 * the grammar's `name` FIELD rather than from a direct `type_identifier` child.
 *
 * `findChild(node, "type_identifier")` is a DIRECT-child scan, so a name the
 * grammar hands over as a `qualified_identifier` was invisible to it and the class
 * published as `anonymous` — the analyzer's deliberate no-name sentinel, so the
 * row was not merely wrong but ambiguous with the sentinel. Measured 26 sites over
 * 1,722 real C++ files, all of the same legal C++ shape:
 *
 *   template <>
 *   struct fmt::formatter<explicitly_convertible_to_std_string_view>
 *       : formatter<std::string_view> { auto format(…) const; };
 *   //  -> class "anonymous" + method format owner=anonymous
 *   //     while three sibling `formatter` classes publish correctly
 *
 * A `class_specifier` DOES have a qualified name — an explicit specialization names
 * the template it specializes — so the rule is the CPPD1 leaf: the last `::`
 * segment, which is `formatter`. This is the same problem CPPD1's existing
 * `template_type` fallback was written for; a `qualified_identifier` is that
 * problem arriving by a different route, and the two now share one descent.
 *
 * Returns null when nothing legible is there, so the caller can refuse rather than
 * invent. Exported for the F5 oracle (#916's reason).
 */
export function specifierDeclaredName(spec: Node): string | null {
  const leafOf = (n: Node | null, depth = 0): string | null => {
    if (!n || depth > 8) return null
    if (n.type === "type_identifier" || n.type === "identifier") {
      return isCppSpelledName(n.text) ? n.text : null
    }
    if (n.type === "template_type") {
      const tn: Node | null = n.childForFieldName?.("name") ?? null
      if (tn) return leafOf(tn, depth + 1)
      const lt = n.text.indexOf("<")
      return lt > 0 ? n.text.slice(0, lt).trim() : null
    }
    if (n.type === "qualified_identifier") {
      // right-leaning: qualified_identifier[ns X, ::, qualified_identifier[…, type_identifier]]
      return leafOf(n.namedChild(n.namedChildCount - 1), depth + 1)
    }
    return null
  }
  const nameField: Node | null = spec.childForFieldName?.("name") ?? null
  if (nameField) {
    if (nameField.type === "type_identifier" || nameField.type === "identifier") {
      return isCppSpelledName(nameField.text) ? nameField.text : null
    }
    if (nameField.type === "qualified_identifier" || nameField.type === "template_type") {
      return leafOf(nameField)
    }
  }
  return null
}

/**
 * D7, arm B: the declared name of an `enum` whose `name` field holds a C++23
 * attribute instead — `enum class [[=fmt::as_identifiers]] color { … }`.
 *
 * **An `enum_specifier` has no qualified name in C++.** `enum class ns::E` is not
 * valid C++; you write `namespace ns { enum class E; }`. So a `::`-qualified path
 * sitting in an enum's `name` slot is the grammar's account of something else, and
 * the measurement says what: 22 sites over 1,722 real C++ files, every one of them
 * this attribute, and every one of them published as `anonymous` while the real
 * name was pushed into the enclosing declaration:
 *
 *   declaration [ERR] [type=enum_specifier declarator=init_declarator]
 *     enum_specifier [ERR] [name=qualified_identifier] "enum class [[=fmt::as_identifiers"
 *       ERROR [ERR] "[[="
 *       qualified_identifier "fmt::as_identifiers"     <- the ATTRIBUTE, in the name slot
 *     ERROR [ERR] "]]"
 *     init_declarator [declarator=identifier value=initializer_list] "color { … }"
 *       identifier "color"                              <- the REAL declared name
 *
 * The rule is deliberately narrow, because the alternative is a guess: the name
 * field must be a `qualified_identifier` (the disqualifying evidence), the parent
 * must be a declaration, and the declaration's declarator must be an
 * `init_declarator` whose own declarator is a bare `identifier`. Anything less and
 * the answer is null, and the caller publishes no name rather than the attribute's.
 *
 * The same identifier is the reason the declaration branch must NOT also publish it
 * as a `variable`: the recovery displaced the enum's name, and publishing it twice
 * is how `fmt/test/enum-test.cc:24` ended up with both `variable "color"` and
 * `enum "anonymous"`. Exported for the F5 oracle.
 */
export function attributeDisplacedEnumName(enumSpec: Node): string | null {
  // The discriminator is NOT the spelling of the attribute — it is where the
  // declaration put the real name. Both attribute spellings were measured and they
  // reach the analyzer differently:
  //
  //   [[=fmt::as_identifiers]]  -> name field = qualified_identifier("fmt::as_identifiers")
  //   [[=as_identifiers]]       -> name field = type_identifier("as_identifiers")
  //
  // so a test on the name field's TYPE catches one and misses the other — and the
  // first cut of this fix did exactly that, publishing `enum as_identifiers` while
  // the real name `color` went out as a phantom variable. What both shapes share is
  // that the grammar could not place the enum and read the rest of the declaration
  // as a brace-initialized VARIABLE: the real name is a bare `identifier` in the
  // enclosing declaration's `init_declarator`, starting after the enum's own end.
  // That is the evidence, and it is what the rule reads.
  //
  // The narrowness is what keeps it from being a guess: the parent must be a
  // declaration, the declarator must be an `init_declarator`, its declarator must be
  // a bare `identifier`, and that identifier must start after the enum node ends. A
  // well-placed `enum class E : int { … };` is an `enum_specifier` in statement
  // position with no enclosing declaration, so it cannot match.
  const decl: Node | null = enumSpec.parent ?? null
  if (!decl || (decl.type !== "declaration" && decl.type !== "field_declaration")) return null
  const outer: Node | null = decl.childForFieldName?.("declarator") ?? null
  if (!outer || outer.type !== "init_declarator") return null
  const id: Node | null = outer.childForFieldName?.("declarator") ?? null
  if (!id || id.type !== "identifier") return null
  if (id.startIndex <= enumSpec.endIndex) return null
  return isCppSpelledName(id.text) ? id.text : null
}

/**
 * #924: the NAME and the OWNER of a `qualified_identifier` standing as a
 * declarator's own name. The grammar splits two very different shapes into the
 * SAME node, and the separator token is what tells them apart:
 *
 *   `void MyClass::method(int)`
 *     qid[ns MyClass, `::`, identifier method]                  REAL join
 *   `FMT_API std::system_error vwindows_error(int)`
 *     qid[ns std, `::`, qid[ns system_error, ``, identifier vwindows_error]]
 *                                                      PHANTOM join ("")
 *
 * With a macro standing before the return type, the grammar cannot place the
 * type and rejoins it to the name as extra qualifier segments — separated by
 * whitespace only, which is why the qid's separator slot carries a `::` token
 * with EMPTY text. A real scope join always carries the token itself.
 *
 * Reading the outer qid's last segment as the name (the old rule) published
 * `system_error vwindows_error` — a name no consumer can resolve — and read
 * `system_error` as the owning SCOPE, putting the function in a class that
 * does not exist. 33 such names across the two pinned cpp corpora, plus 5
 * genuine qualified declarators (`SocketWriter::MakeConnection`) whose name
 * kept its owner inline.
 *
 * The rule is exported so the F5 oracle reads the SAME evidence rather than a
 * copy of it (#916's lesson; see `macroDeclaredBody`).
 */
export function qualifiedDeclaratorLeaf(qid: Node): { nameNode: Node; scopeQid: Node | null } | null {
  // Nested qualification nests RIGHT-leaning (qid[ns Outer, qid[ns Inner, m]]),
  // so the name leaf is the last named child of the DEEPEST qid.
  let leaf: Node = qid
  while (true) {
    const last = leaf.namedChild(leaf.namedChildCount - 1)
    if (last && last.type === "qualified_identifier") leaf = last
    else break
  }
  const nameNode = leaf.namedChild(leaf.namedChildCount - 1)
  if (!nameNode) return null
  // A qualifier is a real OWNER only when the token joining it to the name
  // exists. The phantom join is the grammar's own record of the misplaced type.
  let realJoin = false
  for (let i = 0; i < leaf.childCount; i++) {
    const c = leaf.child(i)
    if (c && !c.isNamed && c.type === "::") {
      realJoin = c.text === "::"
      break
    }
  }
  return { nameNode, scopeQid: realJoin ? leaf : null }
}

/**
 * CPPD15 (#612 family round): a TEMPLATE WRAPPER does not change WHOSE
 * declarator name this is. In an explicit specialization the declared name is
 * wrapped in `template_function`, so the identifier's own parent is not a
 * declarator at all:
 *
 *   template <> constexpr auto num_bits<native_int128>() -> int { … }
 *   // identifier(num_bits) < template_function < function_declarator
 *
 * and the leftmost-declarator rule therefore read the DECLARED name as a value
 * read. That is the shape that minted the false `uses num_bits` on BOTH sides
 * of the fmt lane — the two sides agreed on a wrong answer, which is why no
 * fixture, mutant or depth draw ever caught it: the analyzer emitted the read
 * and the oracle derived the same read, so they cancelled out of every count.
 * Measured at the fmt full extent: 7 covered reads (fmt format.h `num_bits`/
 * `digits10`, printf.h `find`, gtest.h `GenerateNamesRecursively`, one-arg.cc
 * `from_repr`, fuzzer-common.h `assign_from_buf`, format-impl-test.cc
 * `run_double_tests`) existed ONLY because a specialization's own name was read
 * as a use. The declared entity is not a use of itself (the general rule this
 * mirrors, `Node` declared before an initializer is a declaration), so the name
 * is a DECLARATION POSITION — on both sides.
 *
 * Deliberately narrow: only the NAME of a template-wrapped declarator — not
 * every identifier under a declarator's surface, which would kill real reads
 * such as an array-size argument (`char buffer[num_bits<UInt>()]` is a CALL, so
 * its callee leaf belongs to the calls branch, and
 * `Sha1ToString(const uint8_t Sha1[kSHA1NumBytes])` is a genuine oracle-derived
 * read of a file-scope constant). The template wrapper's span must BE the
 * declarator's name span, which is what distinguishes
 * `template_function < function_declarator` (the declared name) from a
 * `template_function` anywhere else in an expression.
 *
 * Exported so the F5 oracle classifies it with the SAME rule rather than a copy
 * (#916's lesson; see `macroDeclaredBody`).
 */
export function templateWrappedDeclaratorName(nameNode: Node): boolean {
  const p = nameNode.parent
  if (!p) return false
  if (p.type !== "template_function" && p.type !== "template_method" && p.type !== "dependent_name") return false
  const gp = p.parent
  if (!gp || (gp.type !== "function_declarator" && gp.type !== "abstract_function_declarator")) return false
  // The span compared is the WRAPPER's: a function declarator's `declarator`
  // field IS the template_function (`num_bits<native_int128>`), while this node
  // is the identifier inside it.
  const decl = gp.childForFieldName?.("declarator")
  return !!decl && decl.startIndex === p.startIndex && decl.endIndex === p.endIndex
}

export function macroInvocationText(content: string, nameStart: number): string | null {
  const CAP = 4000
  let i = nameStart
  while (i < content.length && isIdentifierChar(content.charCodeAt(i))) i++
  const end = Math.min(content.length, i + CAP)
  let open = -1
  while (i < end) {
    const c = content[i]
    if (c === "(") { open = i; break }
    if (c === "/" && content[i + 1] === "/") { const nl = content.indexOf("\n", i); if (nl < 0) return null; i = nl + 1; continue }
    if (c === "/" && content[i + 1] === "*") { const cl = content.indexOf("*/", i); if (cl < 0) return null; i = cl + 2; continue }
    if (c === "{" || c === "}" || c === ";") return null
    i++
  }
  if (open < 0) return null
  let depth = 0
  for (let k = open; k < end; k++) {
    const c = content[k]
    if (c === '"' || c === "'") {
      k++
      while (k < end) {
        if (content[k] === "\\") { k += 2; continue }
        if (content[k] === c) break
        k++
      }
      continue
    }
    if (c === "/" && content[k + 1] === "/") { const nl = content.indexOf("\n", k); if (nl < 0) return null; k = nl; continue }
    if (c === "/" && content[k + 1] === "*") { const cl = content.indexOf("*/", k); if (cl < 0) return null; k = cl + 1; continue }
    if (c === "(") depth++
    else if (c === ")") {
      depth--
      if (depth === 0) {
        // LINE JOINS ONLY: a heading written across several lines becomes one
        // name (`TEST_CASE_TEMPLATE("checking forward-iterators", T, // NOLINT(…)\n
        // std::string, …)`), while a single-line heading stays verbatim —
        // in-line spacing is preserved, so a literal inside the heading
        // (`TEST_CASE("a  b")`) keeps its own text exactly.
        const text = joinHeadingLines(content.slice(nameStart, k + 1))
        return text || null
      }
    }
  }
  return null
}

export class RealCppAnalyzer implements ASTEngine.LanguageAnalyzer {
  analyze(
    rootNode: Node,
    content: string,
    filePath: string,
    /**
     * M14 ONTOLOGY (this round). The engine's FOURTH argument, which this
     * analyzer did not declare — so `AnalyzeContext.overrideCompanion` had never
     * reached it, and the cross-file half of `overrides` had no channel to
     * arrive on. That is the PERL-MR14→MR15 defect verbatim, and
     * `override-context.ts` names it: "Python's `analyze()` had stopped at three
     * parameters, so the engine's fourth never reached it, and the resolver read
     * `(ctx as any)._overrideCompanion` — an underscore-prefixed key that nothing
     * populates. The rule was written, wired to a channel, shipped, and had never
     * run."
     *
     * The cpp case was one step quieter, because no rule was written yet: the
     * override resolver resolved bases from `classBases`, a per-file map, and
     * nothing consulted a project-level one. Measured cost of the per-file-only
     * answer: 185 `overrides` edges against 735 `override`-keyword sites in the
     * corpus — the keyword is the author's own assertion, and it was read for
     * `decorators` only.
     *
     * Declaring the parameter is the whole fix on this side. Populating it in
     * production is a one-word change to `parallel-indexer.ts` (its companion
     * pass currently runs for `["perl", "python"]`); that file is not this lane's
     * to edit, and the need is reported instead.
     */
    context?: ASTEngine.AnalyzeContext,
  ): Omit<ASTEngine.ParseResult, "language" | "metadata"> & { metadata: Partial<ASTEngine.FileMetadata> } {
    const symbols: ASTEngine.UniversalSymbol[] = []
    const relationships: ASTEngine.UniversalRelationship[] = []
    const imports: ASTEngine.ImportInfo[] = []
    const exports: ASTEngine.ExportInfo[] = []
    const errors: ASTEngine.ParseError[] = []

    // THE CALLER'S PROJECT ROOT, for the one claim that needs it (`importProjectFile`). Read from the
    // CONTEXT rather than rediscovered, because a file claim is a statement about a FILE LIST the
    // caller supplied and only the caller knows which list that is. Empty means the caller named none
    // (the fixture runner does not), and then NO claim is stated — an unrooted path would be a claim
    // about a project the analyzer invented. This is html/css's rule for the same claim.
    const claimProjectRoot = typeof (context as any)?.projectRoot === "string" ? String((context as any).projectRoot) : ""
    // THE EXTENSIONS THE CLAIM MAY NAME, and the list is the POPULATION'S, not the language's.
    // `fileClaimForTarget` refuses a candidate whose extension the run's key space does not hold ("the
    // clause that took refutations from 392 to 0 across five lanes"), so this list exists to stop a claim
    // naming a file the RUN does not admit. That makes it a fact about the RUN, and the analyzer cannot
    // observe the run: `language-detection.ts` routes `.h` to the C LANE (`c: "c", h: "c"`), while a cpp
    // invocation MAY admit `.h` — this lane's own declaration does, over 23,237 files. So the run is
    // asked, and the constant below is only the fallback for callers that name no population.
    //
    // WHY THE CONSTANT IS THE WRONG PLACE FOR THE ANSWER, measured rather than argued: a 1,000-file
    // project-scoped census (`script/m14/cpp-include-split-project.ts`) found **1,607** include rows whose
    // named file exists ON DISK and in the run's own population, refused ONLY because `.h` was absent
    // here — with **0** of them refuted by that population. That is 1,607 rows of verified file evidence
    // discarded by a constant, and the fix is not "add .h": it is to take the list from the caller, so the
    // next lane with a widened population does not re-make the mistake.
    //
    // The 1,524 refutations recorded here were real, and they were the PRICE OF A DIFFERENT POPULATION:
    // they were measured when this lane did not admit `.h`, so every quoted include of a C header named a
    // file the run would not have. Once the run admits `.h`, the same claim is verified by that run. The
    // comment outlived its condition, which is why the measurement — not the comment — now decides.
    const CONTRACT_INCLUDE_CLAIM_EXTS = ["cpp", "cc", "cxx", "c++", "hpp", "hxx", "ipp", "inl", "cu"]
    const contextExps = (context as any)?.admittedExtensions
    const INCLUDE_CLAIM_EXTS =
      Array.isArray(contextExps) && contextExps.length > 0
        ? contextExps.filter((e: any): e is string => typeof e === "string" && e.length > 0)
        : CONTRACT_INCLUDE_CLAIM_EXTS
    const patterns: Record<string, boolean> = {}
    const frameworks: Record<string, boolean> = {}
    let memorySafetyScore = 100

    // PER-FILE state - the old version stored registries on `this`, which
    // LEAKED ACROSS FILES when analyzer instances are reused by parallel
    // indexing: identical source in a later file lost its Uses edges
    // entirely (proven by probe), and virtual registries contaminated
    // unrelated files.
    const usesSeen = new Set<string>()
    // D3: the same set discipline for `references`. An `#include` is a
    // compile-time DEPENDENCY, and a file that writes `#include <vector>` six
    // times depends on `vector` once — six identical `global -> vector` rows
    // were 87 excess rows over 554 real C++ files (the top pairs:
    // `global algorithm` x6, `global cstdint` x6, `global string` x6). The
    // `imports` ARRAY keeps every occurrence, because a consumer counting
    // include directives wants the count; the GRAPH keeps the dependency, which
    // is what an edge means. Same split the family makes for `uses`.
    const referencesSeen = new Set<string>()
    // ONTOLOGY `exports`: one edge per (declared name, marker) pair. A class or
    // function decorated by the same export macro twice is one declaration; the
    // overloads stay SYMBOLS (same split D3 makes for `contains`).
    const exportsSeen = new Set<string>()
    // Every `#define` this analyzer publishes, by name. Used by `declaredReturnType`
    // to tell a MACRO in type position from a real all-caps TYPE (`DWORD`), which a
    // spelling test cannot do. A Set filled as macros are published rather than an
    // O(symbols) scan per declaration: the scan was measured, not guessed at — it is
    // O(n) on the file's whole symbol list and it runs once per declaration.
    const macroNames = new Set<string>()
    let fileDecisions = 0
    const classVirtuals = new Map<string, Map<string, string[]>>()
    const pendingOverrides: Array<{ cls: string; method: string; params: string; line?: number; keyword?: "override" | "final" }> = []
    const classBases = new Map<string, string[]>()
    // M14 ONTOLOGY (this round): the `implements` registries. Function-scope, not
    // branch-scope, because both are FILLED and READ at different times — a
    // derived class may precede its contract base in the file, so the answer is
    // only available after the walk. Declaring them inside the class branch (as
    // the first cut of this did) resets them on every class and makes the edge
    // fire for whichever class happened to be walked last.
    const classPureVirtuals = new Map<string, Set<string>>()
    const pendingImplements: Array<{ derived: string; base: string; line: number }> = []
    // The `exports` sites: a declaration carrying an export attribute, recorded at
    // its own node and emitted after the walk so one edge per exported NAME holds
    // however many times it is declared (an in-class declaration and an out-of-line
    // definition are two nodes stating one export).
    const pendingExports: Array<{ name: string; owner: string | null; line: number; spelling: string }> = []

    // ═══════════════════════════════════════════════════════════════════════════════════════════
    // PROJECT-INDEX CONSUMPTION (task-22), flag-gated and FAIL-CLOSED.
    //
    // WHY A FLAG: the accepted CPP D1–D6 verdict was measured with this analyzer publishing exactly
    // these rows; a lane must not silently change under a verdict. With `BB_CPP_INDEX_CONSUME` unset
    // every addition below is an empty object spread, so the analyzer's output is byte-identical.
    //
    // WHY `complete === true`: an index built from a cap/stride sample is not the project. The fleet's
    // rule (java/javascript/public-lane comments in project-index.ts) is that a claim or a settlement
    // verified against a fragment is refuted by the first unsampled sibling file — so this consumes
    // NOTHING from an incomplete index, and says so by leaving metadata absent rather than guessing.
    //
    // WHAT IT DOES: metadata only. It attaches the index's DECLARATION FACTS to rows the analyzer
    // already emits — provenance on `calls`, the settled KIND on heritage rows, and the
    // inheritance-closed declaring base on `overrides`. It does not emit or suppress a single row,
    // which is what keeps the population invariant the arms depend on.
    // ═══════════════════════════════════════════════════════════════════════════════════════════
    // ═══════════════════════════════════════════════════════════════════════════════════════════
    // THE PACKAGE-SCOPE CLAIM (the C++ lane's ruling — CPP-PACKAGE-SCOPE-RULING.md). Flag-gated
    // (`BB_CPP_PACKAGE_SCOPE=1`), metadata-only, and INERT unless the caller supplies the governing
    // manifest's package names in `context.cppPackageScopePackages` — which is the gate's fact, because
    // the gate is what has to read `CMakeLists.txt` anyway to VERIFY the claim. With no package list the
    // emission produces NOTHING: the absence is the report, and no claim is ever asserted from a
    // manifest the analyzer has not been told about.
    const PACKAGE_SCOPE = process.env.BB_CPP_PACKAGE_SCOPE === "1"
    const packageScopePackages: string[] = PACKAGE_SCOPE && Array.isArray((context as any)?.cppPackageScopePackages)
      ? ((context as any).cppPackageScopePackages as unknown[]).map((x) => String(x ?? "").trim()).filter((x) => x.length > 0)
      : []
    // The EXTERNAL include roots of this translation unit, collected from the WHOLE tree before the
    // traversal: an include that comes after a call in the file is still an include of the unit.
    const packageScopeRoots: Set<string> = PACKAGE_SCOPE && packageScopePackages.length > 0
      ? cppExternalIncludeRoots(rootNode)
      : new Set<string>()
    // SHIPPED DEFAULT-ON 2026-11-17 (NEXT-WORK §14.19). The accepted D1–D6 verdict was measured with
    // this metadata absent, and the arm was kept behind a flag long enough to price it: on a COMPLETE
    // index it resolves 3,320 owner-verified bindings, withdraws 858 name-model bindings the owner
    // channel cannot support, and moves resolved 51,743 -> 51,036 on the 2-repo corpus (a
    // correctness-over-recall trade: `resolved` counts bindings, and a receiver-bearing row whose
    // channel DECLINES must not fall back to a bare-name guess). `BB_CPP_INDEX_CONSUME=0` is the
    // KILL-SWITCH, kept so the pre-consumption output stays reproducible in one environment variable;
    // script/m14/cpp-index-consume-verify.ts exercises both arms, and the incomplete-index case stays
    // fail-closed either way.
    const INDEX_CONSUME = process.env.BB_CPP_INDEX_CONSUME !== "0"
    const indexCandidate: any = INDEX_CONSUME ? (context as any)?.projectIndex : undefined
    const indexUsable = !!indexCandidate && indexCandidate.complete === true
    const indexSymbols: Set<string> = indexUsable && indexCandidate.symbolNames instanceof Set ? indexCandidate.symbolNames : new Set()
    const indexCounts: Map<string, number> = indexUsable && indexCandidate.symbolCounts instanceof Map ? indexCandidate.symbolCounts : new Map()
    const indexTypeKinds: Map<string, unknown> = indexUsable && indexCandidate.typeKinds instanceof Map ? indexCandidate.typeKinds : new Map()
    const indexTypeBases: Map<string, string[]> = indexUsable && indexCandidate.typeBases instanceof Map ? indexCandidate.typeBases : new Map()
    let indexResolution: { memberOwners: Map<string, Set<string>>; allMembers: Map<string, Set<string>> } | null = null
    if (indexUsable) {
      try {
        indexResolution = buildResolutionTables(indexCandidate)
      } catch {
        // A malformed index is treated as NO index: metadata stays absent (fail-closed), and the
        // analyzer's own rows are untouched. Silence here is not a swallowed error — the absence of
        // the metadata IS the report a consumer reads.
        indexResolution = null
      }
    }
    /** The index's declaration facts for a CALL target, or {} when there is no usable index. */
    const indexCallFacts = (targetName: string): Record<string, unknown> => {
      if (!indexUsable) return {}
      const out: Record<string, unknown> = {}
      if (indexSymbols.has(targetName)) out.declaredInProject = true
      const count = indexCounts.get(targetName)
      if (count !== undefined) out.indexDeclarationCount = count
      const owners = indexResolution?.memberOwners.get(targetName)
      if (owners && owners.size === 1) out.memberOfProjectType = [...owners][0]
      return out
    }
    /** The settled KIND of a heritage target (class/struct/union/enum), or {} without an index. */
    const indexBaseFacts = (targetName: string): Record<string, unknown> => {
      if (!indexUsable) return {}
      const kind = indexTypeKinds.get(targetName)
      return kind === undefined ? {} : { indexBaseKind: String(kind) }
    }
    /** The truthful owner of a QUALIFIED call, or {}: the spelling names an owner AND the index's
     *  DIRECT member set for that class-like owner declares the leaf. The gate's owner channel then
     *  binds through the receiver's class instead of the bare name count. Bare/member-through-object
     *  calls get NOTHING (this lane has no receiver typing and will not invent one). */
    const indexOwnerFacts = (qualified: string, leaf: string): Record<string, unknown> => {
      if (!indexUsable) return {}
      const owner = qualifiedOwnerSegment(qualified, leaf)
      if (owner === null) return {}
      const kind = indexTypeKinds.get(owner)
      if (kind !== "class" && kind !== "struct" && kind !== "union") return {}
      const ownMembers = (indexCandidate as any).typeMembers instanceof Map ? (indexCandidate as any).typeMembers.get(owner) : undefined
      if (!(ownMembers instanceof Set) || !ownMembers.has(leaf)) return {}
      return { owner }
    }
    /** Does the index's inheritance-closed member view say this base declares `method`? */
    const indexOverridesFacts = (base: string, method: string): Record<string, unknown> => {
      if (!indexUsable || indexResolution === null) return {}
      const declares = indexResolution.memberOwners.get(method)?.has(base) === true
      return declares ? { indexDeclaresMethod: true } : {}
    }
    void indexTypeBases

    // CP1 (cpp review) bare-read resolution sets. C++ has no runtime —
    // every bare `identifier` that names a file-visible VALUE is a Uses
    // edge (the analyzer previously emitted none at all: `return g;`
    // produced zero edges). Bounded like the C family: ownerless
    // file-scope Variable/Function/EnumMember/Constant, namespace members
    // (visible inside their namespace or via using-directives), class
    // members (visible inside member functions), and file-scope
    // using-declarations. Qualified reads (ns::x), types, and anything
    // locally bound stay silent — recorded limitations, not fabrications.
    const fileScopeValues = new Set<string>()
    const namespaceValues = new Map<string, Set<string>>()
    const classMembers = new Map<string, Set<string>>()
    const usedNamespaces = new Set<string>()
    // Out-of-line definitions (`void Foo::bar() {}`) resolve their scope
    // AFTER the walk: class scope -> member, known namespace -> namespaced
    // value, unknown (header-defined) scope -> file-visible value.
    const pendingQualified: Array<{ name: string; scope: string }> = []
    {
      const pre: Array<{ n: Node; ns: string[]; inFn: boolean; inClass: string | null }> = [
        { n: rootNode, ns: [], inFn: false, inClass: null },
      ]
      const addValue = (name: string, ns: string[], cls: string | null): void => {
        // D1, ROSTER GATE. This is the single funnel for every name the bare-read
        // resolver (`isResolvableRead`) can resolve — file scope, namespace
        // members and class members all land here, and `isResolvableRead` reads
        // only these three maps. A keyword that entered the roster would turn
        // every read of it into a `uses` edge (measured: `uses -> void`, 5
        // sites). A keyword names no value, so it never enters.
        if (!isCppSpelledName(name)) return
        if (!name) return
        if (cls) {
          let s = classMembers.get(cls)
          if (!s) { s = new Set(); classMembers.set(cls, s) }
          s.add(name)
          return
        }
        if (ns.length > 0) {
          const top = ns[ns.length - 1]
          let s = namespaceValues.get(top)
          if (!s) { s = new Set(); namespaceValues.set(top, s) }
          s.add(name)
          return
        }
        fileScopeValues.add(name)
      }
      const leftmostId = (n: Node | null): string | null => {
        let cur = n
        while (cur) {
          // D1: same impossibility as `addValue` — this walk is the pre-pass's
          // own declarator read, and a keyword terminator is a macro or a
          // damaged region, never the leftmost declarator of a real binding.
          if (cur.type === "identifier" || cur.type === "field_identifier") {
            return isCppSpelledName(cur.text) ? cur.text : null
          }
          cur = cur.childForFieldName("declarator") || cur.namedChild(0)
        }
        return null
      }
      while (pre.length > 0) {
        const { n, ns, inFn, inClass } = pre.pop()!
        const t = n.type
        if (t === "namespace_definition") {
          const nm = this.childText(n, "namespace_identifier")
          // ONTOLOGY/D21: `nm !== CPP_ANONYMOUS` is now a belt, not a load-bearing
          // clause — `childText` returns the identifier or nothing, and ONTOLOGY/D21
          // removed the `"anonymous"` fallback from the walk. Kept as one named
          // constant so a reader grepping the sentinel finds every mention.
          if (nm && nm !== CPP_ANONYMOUS) {
            for (let i = n.namedChildCount - 1; i >= 0; i--) {
              const c = n.namedChild(i)
              if (c) pre.push({ n: c, ns: [...ns, nm], inFn, inClass })
            }
            continue
          }
        } else if (t === "class_specifier" || t === "struct_specifier" || t === "union_specifier") {
          // CPPD1 parity (main walk + oracle): explicit/partial
          // specialization names live in template_type
          // (`FlatTupleElemBase<T, I>`), not a bare type_identifier.
          // Without the fallback the members misattribute to the enclosing
          // namespace/file scope (fmt differential: oracle-only file-scope
          // Matcher + swapped generator member sets).
          const nm =
            this.childText(n, "type_identifier") ||
            (() => {
              const tt = this.findChild(n, "template_type")
              if (!tt) return null
              const tn =
                tt.childForFieldName?.("name") ||
                this.findChild(tt, "type_identifier") ||
                this.findChild(tt, "qualified_identifier")
              if (tn?.text) return tn.text
              const lt = tt.text.indexOf("<")
              return lt > 0 ? tt.text.slice(0, lt).trim() : null
            })()
          const body = this.findChild(n, "field_declaration_list")
          if (nm && body) {
            for (let i = n.namedChildCount - 1; i >= 0; i--) {
              const c = n.namedChild(i)
              if (c) pre.push({ n: c, ns, inFn, inClass: nm })
            }
            continue
          }
        } else if (t === "function_definition") {
          // The defined name is a file-visible VALUE (callbacks read as
          // values); out-of-line `Foo::bar` defines a MEMBER of Foo.
          // CP2: macro-function shapes (`TEST(a, b) {...}`) define no real
          // function — their names must not enter resolution (else the
          // ERROR-recovered fragments of sibling macro sites read as uses).
          const det = this.getFunctionDetails(n)
          if (det && !det.isDestructor && !det.name.startsWith("operator") && !this.isMacroFunctionShape(n, det.name)) {
            // D5, ROSTER: a CONSTRUCTOR is not a callable value. `Handle(int)`
            // defines a name that spells the class, and C++ never lets you call
            // it unqualified — you write `Handle h(1)`, which is a construction,
            // not a call. The roster here is the resolution source for bare
            // reads, so admitting the constructor made the class name itself
            // resolvable as a value: `Handle parent_handle(7);` published
            // `uses Handle -> Handle` at confidence 1.0, an edge asserting that
            // the class reads itself. The test is the name against the class it
            // is declared in, which is exactly what a constructor is.
            const isCtor = (inClass !== null && det.name === inClass) || (det.scope !== undefined && det.name === det.scope)
            if (!isCtor) {
              if (det.scope) pendingQualified.push({ name: det.name, scope: det.scope })
              else if (!inFn) addValue(det.name, ns, inClass)
            }
          }
          for (let i = n.namedChildCount - 1; i >= 0; i--) {
            const c = n.namedChild(i)
            if (c) pre.push({ n: c, ns, inFn: true, inClass })
          }
          continue
        } else if (t === "compound_statement" && macroDeclaredBody(n)) {
          // #919: a macro-declared body is a FUNCTION body (the analyzed
          // sibling of the `function_definition` branch above). Every
          // declaration inside it is function-local (execution artifact), so
          // the file-scope value roster must not learn its locals — that
          // roster is what resolved the phantom `uses -> j`/`it` edges in
          // nlohmann-json's tests and made the analyzer and truth agree on a
          // wrong answer. Mirrored on the oracle side from the same rule.
          for (let i = n.namedChildCount - 1; i >= 0; i--) {
            const c = n.namedChild(i)
            if (c) pre.push({ n: c, ns, inFn: true, inClass })
          }
          continue
        } else if (!inFn && (t === "declaration" || t === "field_declaration")) {
          // File/namespace/class-scope value bindings (init_declarator
          // leftmost + bare declarators). Function prototypes contribute
          // their NAME (a callable value); their PARAMETERS never do (HC6
          // class: prototype params are not file-scope declarations).
          // CP6: a file-scope structured binding (`auto [x, y] = p;`)
          // declares EVERY name (the leftmost rule would register x only).
          for (let i = 0; i < n.namedChildCount; i++) {
            const c = n.namedChild(i)
            if (!c) continue
            if (c.type === "init_declarator" && c.namedChild(0)?.type === "structured_binding_declarator") {
              const sb = c.namedChild(0)!
              for (let k = 0; k < sb.namedChildCount; k++) {
                const b = sb.namedChild(k)
                if (b && (b.type === "identifier" || b.type === "field_identifier")) addValue(b.text, ns, inClass)
              }
            } else if (c.type === "init_declarator" || c.type === "identifier" || c.type === "field_identifier" ||
                c.type === "pointer_declarator" || c.type === "reference_declarator" || c.type === "array_declarator") {
              const nm = leftmostId(c)
              if (nm) addValue(nm, ns, inClass)
            } else if (c.type === "function_declarator") {
              const nm = leftmostId(c)
              if (nm) addValue(nm, ns, inClass)
            }
          }
        } else if (!inFn && t === "enumerator") {
          const nm = this.childText(n, "identifier")
          // Enum members are global constants (C parity) — visible anywhere.
          // Routed through `addValue` so the D1 roster gate applies to this path
          // too (an enumerator cannot be spelled with a keyword, so one that is
          // is recovery, and a keyword in the roster fabricates `uses` edges).
          if (nm) addValue(nm, [], null)
        } else if (t === "using_declaration" && !inFn && !inClass) {
          const txt = n.text
          if (txt.indexOf("using namespace") !== -1) {
            const tgt = this.findChild(n, "qualified_identifier") || this.findChild(n, "identifier")
            if (tgt) usedNamespaces.add(tgt.text.split("::").filter(Boolean).join("::"))
          } else {
            const leaf = this.findChild(n, "qualified_identifier") || this.findChild(n, "identifier")
            if (leaf) {
              const segs = leaf.text.split("::").filter(Boolean)
              if (segs.length > 0) addValue(segs[segs.length - 1], [], null)
            }
          }
        }
        for (let i = n.namedChildCount - 1; i >= 0; i--) {
          const c = n.namedChild(i)
          if (c) pre.push({ n: c, ns, inFn, inClass })
        }
      }
      // Flush out-of-line scopes now that every class/namespace is known.
      for (const q of pendingQualified) {
        if (classMembers.has(q.scope)) addValue(q.name, [], q.scope)
        else if (namespaceValues.has(q.scope)) addValue(q.name, [q.scope], null)
        else addValue(q.name, [], null)
      }
    }

    // ═══════════════════════════════════════════════════════════════════════════════════════════
    // M65 — MACRO RECOVERY: a `#define` the grammar SWALLOWED is still a DECLARATION.
    //
    // THE DEFECT, MEASURED. The `preproc_def` / `preproc_function_def` branch below is correct and
    // it published 1,277 macro symbols over a two-repo corpus. What it cannot do is mint a symbol
    // for a node the grammar NEVER CREATED — and on real single-header libraries it does not create
    // one for every directive. Over fmt 10.2.1 + nlohmann-json v3.11.3 (524 files, through the
    // production entry):
    //
    //     `#define` lines in source .................. 3,483
    //     `preproc_def` / `preproc_function_def` .... 2,939
    //     macros the grammar never produced ..........   544   (15.6%)
    //     of those, in a file with >=1 ERROR node ....   543
    //     `calls` rows targeting one of those ........ 9,004   <- 67% of all genuinely-unresolved
    //
    // The worst case is doctest.h: 672 `#define` lines, 131 `preproc_*` nodes, 2,627 ERROR nodes,
    // and a single top-level ERROR span covering the WHOLE FILE (1-7107). Inside that span the
    // directive text is still plain source, and `#define CHECK(...)` is unambiguously a macro — the
    // grammar simply never built a node for it. `CHECK` alone accounts for 6,734 unresolved `calls`
    // rows corpus-wide, and every one of them names a declaration sitting in the same file.
    //
    // WHY A PRE-PASS AND NOT ANOTHER WALK BRANCH. The walk is a stack over the tree; a directive
    // inside an ERROR region is still visited as part of that region's subtree, but there is no
    // `preproc_def` NODE to branch on — the shape the branch keys on does not exist. So the
    // directive has to be recovered from the SOURCE TEXT before the walk, which is also what makes
    // it independent of where the ERROR region happens to sit.
    //
    // THE RECOVERY IS DELIBERATELY NARROW, because the alternative is a guess and a guessed
    // declaration is the fabrication this lane's gates exist to prevent:
    //
    //   * the line must begin (after optional whitespace) with `#`, optional whitespace, `define`,
    //     whitespace, and an IDENTIFIER — a directive in a comment or a string does not match,
    //     because the scan is anchored at the line start after whitespace;
    //   * block comments are tracked, so a `#define` inside `/* … *\/` is skipped;
    //   * the name must survive `isCppSpelledName` (a keyword is recovery, never a declaration —
    //     the D1 rule this file holds every declared name to);
    //   * a name the file ALREADY publishes gets nothing, which is the branch's own collision
    //     guard applied here too (two symbols of one name is a graph collision, and the one that
    //     came from a real `preproc_*` node is the more trustworthy of the two);
    //   * the KIND is decided by the DIRECTIVE'S OWN SHAPE, never by the name's spelling: `NAME(`
    //     is function-like, anything else is object-like. ALL-CAPS is NOT the test — that is the
    //     rule the `exports` marker had to learn the hard way (`BENCHMARK_ALWAYS_INLINE` is not an
    //     export), and a spelling test here would mis-kind `NLOHMANN_JSON_NAMESPACE_BEGIN`, a
    //     multi-line object-like define.
    //
    // WHAT IT COSTS, so the change is checkable rather than asserted: `+~544 symbols` on this
    // corpus, each with exactly one `contains global -> NAME` edge from the post-loop containment
    // pass — the declaration's own place in the graph. No `calls`/`uses`/`references` row is added
    // or removed here, so the arm can only make EXISTING reads resolvable, never invent one.
    // Gated by the fixture `cpp/macro-recovery-in-error-spans` (a real 3.8 KB ABI header with 22
    // defines and 21 nodes, the smallest file in the corpus with a directive inside an ERROR span)
    // and by the mutant `cpp/macro-recovery-in-error-spans`, which drops exactly the symbols this
    // arm mints (identified by `metadata.recoveredFromDirective`) and must turn the suite red.
    const recoverSwallowedMacros = (): void => {
      const lines = content.split("\n")
      // Byte offset of each line's start, so a recovered directive can carry a RANGE that points
      // at the real source rather than at the whole file.
      const lineStarts: number[] = []
      {
        let off = 0
        for (let i = 0; i < lines.length; i++) { lineStarts.push(off); off += lines[i].length + 1 }
      }
      const ALREADY = new Set<string>()
      for (const s of symbols) ALREADY.add(s.name)
      let inBlock = false
      for (let i = 0; i < lines.length; i++) {
        const raw = lines[i]
        // ── block-comment tracking. A directive inside a block comment is not a directive. The
        //    state carries across lines; the delimiters are searched on the RAW line because the
        //    comment markers themselves are what matter here, not the code.
        if (inBlock) {
          const close = raw.indexOf("*/")
          if (close < 0) continue
          inBlock = false
          // fall through: anything after the close on this line is code again, and the anchored
          // scan below will simply not match if the remainder is not a directive.
        }
        // ── the anchored scan: optional ws, '#', optional ws, 'define', then the name.
        let j = 0
        while (j < raw.length && (raw[j] === " " || raw[j] === "\t" || raw[j] === "\r")) j++
        if (raw[j] !== "#") {
          // Not a directive line — but it may OPEN a block comment that swallows later lines.
          const open = raw.indexOf("/*")
          if (open >= 0 && raw.indexOf("*/", open + 2) < 0) inBlock = true
          continue
        }
        j++
        while (j < raw.length && (raw[j] === " " || raw[j] === "\t")) j++
        if (raw.slice(j, j + 6) !== "define") {
          const open = raw.indexOf("/*")
          if (open >= 0 && raw.indexOf("*/", open + 2) < 0) inBlock = true
          continue
        }
        j += 6
        if (j < raw.length && (raw[j] === " " || raw[j] === "\t")) j++
        const nameStart = j
        while (j < raw.length) {
          const c = raw.charCodeAt(j)
          const ok = (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 95
          if (!ok) break
          j++
        }
        if (j === nameStart) continue
        const macroName = raw.slice(nameStart, j)
        // D1: a declared name is an identifier, and C++ has no identifier spelled with a keyword.
        if (!isCppSpelledName(macroName)) continue
        // The collision guard: a name the file already publishes (from a real `preproc_*` node, or
        // from any other declaration) keeps that symbol and gets no second one.
        if (ALREADY.has(macroName)) continue
        // Function-like iff the directive writes `NAME(` — the directive's own shape. A
        // multi-line object-like define (`#define X \` on the first line) is object-like, which is
        // exactly the case a spelling test would get wrong.
        const isFunctionLike = raw[j] === "("
        const startOffset = lineStarts[i] ?? 0
        const endOffset = startOffset + raw.length
        const sym: ASTEngine.UniversalSymbol = {
          name: macroName,
          kind: isFunctionLike ? ASTEngine.SymbolKind.Macro : ASTEngine.SymbolKind.Constant,
          range: {
            startLine: i + 1,
            startColumn: nameStart + 1,
            endLine: i + 1,
            endColumn: raw.length + 1,
            startIndex: startOffset + nameStart,
            endIndex: endOffset,
          },
          scope: "global",
          visibility: "public",
          ...(isFunctionLike
            ? { parameters: this.recoveredMacroParams(raw, j) }
            : {}),
          metadata: {
            isMacro: true,
            isFunctionLikeMacro: isFunctionLike,
            // THE MARKER THE MUTANT KEYS ON. It says this symbol came from the recovery arm rather
            // than from a `preproc_*` node, so a mutant can remove exactly this arm's output and
            // leave the ordinary branch untouched.
            recoveredFromDirective: true,
            nameLine: i + 1,
          },
        }
        symbols.push(sym)
        ALREADY.add(macroName)
      }
    }
    recoverSwallowedMacros()

    interface Scope {
      node: Node
      name: string
      kind: ASTEngine.SymbolKind
      visibility: "public" | "private" | "protected"
      isTemplate: boolean
      isAbstract: boolean
      symbolRef?: ASTEngine.UniversalSymbol
      friends?: string[]
      // CP1 (cpp review): names bound by this function scope (parameters at
      // entry + local declaration bindings in walk order) — a shadowing local
      // suppresses the file/member read. Flow-sensitive like the C family:
      // reads before any binding still resolve outward.
      locals?: Set<string>
      // CP5 (second review): the owning class of an OUT-OF-LINE definition
      // (`void Foo::bar() {}` pushes a Method scope named `bar`, so the
      // Class entry that inline methods resolve through is absent and bare
      // member reads stayed silent on both sides). Set from the definition's
      // explicit scope; looked up in classMembers with the same key the
      // pre-pass flush uses (exact match — nested `A::B::m` scopes stay a
      // documented limitation, same as the flush).
      classScope?: string
    }

    const scopeStack: Scope[] = []

    interface StackItem {
      node: Node
      parentContext?: Scope
      isExit?: boolean
    }

    const stack: StackItem[] = [{ node: rootNode }]

    // CP1 helpers (bare-read discipline). All name-level; mirrors the C
    // family's CGD-gates where they exist, documented where C++ differs.
    const DECL_PARENT_TYPES = new Set([
      "declaration", "field_declaration", "parameter_declaration",
      "init_declarator", "function_declarator", "pointer_declarator",
      "reference_declarator", "array_declarator", "abstract_pointer_declarator",
      "abstract_array_declarator", "abstract_function_declarator",
      "enumerator", "using_declaration", "alias_declaration",
      "optional_parameter_declaration", "type_parameter_declaration",
      // CP6 (second review): `auto [x, y]` bindings declare (see the
      // carve-out in isDeclarationPosition — all names, not first-only).
      "structured_binding_declarator",
      // A DESTRUCTOR's name is declared, never read: `~json_sax()` puts the
      // class name inside a `destructor_name` node, and without this entry the
      // guard below returned false and the class name read as a value use. The
      // analyzer's behaviour was already correct — the destructor branch reads
      // the name to BUILD the symbol and never emitted a `uses` for it — so
      // this entry changes no output here; it is here so the SET matches the
      // F5 oracle's, because the oracle was the side that got it wrong and the
      // whole point of a shared set is that neither side can drift alone.
      // Measured on the oracle: 27 `uses` truth rows for names that are all
      // constructor/destructor declarations in nlohmann's ABI test header
      // (`json_sax`, `lexer`, `binary_reader`, `iter_impl`, `nonesuch`,
      // `file_input_adapter`, `input_stream_adapter`, `json_sax_dom_parser`) —
      // the analyzer published ZERO `uses` for every one of them.
      "destructor_name",
      // F6 audit: `template_type_parameter` / `template_value_parameter` are
      // NOT types in the pinned tree-sitter-cpp grammar — template parameters
      // parse as `type_parameter_declaration` (`typename T` / `class T`) and
      // `parameter_declaration` / `optional_parameter_declaration`
      // (`int N`, `int N = M`), all live in this set above. Removed.
    ])
    // Leftmost-identifier declarator walk (C isDeclaringChainLeftmost
    // contract): `int x = g;` declares x, reads g.
    const isDeclaringChainLeftmost = (node: Node): boolean => {
      const p = node.parent
      if (!p || !p.type.endsWith("declarator")) return false
      let cur: Node | null = p
      while (cur) {
        if (cur.type === "identifier" || cur.type === "field_identifier") {
          return cur.startIndex === node.startIndex
        }
        let next: Node | null = null
        for (let k = 0; k < cur.namedChildCount; k++) {
          const c = cur.namedChild(k)
          if (c && (c.type.endsWith("declarator") || c.type === "identifier" || c.type === "field_identifier")) {
            next = c
            break
          }
        }
        cur = next
      }
      return false
    }
    const isDeclarationPosition = (node: Node): boolean => {
      const p = node.parent
      if (!p) return false
      // CPPD15/CPPD16: a template wrapper does not change WHOSE declarator name
      // this is — see `templateWrappedDeclaratorName` (exported: the F5 oracle
      // reads the same rule). Two shapes, one rule: nlohmann's ERROR-recovered
      // `push_back(typename object_t::value_type(std::move(key.get_ref<string_t&>()), …));`
      // parses as a declaration whose parameter carries
      // `key.get_ref<string_t&>()` as a function_declarator (so `get_ref` NAMES a
      // declared function), and fmt's explicit specializations carry the defined
      // entity's own name inside the same wrapper
      // (`template <> auto num_bits<native_int128>() -> int`).
      if (templateWrappedDeclaratorName(node)) return true
      // Template value-parameter defaults: only the FIRST identifier child
      // declares (`template <int N = M>`: N declares, M reads).
      // F6 audit: only the real template-parameter nodes belong here. The
      // former `template_type_parameter` / `template_value_parameter` names
      // never occur in the pinned grammar; `parameter_declaration` (bare
      // `int N`) is deliberately NOT listed — its single identifier needs no
      // first-only rule, and `optional_parameter_declaration` (`int N = M`)
      // gives N-declares / M-reads via the first-identifier rule below.
      if (p.type === "optional_parameter_declaration" || p.type === "type_parameter_declaration") {
        for (let k = 0; k < p.namedChildCount; k++) {
          const c = p.namedChild(k)
          if (c && (c.type === "identifier" || c.type === "field_identifier")) {
            return c.startIndex === node.startIndex
          }
        }
        return false
      }
      // CP8 (second review): member/EnUM declarator segments. A
      // field_declaration or enumerator with a bare identifier value
      // (`int x = LIMIT;`, `A = LIMIT`) has NO init_declarator wrapper —
      // the whole declarator is flat, so the generic rule below treated
      // the VALUE as declaring and the read stayed silent on both sides.
      // Segment rule over ALL children (anonymous `,`/`;` split segments;
      // `=`/`:`/`{` switch a segment from declaring to reading): the first
      // identifier-ish child of a fresh segment declares, the rest read.
      // `int x = G, y = 2` → x declares, G reads, y declares. Multi-name
      // `int x, y;` still declares both (one segment each). Residual: two
      // declarators sharing one flat segment cannot occur (a comma always
      // splits), so the rule is exact for this grammar.
      if (p.type === "field_declaration" || p.type === "enumerator") {
        let fresh = true
        let foundFirst = false
        for (let k = 0; k < p.childCount; k++) {
          const c = p.child(k)
          if (!c) continue
          if (!c.isNamed) {
            if (c.type === "," || c.type === ";") { fresh = true; foundFirst = false }
            else if (c.type === "=" || c.type === ":" || c.type === "{") fresh = false
            continue
          }
          if (c.type === "identifier" || c.type === "field_identifier") {
            if (!foundFirst && fresh) {
              if (c.startIndex === node.startIndex && c.endIndex === node.endIndex) return true
              foundFirst = true
            } else {
              if (c.startIndex === node.startIndex && c.endIndex === node.endIndex) return false
            }
          }
        }
        return false
      }
      if (!DECL_PARENT_TYPES.has(p.type)) return false
      // CP6 (second review): structured bindings declare EVERY name
      // (`auto [x, y] = p` binds x AND y — not first-only). The initializer
      // is a SIBLING under init_declarator (or the range under
      // for_range_loop), never under this node, so a blanket true is exact.
      // Must precede the endsWith-declarator branch below: that rule is
      // first-only and would bind x while leaking y as a read.
      if (p.type === "structured_binding_declarator") return true
      if (p.type.endsWith("declarator") || p.type === "init_declarator") {
        return isDeclaringChainLeftmost(node)
      }
      return true
    }
    // Directive text (CGD11 contract): identifiers under preproc_* with no
    // code container between are textual (`#ifdef FEAT`), never reads.
    // Macro bodies (preproc_arg blob) are likewise never walked as code.
    const isPreprocText = (node: Node): boolean => {
      let cur: Node | null = node.parent
      while (cur) {
        const t: string = cur.type
        if (t.includes("statement") || t.includes("declaration") || t.includes("declarator") ||
            t.includes("specifier") || t.includes("enumerator") || t.includes("compound") ||
            t.includes("argument_list") || t.includes("init") || t.includes("expression") ||
            t.includes("function_definition") || t.includes("field_declaration_list")) return false
        if (t.startsWith("preproc_")) return true
        cur = cur.parent
      }
      return false
    }
    // Qualified reads (`ns::x`, `Foo::y`) resolve through scopes the
    // single-TU graph cannot see — recorded limitation, stays silent.
    const hasQualifiedAncestor = (node: Node): boolean => {
      let cur: Node | null = node.parent
      while (cur) {
        const t: string = cur.type
        if (t === "qualified_identifier") return true
        if (t.includes("statement") || t.includes("declaration") || t.includes("declarator") ||
            t.includes("expression") || t.includes("function_definition") ||
            t.includes("field_declaration_list") || t.includes("argument_list")) return false
        cur = cur.parent
      }
      return false
    }
    // Attribute names (`[[maybe_unused]]`) never name values.
    const hasAttributeAncestor = (node: Node): boolean => {
      let cur: Node | null = node.parent
      while (cur) {
        const t: string = cur.type
        if (t === "attribute" || t === "attribute_declaration" || t === "attribute_specifier") return true
        if (t.includes("statement") || t.includes("declaration") || t.includes("function_definition") ||
            t.includes("expression") || t.includes("field_declaration_list")) return false
        cur = cur.parent
      }
      return false
    }
    // CP1 callee climb: the callee of a call is a call, never a use —
    // including through template wrappers (`f<T>()`), dependent names
    // (`x.template m<T>()`) and defense parentheses (`(f)(x)`, the Windows
    // min/max idiom the calls branch already unwraps). Without the climb,
    // every explicit-template call emitted calls+uses for one target.
    // CPPD14: the span of a member leaf, seen THROUGH template wrappers.
    // `key.get_ref<string_t&>()` parses as identifier(get_ref) < template_function
    // < field_expression < call_expression, so the member-leaf guard (which tests
    // the identifier's own parent for the field role) missed it and the identifier
    // was published as a bare value read — `uses push_back -> get_ref`, an edge the
    // oracle does not derive and the analyzer only hid before behind an accidental
    // local binding. The calls branch does not own the site either (the callee is a
    // field_expression, so isCallCallee stops short and the oracle derives no call),
    // so the oracle-consistent outcome is silence: the member leaf is owned by the
    // field path, and a template argument list does not change whose leaf it is.
    const memberLeafTop = (node: Node): Node => {
      let top: Node = node
      let p: Node | null = node.parent
      while (p && (p.type === "template_function" || p.type === "template_method" || p.type === "dependent_name")) {
        top = p
        p = p.parent
      }
      return top
    }
    const isMemberLeaf = (node: Node): boolean => {
      const top = memberLeafTop(node)
      const p = top.parent
      if (!p || p.type !== "field_expression") return false
      const field = p.childForFieldName("field")
      return !!field && field.startIndex === top.startIndex
    }
    const isCallCallee = (node: Node): boolean => {
      let top: Node = node
      let p: Node | null = node.parent
      while (p && (p.type === "template_function" || p.type === "template_method" ||
          p.type === "dependent_name" || p.type === "parenthesized_expression")) {
        top = p
        p = p.parent
      }
      if (!p || p.type !== "call_expression") return false
      const fnField = p.childForFieldName("function")
      if (fnField) return fnField.startIndex === top.startIndex && fnField.endIndex >= top.endIndex
      const first = p.namedChild(0)
      return !!first && first.startIndex === top.startIndex && first.endIndex >= top.endIndex
    }
    // CP1: is this the defined FUNCTION's own declarator name (not a
    // parameter)? It declares the entity, never a local — binding it
    // would self-shadow same-named overload reads (oracle parity).
    const isFunctionOwnName = (node: Node): boolean => {
      let up: Node | null = node.parent
      while (up) {
        if (up.type === "parameter_list" || up.type === "parameter_declaration") return false
        if (up.type === "function_declarator" && up.parent && up.parent.type === "function_definition") return true
        up = up.parent
      }
      return false
    }
    // Enclosing function scope for locals lookup (lambdas have no scope —
    // their bodies read the enclosing function's bindings, correctly).
    const enclosingFunctionScope = (): any | null => {
      for (let i = scopeStack.length - 1; i >= 0; i--) {
        const s = scopeStack[i]
        if (s.kind === ASTEngine.SymbolKind.Function || s.kind === ASTEngine.SymbolKind.Method ||
            s.kind === ASTEngine.SymbolKind.Constructor) return s
      }
      return null
    }
    // D5: is the enclosing scope a function body? One predicate for the three
    // places that need it — the function branch (a nested `function_definition` is
    // a local direct-initialization, never a definition), and the two alias
    // spellings (`using X = Y;` and `typedef Y X;`, which are the same
    // block-scoped construct under the same CGD20 rule).
    //
    // It reads the SCOPE, not the tree: a Function/Method/Constructor
    // `parentContext` means the walk is inside a body, which is the fact the
    // rules are about. `classScope` (an out-of-line `Foo::bar`) is deliberately
    // NOT consulted — that is a class member's scope, and a member of `Foo` is
    // not a local of anything.
    const ownerIsFunctionScope = (ctx: Scope | undefined): boolean =>
      !!ctx && (ctx.kind === ASTEngine.SymbolKind.Function ||
        ctx.kind === ASTEngine.SymbolKind.Method ||
        ctx.kind === ASTEngine.SymbolKind.Constructor)
    // CP1 resolution: file-scope value, enclosing-class member,
    // enclosing/used-namespace member, or global enum member.
    const isResolvableRead = (name: string): boolean => {
      if (fileScopeValues.has(name)) return true
      const enclosingNs: string[] = []
      for (let i = scopeStack.length - 1; i >= 0; i--) {
        const s = scopeStack[i]
        if (s.kind === ASTEngine.SymbolKind.Class || s.kind === ASTEngine.SymbolKind.Struct) {
          const mm = classMembers.get(s.name)
          if (mm && mm.has(name)) return true
        }
        // CP5: out-of-line member scope carries its class (see Scope).
        if (
          (s.kind === ASTEngine.SymbolKind.Function || s.kind === ASTEngine.SymbolKind.Method ||
            s.kind === ASTEngine.SymbolKind.Constructor) && s.classScope
        ) {
          const mm = classMembers.get(s.classScope)
          if (mm && mm.has(name)) return true
        }
        if (s.kind === ASTEngine.SymbolKind.Namespace && s.name !== CPP_ANONYMOUS) enclosingNs.push(s.name)
      }
      for (const ns of enclosingNs) {
        const nm = namespaceValues.get(ns)
        if (nm && nm.has(name)) return true
      }
      for (const used of usedNamespaces) {
        const nm = namespaceValues.get(used)
        if (nm && nm.has(name)) return true
      }
      return false
    }
    // Parameter names of one declarator (K&R n/a in C++).
    // CPPD12: the DECLARED name of a declarator, down the declarator CHAIN
    // (pointer/reference/array/parenthesized wrappers, `(*fp)(int)`) and NEVER from
    // the initializer. The extraction it replaces was `findChild(d, "identifier")` —
    // a SHALLOW, document-order lookup — and an `init_declarator`'s named children
    // are [declarator, initializer], so `int *p = g;` yielded `g`. That single wrong
    // name propagated twice: the local was BOUND as `g` (suppressing every read of
    // the real `g` — nlohmann-json full extent lost `uses -> environ`, whose read is
    // `char **Environ = environ;`), and the symbol was PUBLISHED as `g`. Where the
    // declarator was wrapped with no initializer the old lookup found nothing at
    // all, so `char **environ;` and `int a[4];` published no symbol either.
    const declaredNameNode = (node: Node | null): Node | null => {
      let cur: Node | null = node
      while (cur) {
        if (cur.type === "identifier" || cur.type === "field_identifier") {
          // D1, DECLARED-NAME GATE. This is the single choke point every
          // declared name in the analyzer passes through (`declaredValueName`,
          // `declaratorParamNames`, the field/variable branch, the lambda and
          // catch bindings), so the invariant is structural rather than a
          // convention repeated at each push site: a DECLARED name is one the
          // source spells as an identifier, and C++ has no identifier spelled
          // with a keyword. What actually arrives here is the grammar's
          // recovery — measured `friend` (property), `noexcept` (function),
          // `for`/`switch` (method) and `static_cast` (variable) as published
          // symbol names over the real corpora. A keyword declarator is a
          // macro or a damaged region, never a declaration.
          if (!isCppSpelledName(cur.text)) return null
          return cur
        }
        // CPPD12b: the chain must never NAME A FUNCTION where a value is expected.
        // A function declarator whose own declarator is a bare name declares a
        // function (`void JSON_ASSERT(int);`), so descending through it is how the
        // first cut of this fix minted `variable:assert_invariant`,
        // `property:JSON_ASSERT`, `variable:dump` … from ERROR-recovered macro
        // statements — and one of those new names made `key.get_ref<string_t&>()`
        // resolvable, adding three fabricated `push_back -> get_ref` uses edges at
        // the nlohmann-json full extent. Measured at json_v3_10_5.hpp:7701: the
        // `JSON_ASSERT(...)` statement is folded INTO the preceding field_declaration
        // as a second declarator, reached through a parenthesized_declarator — so the
        // guard has to sit at every step, not on the top declarator only. A function
        // POINTER is still a value: its inner step is a parenthesized/pointer
        // declarator, never a bare name.
        if (cur.type === "function_declarator" || cur.type === "abstract_function_declarator") {
          const inner: Node | null = cur.childForFieldName?.("declarator") ?? null
          if (!inner || inner.type === "identifier" || inner.type === "field_identifier" ||
              inner.type === "qualified_identifier" || inner.type === "operator_name" ||
              inner.type === "destructor_name" || inner.type === "type_identifier") {
            return null
          }
        }
        const viaField: Node | null = cur.childForFieldName?.("declarator") ?? null
        let next: Node | null = viaField
        if (!next) {
          for (let k = 0; k < cur.namedChildCount; k++) {
            const c = cur.namedChild(k)
            if (c && (c.type.endsWith("declarator") || c.type === "identifier" || c.type === "field_identifier")) { next = c; break }
          }
        }
        cur = next
      }
      return null
    }
    // CPPD12b: the declared name of a VALUE declaration — never a function's. The
    // chain walk above reaches a function name through `function_declarator`
    // (`void JSON_ASSERT(int);` names JSON_ASSERT), and publishing that as a
    // variable is wrong. It is also how the first cut of this fix leaked: the
    // fallback below fires precisely where the function branch did NOT (macro-shaped
    // and ERROR-recovered declarations), so it minted `variable:assert_invariant`,
    // `property:JSON_ASSERT`, `variable:dump` … and one of those new names made
    // `key.get_ref<string_t&>()` resolvable, adding three fabricated uses edges
    // (`push_back -> get_ref`) at the nlohmann full extent. A function-pointer
    // variable (`int (*fp)(int);`) is still a VALUE: its function_declarator's
    // declarator is a parenthesized/pointer declarator, not a bare name.
    const declaredValueName = (node: Node | null): Node | null => {
      const decl: Node | null = node?.childForFieldName?.("declarator") ?? null
      if (!decl) return null
      if (decl.type === "function_declarator" || decl.type === "abstract_function_declarator") {
        const inner: Node | null = decl.childForFieldName?.("declarator") ?? null
        if (!inner || inner.type === "identifier" || inner.type === "field_identifier" ||
            inner.type === "qualified_identifier" || inner.type === "operator_name" || inner.type === "destructor_name") {
          return null
        }
      }
      return declaredNameNode(decl)
    }
    const declaratorParamNames = (decl: Node | null): string[] => {
      const out: string[] = []
      if (!decl) return out
      const walk: Node[] = [decl]
      while (walk.length > 0) {
        const m = walk.pop()!
        // CPPD13: the DECLARED NAME of a parameter comes off the declarator
        // chain, never off the default value (`declaredNameNode`). The old
        // extraction was the same shallow, document-order lookup CPPD12 fixed for
        // variables, so a parameter whose declarator is wrapped published the
        // wrong name or none at all.
        //
        // This roster is deliberately `parameter_declaration` ONLY. A defaulted
        // parameter (`optional_parameter_declaration`, `const bool strict = true`)
        // is bound by the shared declaration-position rule at its own node in walk
        // order, exactly like every other declaring occurrence in this analyzer
        // (measured: fixture cpp/wrapped-declarator-names-612 pins `no uses ->
        // strict` for all three spellings of the same parameter, and CPPD17/18's
        // wrapped declarators were the only shape where that binding failed — for
        // a different reason, a missing function scope). Pre-binding optional
        // parameters here would move the binding EARLIER than the parameter's own
        // declaration node, which changes flow-sensitive results for shapes like
        // `void f(int a = b, int b = 1)` where the default legitimately reads an
        // outer `b`; the walk-order rule is the one the family contract describes.
        if (m.type === "parameter_declaration") {
          const nm = declaredNameNode(m)
          if (nm) out.push(nm.text)
          continue
        }
        for (let k = 0; k < m.namedChildCount; k++) {
          const c = m.namedChild(k)
          if (c) walk.push(c)
        }
      }
      return out
    }

    /**
     * M60.P1: the PUBLISHED parameter list, as the family's `Parameter[]`.
     *
     * The lane already read every parameter's name — `declaratorParamNames`
     * above, for the local-binding roster — and threw the rest away. The
     * declared payload field `parameters` was therefore never produced, which
     * the M60 payload-seam matrix recorded as a DEAD emit cell
     * (`UniversalSymbol.parameters`, 20 of 33 languages alive, cpp not among
     * them) while this analyzer's own documentation claimed the row was
     * supported. The data was in hand the whole time; the field was simply
     * never filled.
     *
     * Each parameter is read the way the C++ signature reads, from the
     * `parameter_declaration`'s own type/declarator split — never from a
     * document-order scan of its text:
     *
     *   - `type`           the declaration-specifier, which INCLUDES the
     *                      declarator's own prefix operators — the slice is taken
     *                      at the NAME node, not at the declarator, because a
     *                      `reference_declarator`'s text is `& b` and its start
     *                      index points at the `&`. Slicing at the declarator
     *                      (the shape `buildParamSig` used) turns
     *                      `const std::string& b` into `const std::string` and
     *                      `const char* p` into `const char`, which is a WRONG
     *                      type and not a cosmetic one.
     *   - `name`           the declarator's declared name (CPPD12/CPPD13)
     *   - `defaultValue`   the `default_value` field, when the grammar gives one
     *   - `isOptional`     a defaulted parameter is optional at the call site;
     *                      C++ has no other optionality. The default itself is
     *                      NOT a binding — it is read by the walk-order
     *                      declaration-position rule at its own node, so
     *                      pre-binding it here would move the binding EARLIER
     *                      than the parameter's own declaration node and change
     *                      flow-sensitive results for a shape like
     *                      `void f(int a = b, int b = 1)`, where the default
     *                      legitimately reads an outer `b`.
     *
     * Both parameter node types are read, and the difference between them IS the
     * optionality: `parameter_declaration` (`int a`) and
     * `optional_parameter_declaration` (`int c = 3`) are distinct nodes in this
     * grammar, which is why the NAME roster above is deliberately
     * `parameter_declaration`-only.
     */
    const declaratorParameters = (decl: Node | null): ASTEngine.Parameter[] => {
      const out: ASTEngine.Parameter[] = []
      if (!decl) return out
      const paramsNode: Node | null = decl.childForFieldName?.("parameters") ?? this.findChild(decl, "parameter_list") ?? null
      if (!paramsNode) return out
      for (let i = 0; i < paramsNode.namedChildCount; i++) {
        const p = paramsNode.namedChild(i)
        if (!p) continue
        if (p.type === "comment") continue
        // A variadic `...` is a parameter with no name and no type; the family
        // shape has no slot for it, and inventing one would be a name a consumer
        // cannot resolve.
        if (p.type === "variadic_parameter_declaration") continue
        if (p.type !== "parameter_declaration" && p.type !== "optional_parameter_declaration") continue
        const nameNode = declaredNameNode(p)
        if (!nameNode) continue
        // type = everything the parameter writes BEFORE the name, which keeps
        // the `*`/`&`/`&&` that belong to the declarator's own prefix.
        const cut = nameNode.startIndex - p.startIndex
        const type = cut > 0 ? p.text.slice(0, cut).trim() : ""
        const param: ASTEngine.Parameter = { name: nameNode.text }
        if (type) param.type = type
        const defaultNode: Node | null = p.childForFieldName?.("default_value") ?? null
        if (defaultNode || p.type === "optional_parameter_declaration") {
          if (defaultNode) param.defaultValue = defaultNode.text
          param.isOptional = true
        }
        out.push(param)
      }
      return out
    }

    /**
     * M60.P1: the declared RETURN TYPE of a function or method, as the payload
     * field `returnType` — which was likewise never produced while the doc
     * claimed it.
     *
     * Two spellings, and the second is the one that is easy to get wrong:
     *
     *   `std::string name() const`      -> the declaration's `type` field
     *   `auto f() const -> std::string` -> the `type` field is `auto` and the
     *                                      REAL type is the `trailing_return_type`
     *                                      CHILD of the declarator (measured, not
     *                                      a field: `function_declarator
     *                                      [trailing_return_type [-> ,
     *                                      type_descriptor]]`)
     *
     * A trailing return type is not exotic C++ — it is how `decltype(auto)` and
     * every deduced-return function is written, and this lane's own fixtures use
     * it. Reading only the `type` field would publish `auto` for every one of
     * them, and `auto` is a name that resolves to nothing.
     *
     * Both arguments are passed in rather than re-found: the trailing type is a
     * child of the DECLARATOR and the plain type is a field of the DECLARATION, so
     * finding either one from the other means a `findChild` walk on the hot path
     * for a node the caller already has in hand.
     *
     * D17/D27 (decorated head). A macro standing before the return type is a
     * DECORATOR, and the `type` field then holds either the decorator alone or the
     * decorator and the type TOGETHER — the grammar splits the two itself when it
     * can:
     *
     *   LIB_EXPORT  void Shutdown();           -> specifier[macro_specifier LIB_EXPORT,
     *   DOCTEST_INTERFACE bool operator==(…);      primitive_type void/bool]
     *
     * Publishing the field's whole text gave ONE C++ function two different return
     * types in one index — the header said `LIB_EXPORT void`, its out-of-line
     * definition in the .cpp said `void` (87 rows over the two pinned corpora) —
     * and `returnType` is an overload-resolution input, not a display field. So the
     * decorator is peeled and the declared type is REBUILT from the specifier's
     * non-macro children, joined by a single space (D27: `unsigned   long   long
     * Counter()` publishes `unsigned long long`).
     *
     * When the `type` field is the DECORATOR ALONE the grammar has displaced the
     * type, and WHERE it went is read off the recovery rather than guessed — the two
     * arms this delegates to (`phantomQualifierType` for a type rejoined to the name,
     * `displacedReturnType` for a type left inside the recovery's ERROR). Neither
     * arm fires and the head is recovered => the decorator stands alone, which is a
     * CONSTRUCTOR's decorated head: the construct states no type, and a macro name
     * published there is a claim about a signature that does not exist. A bare
     * all-caps spelling with a clean head keeps its field, because that is a real
     * type a source may declare (`typedef void* HANDLE; … HANDLE Open();`) — the
     * spelling alone can never be the test.
     */
    /**
 * The override-matching SIGNATURE of a parameter list: the parameter TYPES only.
 *
 * CPPD5 (M37.9, fmt gtest.h): parameter NAMES are not part of a C++ signature, and
 * the gtest idiom of commenting an unused name out (`const TestInfo& /*test_info*\/`)
 * made the old full-text comparison diverge from the base declaration. Parameter
 * types are the only thing that discriminates an overload.
 *
 * **It was reading the NAMES again.** This function's own comment said "names,
 * comments and whitespace never enter the signature" and the measurement says they
 * did: the name lookup was a SECOND, weaker rule (a `declarator`-FIELD chain only),
 * so a parameter declared `const Context& context` — whose name sits under a
 * `reference_declarator` as a plain NAMED child, not a field — resolved to no name
 * node, and the whole parameter text including `context` became the "type". A base
 * naming its parameter `report` and a derived naming the SAME TYPE `reports` then
 * produced two different signature keys and no `overrides` edge. Measured on the two
 * pinned C++ corpora, `cpp-sample/include/benchmark/reporter.h`:
 *
 *   register cls=BenchmarkReporter m=ReportContext sig="const Context& context"
 *   register cls=ConsoleReporter  m=ReportContext sig="const Context& context"   <- matched
 *   register cls=BenchmarkReporter m=ReportRuns     sig="const std::vector<Run>& report"
 *   register cls=JSONReporter     m=ReportRuns     sig="const std::vector<Run>& reports" <- NOT matched
 *
 * Both halves are wrong in the same way: a name is not part of a C++ signature, so
 * two declarations of the same type with different parameter names ARE the same
 * signature and one of them overriding the other is real virtual dispatch.
 *
 * The rule is now the analyzer's SINGLE declared-name funnel (`declaredNameNode`),
 * which is the same one the published `parameters` payload uses — the two had
 * drifted into a second answer about a second question, and the divergence was
 * invisible because the payload's own fixture passes while the override key does
 * not. Also handles the `= <default>` value (`optional_parameter_declaration`),
 * which is not part of a signature either.
 *
 * Declared as a closure rather than a method for exactly that reason: it has to
 * reach `declaredNameNode`, which lives in the walk, and a method cannot. That is
 * also why the private `declaredNameNodeFor` it used to call is gone — keeping it
 * would have left two name rules in the file, one of which is the wrong one.
 */
const buildParamSig = (parametersNode: Node | null): string => {
  if (!parametersNode) return ""
  const parts: string[] = []
  for (let i = 0; i < parametersNode.namedChildCount; i++) {
    const pc = parametersNode.namedChild(i)
    if (!pc) continue
    if (pc.type === "comment") continue
    if (pc.type === "variadic_parameter_declaration") {
      parts.push("...")
      continue
    }
    if (pc.type !== "parameter_declaration" && pc.type !== "optional_parameter_declaration") {
      // stray nodes: include raw text, as before — an unreadable parameter is
      // not silently dropped, because a dropped one makes two signatures equal
      continue
    }
    // `= default` / `= expr` is not part of the signature either; the type text
    // precedes the `=`.
    const eqAt = pc.text.indexOf("=")
    const nameNode = declaredNameNode(pc)
    let t = pc.text
    if (nameNode) {
      const cut = nameNode.startIndex - pc.startIndex
      if (cut > 0) t = t.slice(0, cut)
    } else if (eqAt !== -1) {
      t = t.slice(0, eqAt)
    }
    t = t.trim()
    if (t) parts.push(t)
  }
  return parts.join(",")
}

const declaredReturnType = (node: Node | null, declarator: Node | null): string | undefined => {
      if (declarator) {
        const tail: Node | null = this.findChild(declarator, "trailing_return_type") ?? null
        const td: Node | null = tail ? (this.findChild(tail, "type_descriptor") ?? tail.namedChild(0)) : null
        const t = td?.text?.trim()
        if (t) return t
      }
      const typeField: Node | null = node?.childForFieldName?.("type") ?? null
      if (!typeField) return undefined
      if (typeField.type === "macro_prefixed_type_specifier") return specifierTypeText(typeField)
      const stated = collapseSpaces(typeField.text)
      if (!stated) return undefined
      if (!isMacroSpelling(stated)) return stated
      const rejoined = phantomQualifierType(declarator?.childForFieldName?.("declarator") ?? null)
      if (rejoined) return rejoined
      if (!node) return stated
      const displaced = this.displacedReturnType(node, declarator)
      if (displaced) return displaced
      return this.recoveredDecoratorHead(node, declarator) ? undefined : stated
    }

    /**
     * The ONE place a cpp function symbol is built. Every path that publishes a
     * function-like declaration calls it — the member arm (which is also the
     * destructor/constructor/out-of-line arm) and the friend arm — so the shared
     * discipline lives here instead of being re-derived per construct: the node's
     * range, its complexity, the declared signature, the decorators, and the OWNER.
     *
     * The caller decides what is specific to the construct — name, kind, owner,
     * visibility, whether it is static, and the metadata flags — and this function
     * decides how a symbol STATES it:
     *
     *   * `parameters`/`returnType` are OMITTED rather than emitted empty when there
     *     is no real signature: an empty list is a claim that the function takes no
     *     arguments, and for one that genuinely takes none (`void f()`) that is a
     *     true claim worth making, so only the unknowable case is withheld.
     *   * the owner name `global` is this analyzer's FILE-SCOPE SENTINEL, the answer
     *     `friendBodyOwner` gives when the walk published no enclosing scope. It is
     *     not a name any translation unit can declare, so it never reaches the
     *     symbol: the owner becomes absent, and `ownerKind` with it (an owner KIND
     *     describing no owner is a claim about nobody).
     *
     * The macro-heading branch is deliberately NOT a caller: it publishes a macro
     * heading — `isCppFunction: false`, no signature to read — not a C++ function.
     */
    const buildFunctionSymbol = (
      node: Node,
      declarator: Node | null,
      parts: {
        name: string
        kind: ASTEngine.SymbolKind
        metadata: Record<string, unknown>
        visibility?: string
        ownerName?: string
        ownerKind?: ASTEngine.SymbolKind
        isStatic?: boolean
        decorators?: string[]
      },
    ): ASTEngine.UniversalSymbol => {
      const parameters = declaratorParameters(declarator)
      const returnType = declaredReturnType(node, declarator)
      const ownerName = parts.ownerName === "global" ? undefined : parts.ownerName
      const decorators = parts.decorators ?? []
      return {
        name: parts.name,
        kind: parts.kind,
        range: this.nodeToRange(node),
        complexity: this.methodComplexityCpp(node),
        visibility: parts.visibility || "public",
        // Absent for a construct with no linkage of its own (a friend definition),
        // present-and-false for every member declaration: the store reads the KEY.
        ...(parts.isStatic === undefined ? {} : { isStatic: parts.isStatic }),
        ownerName,
        ownerKind: ownerName === undefined ? undefined : parts.ownerKind,
        ...(parameters.length > 0 ? { parameters } : {}),
        ...(returnType ? { returnType } : {}),
        ...(decorators.length > 0 ? { decorators } : {}),
        metadata: { isCppFunction: true, ...parts.metadata },
      }
    }

    // ═══════════════════════════════════════════════════════════════════════════════════════════
    // task-22 MILESTONE 5 — RECEIVER-TYPING OWNER EVIDENCE (metadata-only, flag-gated, fail-closed).
    //
    // The index arms moved the rows whose owner is SPELLED (`Class::method`). This block handles the
    // three DECLARATION-BEARING receiver classes the whole-population census priced at 38,106 rows
    // (`CPP-RECEIVER-TYPING.md`): `constructor-temp` (owner type spelled at the call site),
    // `typed-local` (receiver's written declaration type in this function), and `implicit-this` (bare
    // callee in a class method whose class declares the member). It attaches metadata.owner — a fact
    // the gate's owner channel already models — and NOTHING ELSE: no row emitted, no row suppressed.
    //
    // EVERY emission requires ALL of: BB_CPP_INDEX_CONSUME=1 · a COMPLETE project index · the owner
    // class-like in the index · the index's INHERITANCE-CLOSED member view declaring the leaf. The
    // `opaque` class (chained `f().m()`, `auto`-typed receivers) gets NOTHING: the owner must be
    // spelled or written, never guessed. The same gate discipline as the qualified-owner emission.
    // ═══════════════════════════════════════════════════════════════════════════════════════════
    const INDEX_CLASS_KINDS = new Set(["class", "struct", "union"])
    const enclosingClassForOwner = (): string => {
      for (let i = scopeStack.length - 1; i >= 0; i--) {
        const sc = scopeStack[i]
        if (sc.kind === ASTEngine.SymbolKind.Class || sc.kind === ASTEngine.SymbolKind.Struct || sc.kind === ASTEngine.SymbolKind.Union) return sc.name
        if ((sc.kind === ASTEngine.SymbolKind.Function || sc.kind === ASTEngine.SymbolKind.Method || sc.kind === ASTEngine.SymbolKind.Constructor) && sc.classScope) return sc.classScope
      }
      return ""
    }
    const indexDeclaresMemberForOwner = (owner: string, leaf: string): boolean => {
      if (!indexUsable || indexResolution === null) return false
      const kind = indexTypeKinds.get(owner)
      if (typeof kind !== "string" || !INDEX_CLASS_KINDS.has(kind)) return false
      return indexResolution.allMembers.get(owner)?.has(leaf) === true
    }
    // The written declaration types of a function's parameters and locals. Cached per function NODE
    // (a whole-corpus call-site scan that re-walked the body per call would be quadratic).
    const writtenTypeCache = new Map<number, Map<string, string>>()
    const simpleDeclName = (decl: any, depth = 0): string => {
      if (!decl || depth > 6) return ""
      const t = String(decl.type)
      if (t === "identifier" || t === "field_identifier") return decl.text.trim()
      if (t === "init_declarator" || t === "pointer_declarator" || t === "reference_declarator" ||
          t === "array_declarator" || t === "parenthesized_declarator" || t === "attributed_declarator") {
        // `reference_declarator`/`pointer_declarator` do NOT put the inner declarator in a `declarator`
        // FIELD in this grammar (`B& b` -> reference_declarator[identifier b]) — probing the tree was
        // the only way to see that, and reading the field alone silently dropped every reference
        // parameter from the written-type table.
        const inner = decl.childForFieldName?.("declarator") ?? decl.namedChild(Math.max(0, decl.namedChildCount - 1))
        return simpleDeclName(inner, depth + 1)
      }
      return ""
    }
    const writtenTypesOf = (fnNode: any): Map<string, string> => {
      const cached = writtenTypeCache.get(fnNode.id)
      if (cached !== undefined) return cached
      const table = new Map<string, string>()
      const add = (typeNode: any, declNode: any) => {
        if (!typeNode) return
        const nm = simpleDeclName(declNode)
        if (nm === "" || !isIdentifierShapeWithDollar(nm)) return
        if (!table.has(nm)) table.set(nm, String(typeNode.text ?? ""))
      }
      const scan = (n: any, depth = 0) => {
        if (!n || depth > 30) return
        const t = String(n.type)
        if (t === "parameter" || t === "parameter_declaration" || t === "optional_parameter_declaration") {
          add(n.childForFieldName?.("type"), n.childForFieldName?.("declarator"))
          return
        }
        if (t === "declaration") {
          // EVERY DECLARATOR, not only the first. A `declaration` names its type ONCE (the `type`
          // field) and then lists its declarators: the FIRST is the `declarator` field, and any
          // further ones are POSITIONAL named children with no field of their own. Reading only the
          // field therefore types the first name and silently DROPS the rest — `Widget a, b;` typed
          // `a` and left `b` untyped, so `b.draw()` carried no receiver evidence. MEASURED (the
          // lane's own control `script/m14/cpp-receiver-wave-verify.ts`): the second declarator was
          // the one shape the written-type table missed.
          const typeNode = n.childForFieldName?.("type")
          const firstDecl = n.childForFieldName?.("declarator")
          add(typeNode, firstDecl)
          for (let i = 0; i < n.namedChildCount; i++) {
            const c = n.namedChild(i)
            // KAD2/TSD2: SPAN identity, not wrapper identity — `childForFieldName` returns a FRESH
            // wrapper per call, so `c === typeNode` was ALWAYS false and these two fields were re-added
            // as if they were extra declarators.
            if (sameTsNode(c, typeNode) || sameTsNode(c, firstDecl)) continue
            add(typeNode, c)
          }
          return
        }
        if (t === "for_range_loop") {
          // THE RANGE-FOR'S FIELDS NAME WHAT THEY SAY, and an earlier version of this branch got
          // that exactly backwards. The pinned grammar was PROBED (2026-11-17, the shipped parser):
          // `for (Widget w : widgets())` gives `type` = type_identifier `Widget` and `declarator` =
          // identifier `w`. The branch used to EXCLUDE those two fields and read the first two
          // NON-field named children instead (the range expression and the loop body), because a
          // comment claimed the fields pointed at those — so the table learned nothing for a
          // range-for. While the exclusion guard was wrapper-identity (`===`, always false) the
          // positional scan accidentally produced the right pair; the KAD2 fix made the guard real
          // and the branch became a live gap (`cpp-receiver-wave-verify` measured 5 of 6 shapes).
          // Read the fields; keep the positional scan only as a fallback for a grammar whose fields
          // really do point at the range expression and the body.
          const typeField = n.childForFieldName?.("type")
          const declField = n.childForFieldName?.("declarator")
          if (typeField && declField && simpleDeclName(declField) !== "") {
            add(typeField, declField)
          } else {
            let written: any = null
            let declared: any = null
            for (let i = 0; i < n.namedChildCount; i++) {
              const c = n.namedChild(i)
              if (sameTsNode(c, typeField) || sameTsNode(c, declField)) continue
              if (!written) { written = c; continue }
              if (!declared) { declared = c; break }
            }
            add(written, declared)
          }
        }
        for (let i = 0; i < n.namedChildCount; i++) scan(n.namedChild(i), depth + 1)
      }
      const decl = fnNode.childForFieldName?.("declarator")
      if (decl) scan(decl)
      const body = fnNode.childForFieldName?.("body") ?? fnNode.namedChild(fnNode.namedChildCount - 1)
      if (body) scan(body)
      writtenTypeCache.set(fnNode.id, table)
      return table
    }
    const writtenTypeOfReceiver = (name: string): string => {
      const fnScope = enclosingFunctionScope()
      const fnNode = (fnScope as any)?.node
      if (!fnNode) return ""
      return writtenTypesOf(fnNode).get(name) ?? ""
    }
    const typeLeafOf = (typeText: string): string => {
      let t = String(typeText ?? "")
      const lt = t.indexOf("<")
      if (lt > 0) t = t.slice(0, lt)
      for (const kw of ["const", "volatile", "static", "typename", "struct", "class", "union", "enum"]) t = t.split(kw).join(" ")
      t = collapseTypeNoise(t)
      const cut = Math.max(t.lastIndexOf("::"), t.lastIndexOf(" "))
      const leaf = (cut >= 0 ? t.slice(cut + 1) : t).trim()
      return isIdentifierShapeWithDollar(leaf) ? leaf : ""
    }
    const templatePointeeOf = (typeText: string): string => {
      const lt = typeText.indexOf("<")
      const gt = typeText.lastIndexOf(">")
      if (lt < 0 || gt <= lt) return ""
      return typeLeafOf(typeText.slice(lt + 1, gt).split(",")[0] ?? "")
    }
    const OWNER_WRAPPER_TYPES = new Set(["unique_ptr", "shared_ptr", "weak_ptr", "auto_ptr", "optional", "reference_wrapper", "atomic"])
    const ownerCallLeafName = (n: any, depth = 0): string => {
      if (!n || depth > 6) return ""
      const t = String(n.type)
      if (t === "identifier" || t === "field_identifier" || t === "type_identifier") return n.text.trim()
      if (t === "qualified_identifier") { const parts = String(n.text).split("::"); return parts[parts.length - 1].trim() }
      if (t === "template_function" || t === "template_method") return ownerCallLeafName(n.namedChild(0), depth + 1)
      if (t === "field_expression") return ownerCallLeafName(n.childForFieldName?.("field"), depth + 1)
      return ""
    }
    /** The truthful owner a call's receiver evidence names, or {} — see the block comment above. */
    const indexReceiverOwnerFacts = (callee: any, leaf: string): Record<string, unknown> => {
      if (!indexUsable || leaf === "" || !callee) return {}
      if (callee.type === "field_expression") {
        const obj = callee.childForFieldName?.("argument") ?? callee.namedChild(0)
        if (!obj) return {}
        if (obj.type === "call_expression") {
          const innerCallee = obj.childForFieldName?.("function") ?? obj.namedChild(0)
          const owner = ownerCallLeafName(innerCallee)
          return owner !== "" && indexDeclaresMemberForOwner(owner, leaf) ? { owner } : {}
        }
        if (obj.type === "new_expression") {
          const typeNode = obj.childForFieldName?.("type") ?? null
          const owner = typeNode ? typeLeafOf(String(typeNode.text ?? "")) : ""
          return owner !== "" && indexDeclaresMemberForOwner(owner, leaf) ? { owner } : {}
        }
        if (obj.type === "identifier") {
          const written = writtenTypeOfReceiver(obj.text.trim())
          if (written === "") return {}
          const holder = typeLeafOf(written)
          if (OWNER_WRAPPER_TYPES.has(holder)) {
            const pointee = templatePointeeOf(written)
            return pointee !== "" && indexDeclaresMemberForOwner(pointee, leaf) ? { owner: pointee } : {}
          }
          return holder !== "" && indexDeclaresMemberForOwner(holder, leaf) ? { owner: holder } : {}
        }
        return {}
      }
      if (callee.type === "identifier") {
        // IMPLICIT-THIS: an unqualified call inside a member function. C++ name lookup finds the
        // class's own member first, so the enclosing class is the owner WHEN it (or an ancestor in
        // the index's closure) declares the leaf. No enclosing function -> no emission (a class
        // scope's recovery calls are not calls).
        if (enclosingFunctionScope() === null) return {}
        const enclosing = enclosingClassForOwner()
        return enclosing !== "" && indexDeclaresMemberForOwner(enclosing, leaf) ? { owner: enclosing } : {}
      }
      return {}
    }

    // ═══════════════════════════════════════════════════════════════════════════════════════════
    // LOCAL ENCLOSING-CLASS RECEIVER EVIDENCE (index-free) — the per-file half of receiver typing.
    //
    // The four shapes above are INDEX-gated: with no complete project index they emit nothing, and
    // that is the DEFAULT state of every caller that does not build one. But one receiver shape does
    // not need an index at all: [basic.lookup.unqual] says a name used in a member-function body is
    // looked up in the class's own scope BEFORE the enclosing namespace, so a bare call from a
    // member body is bound to the enclosing class's member when that class publishes one. The
    // `this->` spelling states the same fact explicitly. Both can be checked against the analyzer's
    // OWN published symbols, which is why this is evidence rather than inference.
    //
    // WHY A POST-PASS. The class's member list is only complete after this file's symbols are
    // collected: a member declared BELOW the calling body is not in any table during the walk. A
    // walk-time check would attach the owner for `shapeBare()` and silently drop `shapeLate()` —
    // exactly the order-dependent defect cpp/local-implicit-owner exists to refuse. So the walk
    // RECORDS the candidate row and the post-pass (before the return) decides against the finished
    // symbol table.
    //
    // WHAT THIS DELIBERATELY DOES NOT DO: no name is ever assumed to be a member call because it is
    // bare (the class's published members decide), no receiver whose type is unknown is inferred
    // (typed locals stay the INDEX arm's shape), and no row is created or suppressed — metadata
    // only, the same contract the index arms carry.
    // ═══════════════════════════════════════════════════════════════════════════════════════════
    const localReceiverCandidates: Array<{ rel: ASTEngine.UniversalRelationship; owner: string; leaf: string }> = []
    /**
     * Names a BLOCK-SCOPE using-declaration introduces, per enclosing function node. A
     * `using std::swap;` inside a member function body introduces the name as if declared there
     * ([namespace.udecl]/11), which HIDES the class's member of the same spelling — so the member
     * `AssertionResult::swap` is not what `swap(...)` names after that declaration. Kept OUT of the
     * scope's `locals` set on purpose: `locals` drives the bare-`uses` shadow rule, and adding these
     * would move that edge family for a receiver-specific reason.
     */
    const fnUsingDeclNames = new Map<number, Set<string>>()
    /** The name a `using_declaration` introduces, or "" (`using namespace x;` introduces none). */
    const usingDeclaredName = (n: any): string => {
      if (!n || String(n.text ?? "").indexOf("using namespace") !== -1) return ""
      let last: any = n.namedChild(n.namedChildCount - 1)
      for (let guard = 0; last && guard < 6; guard++) {
        const t = String(last.type)
        if (t === "qualified_identifier" || t === "template_function" || t === "template_type" || t === "dependent_name") {
          last = last.namedChild(last.namedChildCount - 1)
          continue
        }
        break
      }
      const text = String(last?.text ?? "").trim()
      return isIdentifierShapeWithDollar(text) ? text : ""
    }
    /** The enclosing class a call's receiver is KNOWN to be, from the callee's spelling alone, or "". */
    const localReceiverAnchor = (callee: any): string => {
      if (!callee) return ""
      // A bare callee in a member-function body is the implicit `this` shape. `enclosingFunctionScope`
      // is required because a class SCOPE's recovery calls are not calls (the D25 rule) and the
      // enclosing class is only a receiver inside a function that has one.
      if (callee.type === "identifier") {
        if (enclosingFunctionScope() === null) return ""
        return enclosingClassForOwner()
      }
      // `this->m()` — the receiver is the enclosing class object by the grammar itself. `this` is
      // its own node type in this grammar; `(*this).m()`/`this.m` are NOT this shape (a parenthesized
      // or member-access receiver is opaque here) and fall through to "".
      // A QUALIFIED CALLEE STATES ITS OWNER. `Widget::shapeStatic()` names the class in the source, so
      // the owner is a SYNTACTIC FACT, not an inference — the index was required only because the
      // index arm also checks the member table. Emitted under `ownerFromSpelling`, and the post-pass
      // attaches it only when THIS FILE declares the owner with that member (the same guard the
      // implicit-this arm uses), so no claim can dangle outside the file.
      if (callee.type === "qualified_identifier") {
        const txt = String(callee.text ?? "")
        const parts = txt.split("::").filter((x) => x.length > 0)
        if (parts.length >= 2) {
          // A template argument list is stripped by INDEX: everything from the first `<`.
          const rawOwner = parts[parts.length - 2]
          const lt = rawOwner.indexOf("<")
          const owner = (lt >= 0 ? rawOwner.slice(0, lt) : rawOwner).trim()
          if (isIdentifierShapeWithDollar(owner)) return owner
        }
      }
      if (callee.type === "field_expression") {
        const obj = callee.childForFieldName?.("argument") ?? callee.namedChild(0)
        if (obj && String(obj.type) === "this" && enclosingFunctionScope() !== null) return enclosingClassForOwner()
        // THE THIRD INDEX-FREE RECEIVER SHAPE (deep review F9): a receiver whose TYPE IS WRITTEN IN
        // THIS FILE — `Interval other; … other.end()` or `DartScope *scope; scope->decls()`. The
        // written type is read from the enclosing function's own declarations (no index, no control
        // flow, no inference), and the post-pass still verifies that THIS FILE declares a class-like
        // `owner` with the callable member before attaching anything — so a receiver whose type lives
        // in another file is not claimed here (that is the index arm's job), and a name that happens
        // to match a type but was declared `auto` is refused by construction ('' type text).
        //
        // MEASURED CEILING of this arm on a 222-file draw: 174 rows of 21,341 calls (0.8%), because
        // only 209 of 9,288 receiver-shaped calls name a type the SAME FILE declares. It is small and
        // it is certain; the large class is cross-file and belongs to the index.
        if (obj && String(obj.type) === "identifier") {
          const written = writtenTypeOfReceiver(String(obj.text ?? "").trim())
          if (written !== "") {
            const holder = typeLeafOf(written)
            if (holder !== "" && OWNER_WRAPPER_TYPES.has(holder)) {
              const pointee = templatePointeeOf(written)
              if (pointee !== "") return pointee
            }
            if (holder !== "") return holder
          }
        }
      }
      return ""
    }
    /**
     * TRUE when a name the enclosing class also declares is SHADOWED at this call site by a
     * function-scope binding: a parameter/local already declared above the call (the analyzer's
     * flow-sensitive `locals` roster), or a block-scope using-declaration seen so far. The class
     * member is not the receiver then, and a receiver claim would be false.
     */
    const localNameShadowedAt = (name: string): boolean => {
      const fnScope: any = enclosingFunctionScope()
      if (!fnScope) return false
      if ((fnScope as any)?.locals?.has?.(name) === true) return true
      const fnNode: any = (fnScope as any)?.node
      return fnNode !== undefined && fnUsingDeclNames.get(fnNode.id)?.has(name) === true
    }

    while (stack.length > 0) {
      const item = stack.pop()!
      const { node, parentContext, isExit } = item

      if (isExit) {
        if (parentContext?.symbolRef && parentContext.isAbstract) {
          parentContext.symbolRef.isAbstract = true
          if (parentContext.symbolRef.metadata) {
            parentContext.symbolRef.metadata.isAbstract = true
          }
        }
        if (parentContext && scopeStack.length > 0 && scopeStack[scopeStack.length - 1] === parentContext) {
          scopeStack.pop()
        }
        continue
      }

      if (node.isMissing || node.hasError) {
        if (node.type === "ERROR" || node.type === "MISSING") {
          if (errors.length < 3) errors.push({
            message: `Syntax ${node.type} detected`,
            range: this.nodeToRange(node),
            severity: "warning",
          })
        }
      }

      let newContext = parentContext
      const type = node.type
      let pushedScope = false

      // 1. V8 Freeze Fix: Only check small text identifiers, not global node text
      if (type === "identifier" || type === "qualified_identifier" || type === "type_identifier") {
        const text = node.text
        if (text === "std::make_unique" || text === "std::make_shared") {
          memorySafetyScore = Math.min(100, memorySafetyScore + 5)
        }
      }
      if (type === "new_expression" || type === "delete_expression") {
        memorySafetyScore = Math.max(0, memorySafetyScore - 5)
      }

      // T1 family contract: decisions = branch constructs + short-circuit
      // operators. File-level cyclomatic was entirely absent before.
      if (
        type === "if_statement" || type === "for_statement" ||
        type === "while_statement" || type === "do_statement" ||
        type === "case_statement" || type === "catch_clause" ||
        type === "conditional_expression"
      ) {
        fileDecisions++
      } else if (type === "binary_expression") {
        const op = node.childForFieldName("operator")?.text
        if (op === "&&" || op === "||") fileDecisions++
      }

      if (type === "using_declaration") {
        // CPPD12 (deep review 2026-09-05): using-declarations emitted the
        // LEGACY {source, imported} import shape — the exact defect class the
        // C wave fixed for #include ("the persister reads imp.module and
        // DROPS imports with none"). `using namespace std;` and `using
        // std::vector;` were therefore NEVER persisted to brain_import.
        // Aligned to the family {module, items} contract (rust use:
        // module = qualified path, items = imported names; namespace form =
        // wildcard). Only FILE/NAMESPACE-scope usings are module imports — a
        // class-body `using B::f;` is a member RE-EXPORT (brings an inherited
        // member into the derived scope), not a module dependency, and stays
        // silent (no fabricated import edge).
        const inClass =
          parentContext &&
          (parentContext.kind === ASTEngine.SymbolKind.Class ||
            parentContext.kind === ASTEngine.SymbolKind.Struct ||
            parentContext.kind === ASTEngine.SymbolKind.Method ||
            parentContext.kind === ASTEngine.SymbolKind.Function ||
            parentContext.kind === ASTEngine.SymbolKind.Constructor)
        if (!inClass) {
          const targetNode = this.findChild(node, "qualified_identifier") || this.findChild(node, "identifier")
          const raw = targetNode?.text ?? ""
          const isNamespaceForm = node.text.indexOf("using namespace") !== -1
          // D1: a `using` can only import a name the source spells as an
          // identifier. A keyword here is recovery, and a module named with one
          // resolves to nothing in any store or tool.
          if (raw && isCppSpelledName(raw)) {
            const segs = raw.split("::").filter(Boolean)
            imports.push({
              module: raw,
              items: isNamespaceForm ? ["*"] : segs.length > 1 ? [segs[segs.length - 1]] : [raw],
              range: this.nodeToRange(node),
              metadata: { isImport: true, isUsingDeclaration: true, isNamespaceImport: isNamespaceForm },
            })
            // D3: one `references` edge per module, exactly as for `#include` —
            // the key is the module name, so a repeated `using std::vector;`
            // states the same dependency. The `imports` entry above is still
            // pushed for every occurrence.
            //
            // M65: the key is TYPE-SCOPED (`depKey`, declared at the include site). This
            // site emits `references` while the include sites emit `imports`/`part_of`;
            // sharing one unscoped key let a `using` and an `#include` that name the same
            // module suppress each other, which is two facts and not one. The `depKey`
            // helper is declared at the include site below, so this arm carries its own
            // equivalent spelling of the same rule rather than reading a `const` that is
            // declared later in the walk.
            const usingKey = `references\u0000${raw}`
            if (!referencesSeen.has(usingKey)) {
              referencesSeen.add(usingKey)
              relationships.push({
                // File-level dependency statement → source "global" (same
                // convention as the #include references edge above).
                source: "global",
                target: raw,
                type: ASTEngine.RelationshipType.References,
                confidence: 0.9,
                // the written path names the edge, not the `using`
                // keyword — `using namespace\n  std;` would otherwise name the line
                // above the module.
                line_number: this.nodeLine(targetNode ?? node),
                // M14-HONESTY-CONTRACT : an edge below 1.0 carries a
                // machine-readable reason code, and `classifyEvidenceTier` defaults
                // a MISSING confidence to 1 — so a 0.9 with no code is a number a
                // consumer can bucket but not explain. Measured over 929 corpus
                // files before this field existed: 625 `references` rows at 0.9 and
                // 0 of them with a code.
                //
                // What the 0.9 means here, stated so it is checkable: the edge
                // binds the NAME the source spells, and nothing inside the named
                // module. `using std::vector;` proves a dependency on `std`; it
                // does not prove which declaration of `vector` is meant, and this
                // analyzer does no header-level resolution to find out.
                metadata: {
                  isUsingDeclaration: true,
                  isImport: true,
                  relationshipType: "using_dependency",
                  reasonCode: "using-dependency-name-only",
                },
              })
            }
          }
        } else {
          // RECEIVER-SHADOW TRACKING (block-scope `using` only). A using-declaration written inside a
          // MEMBER-FUNCTION body introduces the name at block scope, hiding the class's member of the
          // same spelling — the `using std::swap; swap(a, b);` idiom, where the member `swap` is NOT
          // what the call names. `using namespace …;` introduces no name and is not tracked.
          const fnScope: any = enclosingFunctionScope()
          const fnNode: any = (fnScope as any)?.node
          if (fnNode !== undefined && node.parent && this.insideFunctionBody(node.parent)) {
            const introduced = usingDeclaredName(node)
            if (introduced !== "") {
              let set = fnUsingDeclNames.get(fnNode.id)
              if (set === undefined) {
                set = new Set()
                fnUsingDeclNames.set(fnNode.id, set)
              }
              set.add(introduced)
            }
          }
        }
      } else if (type === "alias_declaration") {
        // `using Point = std::pair<double, double>;` — the modern typedef.
        // The alias name is the `name` field (type_identifier); the value is
        // a type_descriptor. Captured as a Type symbol (matches C typedefs).
        //
        // D5, CGD20 PARITY: a FUNCTION-LOCAL alias is an execution artifact.
        // The C lane states the rule and cites it — "CGD20: function-local
        // typedefs are execution artifacts (C-D1)" (`real-c-analyzer.ts`, the
        // `type_definition` case) — and C++ has the identical construct in two
        // spellings, `using X = Y;` and `typedef Y X;`. The C++ lane had no
        // such guard, so every block-scoped alias became a `Type` symbol owned
        // by the enclosing function: 173 over 554 real C++ files, the owners
        // being macro-heading functions whose names are the literal heading
        // text (`type attoseconds owner=TEST(chrono_test, …)`). That is an edge
        // shape the documented ontology does not contain — `contains` is
        // namespace→class/enum/alias, class→method/property/constructor,
        // enum→member — and a block-scoped alias has no members, so nothing is
        // lost by not publishing it. It matches the rule this analyzer already
        // applies to a local VARIABLE ("Function-local declarations are
        // execution artifacts, not declaration sites").
        //
        // A local CLASS is deliberately still published: it has members, and
        // they need an owner. That asymmetry is the reason the rule is stated
        // here, on the alias, and not as a blanket "nothing inside a function".
        if (ownerIsFunctionScope(parentContext)) {
          newContext = parentContext
          for (let i = node.namedChildCount - 1; i >= 0; i--) {
            const child = node.namedChild(i)
            if (child) stack.push({ node: child, parentContext: newContext })
          }
          continue
        }
        const nameNode = node.childForFieldName("name") || this.findChild(node, "type_identifier")
        const name = nameNode?.text
        // D1: an alias declares a name, and a declared name is an identifier.
        if (name && isCppSpelledName(name)) {
          symbols.push({
            name,
            kind: ASTEngine.SymbolKind.Type,
            range: this.nodeToRange(node),
            visibility: parentContext?.visibility || "public",
            ownerName: parentContext?.name,
            ownerKind: parentContext?.kind,
            // #921: the type NAME's own line (a wrapped alias writes it below).
            metadata: { isTypeAlias: true, isUsingDeclaration: true, nameLine: this.nodeLine(nameNode) },
          })
        }
      } else if (type === "type_definition" || node.text.startsWith("typedef")) {
        // The other C++ spelling of the same construct, and the CGD20 parity
        // guard above applies to it identically — see the `alias_declaration`
        // branch for the full argument.
        if (ownerIsFunctionScope(parentContext)) {
          newContext = parentContext
          for (let i = node.namedChildCount - 1; i >= 0; i--) {
            const child = node.namedChild(i)
            if (child) stack.push({ node: child, parentContext: newContext })
          }
          continue
        }
        // THE NAME BEING DECLARED IS THE DECLARATOR'S, NOT THE UNDERLYING TYPE'S. This read
        // `findChild(node, "type_identifier")`, which returns the FIRST type_identifier — and in
        // `typedef Point PointAlias;` that is `Point`. Every typedef was therefore published under the
        // name of the type it aliases, so the alias's own name never existed as a symbol and nothing
        // could resolve to it (measured on fixture cpp/type-position-references-1016: the typedef
        // published `type Point`). The declarator field holds the new name; the old read stays only as
        // a fallback for a shape with no declarator identifier.
        // THE DECLARED NAME IS THE LAST `type_identifier`, and the field lookup cannot find it: this
        // grammar gives `typedef Point PointAlias;` NO `type`/`declarator` FIELDS — just two
        // `type_identifier` children in source order (probed). C's syntax puts the underlying type
        // first and the new name last, so the LAST one is the name being declared.
        const nameCandidates: Node[] = []
        for (let i = 0; i < node.namedChildCount; i++) {
          const c = node.namedChild(i)
          if (c && c.type === "type_identifier") nameCandidates.push(c)
        }
        const typeId = nameCandidates.length > 0 ? nameCandidates[nameCandidates.length - 1] : this.findChild(node, "type_identifier")
        if (typeId && isCppSpelledName(typeId.text)) {
          symbols.push({
            name: typeId.text,
            kind: ASTEngine.SymbolKind.Type,
            range: this.nodeToRange(node),
            visibility: parentContext?.visibility || "public",
            ownerName: parentContext?.name,
            ownerKind: parentContext?.kind,
            metadata: { isTypeAlias: true, nameLine: this.nodeLine(typeId) },
          })
        }
      } else if (type === "preproc_def" || type === "preproc_function_def") {
        // D9: a `#define` DECLARES a name, and this lane published none.
        //
        // Measured on the six pinned C++ corpora (1,722 files, 238,191 edges):
        // **53,765 edges target a name spelled like a macro** and the lane
        // published **0** symbols with kind `macro` — 51,113 of those edges
        // named a macro with no published symbol anywhere. Cross-file
        // (47,243) is the documented per-file scope, but **3,870 edges in 82
        // files** name a macro the SAME file `#define`s, and 0 of those 3,870
        // were function-like: they are object-like constants (`NOMINMAX`,
        // `WIN32_LEAN_AND_MEAN`, `JSON_DIAGNOSTICS`) and a `calls` edge to a
        // constant cannot be right. Those 3,870 edges name a declaration that
        // was sitting in the same file, unresolvable.
        //
        // The contract is not new and the fix is not mine: the C lane already
        // implements it (`real-c-analyzer.ts` `extractMacro`), with the rule
        // written out — "a `#define` DECLARES a name whatever its body …
        // minting the symbol is what makes the read resolvable; the
        // alternative — leaving the name unresolvable so the read stays
        // silent — is a missing true edge, and the family's contract is that a
        // missing edge is a defect while a DECLARATION is not an edge". The
        // kinds are the C lane's exactly: function-like is `Macro`,
        // object-like is `Constant`.
        //
        // Two guards, both from measured collisions:
        //   * A name the file ALREADY publishes at global scope gets no macro
        //     symbol. ATL's `DECLARE_INTERFACE_`/`STDMETHOD_` and
        //     `__declspec`-style `SHSTDAPI_` GENERATE the class or method, so
        //     the analyzer already publishes a symbol carrying that name; two
        //     symbols of one name is a graph collision, and the generated
        //     declaration is the more useful of the two.
        //   * Only when nothing else claims the name, which is why the minted
        //     count is 2,999 rather than the 3,031 `#define`s on this corpus.
        //
        // Blast radius: +2,999 symbols (1,578 `Macro` + 1,421 object-like
        // `Constant`) and +2,999 `contains` edges on the six pinned corpora —
        // exactly one containment edge per minted symbol (`global -> NAME`),
        // which is the declaration's own place in the graph. That was MEASURED,
        // not assumed: the first draft of this comment claimed the branch
        // minted no edge at all, and the count said otherwise. No
        // `calls`/`uses`/`references` edge is added or removed here, so the
        // branch can only make existing reads resolvable, never invent one.
        // Macro BODIES are still never walked as code (`isPreprocText`), so a
        // read inside a macro body stays silent exactly as before.
        //
        // 3,870 -> 21, and the 21 were a GRAMMAR limit, not this branch: a
        // `#define` the ERROR recovery swallowed yields no
        // `preproc_function_def` to mint from. All 5 remaining names share one
        // shape — a COMMENT between the `#if` and the `#define`. At
        // `unit-class_parser.cpp:2161-2163`, `#if JSON_DIAGNOSTIC_POSITIONS`
        // / `// Macro for all test cases…` / `#define SETUP_TESTCASES()`
        // parses as an `ERROR` node over rows 2163-2168 that DOES carry
        // `preproc_params` and `preproc_arg` children: the grammar recognised
        // the shape and not the rule. Same family as R1, same fix — the
        // vendored fork.
        //
        // ★ M65 — THAT GRAMMAR LIMIT IS NOW RECOVERED, AND THIS SENTENCE IS KEPT RATHER THAN
        // DELETED BECAUSE IT EXPLAINS WHY THE PRE-PASS EXISTS. `recoverSwallowedMacros()`, which
        // runs before the walk, mints a symbol for exactly the directives this branch cannot see:
        // the ones the ERROR recovery swallowed, so no `preproc_*` node was ever built. Measured
        // over fmt 10.2.1 + nlohmann-json v3.11.3: 544 such `#define` lines (3,483 in source vs
        // 2,939 nodes), 543 of them in a file with >=1 ERROR node, and 9,004 `calls` rows targeting
        // them. The pre-pass closed that: `calls` target resolution moved 77.4% -> 92.6% and the
        // genuinely-unresolved count fell 13,407 -> 4,403, with `CHECK` (6,734 rows) and
        // `CHECK_THROWS_WITH_AS` (1,079) going to zero. So the sentence above is now HISTORY: the
        // grammar still produces no node, and the analyzer no longer depends on one.
        const nameNode = node.childForFieldName("name")
        const macroName = nameNode?.text?.trim()
        if (macroName && isCppSpelledName(macroName) && !symbols.some((s) => s.name === macroName)) {
          const isFunctionLikeMacro = type === "preproc_function_def"
          const parameters: ASTEngine.Parameter[] = []
          if (isFunctionLikeMacro) {
            const paramsNode = node.childForFieldName("parameters") ?? this.findChild(node, "preproc_params")
            if (paramsNode) {
              for (let i = 0; i < paramsNode.childCount; i++) {
                const param = paramsNode.child(i)
                if (param && param.isNamed) parameters.push({ name: param.text, type: "any" })
                else if (param && (param.type === "..." || param.text === "...")) {
                  parameters.push({ name: "...", type: "variadic", modifiers: [] })
                }
              }
            }
          }
          symbols.push({
            name: macroName,
            kind: isFunctionLikeMacro ? ASTEngine.SymbolKind.Macro : ASTEngine.SymbolKind.Constant,
            range: this.nodeToRange(node),
            scope: "global",
            visibility: "public",
            parameters: isFunctionLikeMacro ? parameters : undefined,
            metadata: { isMacro: true, isFunctionLikeMacro, nameLine: this.nodeLine(nameNode) },
          })
        }
      } else if (type === "preproc_include") {
        const text = node.text
        // Family contract (c wave): ImportInfo canonical fields are
        // module/items — the persister reads imp.module ?? imp.path ??
        // imp.localName and DROPS imports with none. The legacy shape
        // { source, imported, isTypeOnly } produced no module, so C++
        // #include imports were NEVER persisted to brain_import (caught by
        // the systems-cluster e2e gate M14.0.F9, 2026-08-29). Align with c.
        // #924: the include's NAME is the `path` node's own text (`<vector>` /
        // `"Service.h"`), never a slice of the whole directive. The legacy
        // slice ran from the `include` keyword to the node's end, so EVERY
        // trailing comment rode along — `#include <vector> // vector`
        // published the module/target `vector // vector`, a string that is
        // not a name and cannot resolve. Measured on the two pinned cpp
        // corpora: 876 such names across fmt + nlohmann-json. Mirrors the C
        // lane's `getIncludePath` contract exactly, including the
        // literal-only rule (a macro-composed argument parses as a
        // call_expression under the same field and is not a resolvable
        // header name — C-D2).
        let pathNode = node.childForFieldName("path")
        if (pathNode && pathNode.type !== "string_literal" && pathNode.type !== "system_lib_string") pathNode = null
        if (!pathNode) {
          pathNode = this.findChild(node, "string_literal") ?? this.findChild(node, "system_lib_string")
        }
        const rawPath = (pathNode?.text ?? "").trim()
        const includePath = pathNode ? stripIncludeChars(rawPath).trim() : ""
        // The system-ness is a property of the WRITTEN form (`<...>` vs
        // `"..."`) — read it from the raw path node, never from the stripped
        // name, where `stripIncludeChars` has already deleted the `<`. The
        // legacy expression was `includePath.startsWith("<")` on the
        // stripped string and could therefore never be true: every system
        // include was reported as a local one. Mirrors the C lane, which
        // computes `isSystem` from the raw node text.
        const isSystem = rawPath.startsWith("<")
        if (includePath) {
          imports.push({
            module: includePath,
            items: ["*"],
            range: this.nodeToRange(node),
            metadata: { isSystemInclude: isSystem, isImport: true, isIncludeDependency: true },
          })
        }
        // depends: #include = compile-time dependency (includePath computed above)
        if (includePath) {
          // ONTOLOGY `imports` (M60/#910 family). The kind is `imports`, not
          // `references`, and this is a CONSUMER argument rather than a taste
          // argument: `src/lsp/graph_request.ts` builds its file-level
          // `dependencies` section from
          //
          //   WHERE relationship_type = 'imports' AND source_symbol_id IS NULL
          //     AND target_symbol_id IS NULL AND source_external = <file>
          //
          // so a C++ `#include` stored as `references` is not merely mislabelled —
          // it is INVISIBLE to the one reader that answers "what does this
          // translation unit depend on". The C lane made this exact relabel in
          // #910 and `script/m14/mutate-analyzer.ts` carries a mutant for it
          // ("downgrades the include edge from the first-class `imports` kind
          // back to the old `references` + metadata shape — the asymmetry every
          // harness was blind to"); nim's mutant says the same about nim.
          //
          // The metadata keys `module` and `fileLevel` are the C lane's and are
          // load-bearing: `module` is what a consumer reads as the module
          // specifier, and `fileLevel` is what tells `parallel-indexer.ts`
          // (line ~3481) that a relationship with no resolvable source symbol
          // belongs to the FILE rather than to a symbol.
          //
          // M60/#910, the ONTOLOGY correction (this round, measured): the KIND
          // was wrong, not the metadata. A `#include` is C++'s file inclusion —
          // the same construct the C lane emits as a FIRST-CLASS `imports`
          // edge, and the one every `imports`-bearing language (ts/js/python/
          // dart/bash/lua/makefile/php/rust) already emits as its own kind. C++
          // was emitting `references` + `metadata.isImport`, and the cost of
          // that is measured, not argued: the one reader that answers "what
          // does this module depend on" — the LSP usages file-level section,
          // `relationship_type IN ('imports','exports')` (`graph_request.ts`,
          // `graph_usages.ts`) — could not see a SINGLE C++ include, ever.
          // The metadata markers stay (they are the evidence: the written path,
          // system-vs-quoted); the relationship KIND now says what it is.
          // `module` and `fileLevel` let the store name the importing file on a
          // row whose source is file-scope — the same two fields the C lane
          // sets, read by `parallel-indexer`'s `importerExternal`.
          //
          // This is a LABEL move, not an edge move: measured 5,404 `#include`
          // sites in 905 corpus files, of which 5,118 were distinct module
          // names (the remainder are repeats D3 already collapses). No edge is
          // gained or lost; the count of include-dependency rows is identical
          // before and after, and `cpp/include-kind-imports` pins BOTH the new
          // kind and the absence of the old one.
          //
          // D3: one edge per dependency. The key is the EMITTED TARGET — not the written path —
          // because the guard and the row must describe the same thing.
          //
          // ★ M65: AND IT IS SCOPED BY RELATIONSHIP TYPE. The first cut of this fix keyed the shared
          // set on the target string alone, and that was a REGRESSION — caught by measuring row
          // counts before and after rather than by reading the code. `part_of` (a QUOTED include) and
          // `imports` (an ANGLE include) are TWO relationship types that can legitimately name the
          // SAME string, and they are two different facts: in fmt's `ranges-test.cc`,
          // `#include "fmt/ranges.h"` yields `part_of -> ranges` and `#include <ranges>` yields
          // `imports -> ranges`, both real, neither a duplicate of the other. Keying on the target
          // alone let the first claim the name and SUPPRESS the second: measured 5 lost `imports`
          // rows — `ranges` 1, and `any`/`optional`/`string_view`/`variant` 4 in gtest.h, where
          // `"absl/types/any.h"` etc. share a stem with `<any>`, `<optional>`, `<string_view>` and
          // `<variant>`.
          //
          // So the key is `${type} NUL ${target}`. That preserves the original D3 intent exactly —
          // one edge per (kind, dependency) — and makes cross-kind suppression impossible. All three
          // call sites share this set, so the rule holds for a `using`-dependency that names a module
          // an include also names: those are a `references` fact and an `imports` fact, not one.
          const depKey = (t: string, target: string): string => `${t}\u0000${target}`
          // The part's own file, when the caller named a project root and the file is really there.
          const includeClaim: string | null = (() => {
            // BOTH FORMS ARE CHECKED NOW (deep review F2, second half): an ANGLE include can name a
            // project header too (`#include <myproj/foo.h>` through an `-I` root), and a QUOTED one
            // can name a system header (`"stdio.h"`, measured in jq). The FORME says where the
            // compiler looks first, not where the file lives, so the file's existence is what decides
            // the claim:
            //   file on disk  -> `importProjectFile` (the project CONFIRMS it against its file list)
            //   angle + absent -> `sourcePathClaim` (external; REFUTED if a run admits that path)
            //   quoted + absent -> NO claim: that is either a system header written in quotes or a
            //                      missing part, and the two are not distinguishable from this file, so
            //                      the row stays unresolved and the lane can look at it.
            if (claimProjectRoot === "") return null
            // INCLUDE SEARCH ORDER, approximated and then VERIFIED: a quoted include is looked up
            // beside the including file first ([cpp.include]/[lex.header]), then along the project's
            // include roots. The helper tries the file's own directory and the project root; the
            // ancestors of the file's directory are the next-cheapest candidates for a project that
            // keeps `include/` or `src/` roots. Every candidate is still checked for EXISTENCE by
            // `fileClaimForTarget`, so a widened list cannot invent a file that is not there.
            const rel = String(filePath ?? "").split("\\").join("/")
            const parts = rel.split("/").slice(0, -1)
            const extra: string[] = []
            for (let i = parts.length; i >= 0; i--) extra.push([...parts.slice(0, i), includePath].filter(Boolean).join("/"))
            return fileClaimForTarget({
              projectRoot: claimProjectRoot,
              filePath,
              written: includePath,
              admittedExtensions: INCLUDE_CLAIM_EXTS,
              extraCandidates: extra,
              // THE POPULATION'S OWN CAP, passed so a claim cannot name a file the run REFUSES for
              // size: the whole-population run measured exactly **1** refuted `importProjectFile`
              // after the extension rule was fixed, and an over-cap header is the one remaining way a
              // file that exists on disk is absent from the run's list.
              maxFileSizeBytes: 1024 * 1024,
            })
          })()
          // THE EXTERNAL CLAIM WAS MEASURED, SHIPPED, AND WITHDRAWN — the number is why.
          //
          // `sourcePathClaim` ("this include names no project file") was emitted for an angle include
          // whose path no candidate of MINE resolved. At the WHOLE population the arbiter REFUTED
          // **1,524** of them: `#include <fmt/format.h>` names a file the project DOES ship, under an
          // include root this file's position cannot derive (`include/fmt/format.h`), so the claim was
          // false and clause 4 (`extFAIL = 0`) went red. An unverifiable claim is the laundering vector
          // the rule exists to stop; a claim that is refuted 1,524 times is that vector with the sign
          // reversed. It is withdrawn, not narrowed by a heuristic: no per-file test can know a
          // project's include roots, which is why the FILE claim (which stats a real path) survives and
          // this one does not.
          const isQuotedPart = !isSystem
          // ★ CLASS A WAS BUILT, MEASURED, AND WITHDRAWN — the number is why, and the ruling is
          // LANGUAGE-LEVEL so it cannot be retired by a better index.
          //
          // Retargeting an angle include to its stem was the one fix both the lead's lane and this one
          // agreed on, and it was implemented exactly as specified: retarget only when the stem matches
          // a TYPE-LIKE declaration in the caller's project index, never a variable. Measured on a
          // WHOLE-project index (duckdb, 4,698 files, `complete: true`, 681 angle includes):
          //
          //   would retarget, unguarded .......................... 76
          //   of those, the stem is a C++ STANDARD header name ..... 65  (85.5%)
          //     `vector` 33, `atomic` 16, `unordered_map` 14, `bitset` 1, `deque` 1
          //   after a standard-header guard ....................... 11
          //   of those 11, binding a POSIX system header to a
          //   type the index recorded from a USE ................... 11  (100%)
          //
          // The first class is the fabrication the brief forbids: duckdb declares its own
          // `struct vector` (`src/common/types/value.cpp`), so `#include <vector>` — which means
          // `std::vector` — would have bound to an unrelated project struct.
          //
          // The second class is the same defect one level deeper, and it is why a guard cannot fix it:
          // `sys/stat.h` was retargeted to `stat` because the INDEX records `struct stat st_;` as a
          // declaration of type `stat`. It is not. A `struct_specifier` with a NAME and NO BODY is a
          // REFERENCE to an existing type ([dcl.type.elab]); the grammar cannot tell the two apart
          // without reading the body, and `typeNodes` records both. So the index's `typeKinds` is not
          // sound as a "this name is a header" oracle, and every consumer of it inherits that.
          //
          // ⇒ THE SAFE SUBSET AFTER THE GUARD IS ZERO. A fix whose entire yield is wrong edges is not
          // a small fix, it is a new defect class, so the target stays the written path — unchanged
          // from before this round. The measurement is kept in `docs/analyzers/cpp.md` and in
          // `validation/cpp-audit/class-a-withdrawn.json` so the next round starts from the numbers
          // rather than repeating them.
          const edgeTarget = isQuotedPart ? cppPartSymbol(includePath) : includePath
          const edgeType = isQuotedPart ? "part_of" : "imports"
          if (!referencesSeen.has(depKey(edgeType, edgeTarget))) {
            referencesSeen.add(depKey(edgeType, edgeTarget))
            // PART_OF vs IMPORTS, BY THE WRITTEN FORM (see `cppPartTargetPath`):
            // a QUOTED include is the unit's own fragment ⇒ `part_of`, in the DIRECTIVE'S OWN
            // direction (the including library unit → the part), with `metadata.partRole` MANDATORY
            // ("part" for `part_of_directive`, "library" for `part_directive` — the contract's own
            // spelling). An ANGLE include is another module's header ⇒ `imports`, unchanged.
            relationships.push({
              source: "global",
              // ★ THE TARGET IS A SYMBOL, NOT A PATH (per the measured ruling). MEASURED before this
              // change: emitting the PATH gave 0 resolved of 4,612 `part_of` edges — 100 % unresolved —
              // because the arbiter resolves TARGET STRINGS AGAINST SYMBOL NAMES and has no space for a
              // path. The contract permits either ("the part's file or its module symbol"); the symbol is
              // the only one that can bind. `edgeTarget` is the SAME value the dedup key above now
              // reads, so the guard and the row cannot describe two different targets again (M65).
              target: edgeTarget,
              type: isQuotedPart ? ASTEngine.RelationshipType.PartOf : ASTEngine.RelationshipType.Imports,
              confidence: 1.0,
              // , the C lane's rule: the include directive is the
              // source construct and its WRITTEN NAME is the path token — take
              // that node's line, not the directive's (a multi-line include puts
              // the path last).
              line_number: this.nodeLine(pathNode ?? node),
              metadata: {
                relationshipType: isQuotedPart ? "part_of_directive" : "include_dependency",
                isSystem,
                isSystemInclude: isSystem,
                // A part is NOT an import: the contract keeps `imports` and `part_of` DISTINCT, and
                // a quoted include that also claimed `isImport` would be the second fact that can
                // differ from the first.
                isImport: !isQuotedPart,
                isIncludeDependency: true,
                // THE PROJECT-FILE CLAIM APPLIES TO BOTH FORMS: an angle include can name a project
                // header (`<inc/foo.h>` through an `-I` root) exactly as a quoted one can name a
                // system header. It was first written in the quoted-only spread, which is why the
                // measured stride showed the claim on `part_of` and never on `imports` — the probe
                // (`/tmp/incclaim.ts`, a two-include file with a project root) is what caught it.
                ...(includeClaim !== null ? { importProjectFile: [includeClaim] } : {}),
                // THE MANDATORY PART ROLE (src/ast/types.ts:148-160). "part" is the directive that
                // NAMES a part (`part 'x.dart'` / `#include "x.h"`); "library" is the directive that
                // names the library a part belongs to (`part of 'y.dart'`). C++ has only the first
                // written form: the including unit names its fragments, never the reverse.
                ...(isQuotedPart
                  ? {
                      partRole: "part",
                      partFile: true,
                      isQuotedInclude: true,
                      // THE PATH IS EVIDENCE, THE STEM IS THE TARGET. Keeping both is what makes the
                      // difference between them checkable rather than a reader's inference.
                      // THE CONFIRMED FILE WINS OVER THE FIRST CANDIDATE. `cppPartTargetPath` joins the
                      // includer's directory onto the written spelling, which is what a compiler tries
                      // FIRST — but for `#include "inc/present.hpp"` written root-relatively that names
                      // `src/inc/present.hpp`, a file that does not exist, while the claim has already
                      // confirmed `inc/present.hpp`. Evidence that names a path nobody can open is the
                      // defect this lane convicts elsewhere, so the claim's path is used when there is one.
                      partPath: includeClaim ?? cppPartTargetPath(filePath, includePath),
                      partSymbol: cppPartSymbol(includePath),
                      // DEEP REVIEW F2: THE FILE THE PART NAMES, AS A CLAIM THE PROJECT VERIFIES.
                      // The target is a module STEM (`Service`), and the arbiter's declaration key
                      // space has no entry for a file, so 1,047 of 1,223 measured part_of rows named a
                      // file that IS in the population and still read unresolved. `importProjectFile`
                      // is the one channel built for exactly this: the claim names a project-relative
                      // path and the arbiter CONFIRMS it against the run's admitted file list — and
                      // `fileClaimForTarget` returns null unless the file is on disk, so an absent
                      // header cannot refute the lane.
                    }
                  : {}),
                // THE SPECIFIER IS KEPT BESIDE THE PATH: the path is what might resolve, the
                // specifier is what was WRITTEN, and only one of them is evidence.
                specifier: includePath,
                module: includePath,
                fileLevel: true,
              },
            })
          }
        }

        const lowerText = text.toLowerCase()
        if (stringIncludes(lowerText, "memory") || stringIncludes(lowerText, "unique_ptr") || stringIncludes(lowerText, "shared_ptr")) {
          patterns["RAII"] = true
          patterns["Smart Pointers"] = true
        }
        if (
          stringIncludes(lowerText, "qt") ||
          stringIncludes(lowerText, "qobject") ||
          stringIncludes(lowerText, "qstring") ||
          stringIncludes(lowerText, "qwidget")
        )
          frameworks["Qt"] = true
        if (stringIncludes(lowerText, "iostream") || stringIncludes(lowerText, "vector") || stringIncludes(lowerText, "algorithm"))
          frameworks["stl"] = true
        if (stringIncludes(lowerText, "windows.h")) frameworks["win32"] = true
      }

      if (type === "auto") patterns["auto"] = true
      if (type === "lambda_expression") patterns["lambda"] = true

      // 5. Deep Tree Walk Fix: Only check direct children for constexpr
      if (this.hasDirectModifier(node, "constexpr")) patterns["constexpr"] = true

      if (type === "access_specifier") {
        if (parentContext) {
          const t = node.text.replace(":", "").trim()
          if (t === "public" || t === "private" || t === "protected") {
            parentContext.visibility = t as any
          }
        }
      }

      if (type === "namespace_definition") {
        const name = this.childText(node, "namespace_identifier") || CPP_ANONYMOUS
        // D1: a namespace is named by an identifier; a keyword spelling is
        // recovery.
        //
        // ONTOLOGY/D21: an UNNAMED namespace publishes NOTHING. `namespace { … }`
        // is a real and very common C++ construct — it is how a TU gets internal
        // linkage — and C++ gives it no name to publish. The old code published
        // the literal string `anonymous`, which is not a name any C++ program
        // contains, and the corpus then measured what that costs:
        //
        //   92 `namespace` symbols named `anonymous` over 65 files, and
        //   1,073 relationship rows (882 `calls`, 191 `uses`) whose SOURCE
        //   endpoint is that string.
        //
        // Every one of those rows is an edge out of a name that 92 DIFFERENT
        // scopes share, so `bb_graph` on `anonymous` merges unrelated scopes and
        // `bb_impact` cannot tell which one broke. That is the R7
        // placeholder-literal endpoint the ontology workstream's definition of
        // done forbids, arriving through the SOURCE side as well as the target
        // side.
        //
        // Declining the symbol is also the C++-correct owner, not a consolation:
        // an unnamed namespace has an implicit using-directive in its enclosing
        // scope ([namespace.unnamed]), so its members ARE found by unqualified
        // lookup there. The members are walked with the ENCLOSING context, which
        // is where the language says they live.
        if (name === CPP_ANONYMOUS || !isCppSpelledName(name)) {
          newContext = parentContext
          for (let i = node.namedChildCount - 1; i >= 0; i--) {
            const child = node.namedChild(i)
            if (child) stack.push({ node: child, parentContext: newContext })
          }
          continue
        }
        symbols.push({
          name,
          kind: ASTEngine.SymbolKind.Namespace,
          range: this.nodeToRange(node),
          visibility: "public",
          metadata: { isCppNamespace: true, fullName: this.buildFullName(scopeStack, name) },
        })
        newContext = {
          node,
          name,
          kind: ASTEngine.SymbolKind.Namespace,
          visibility: "public",
          isTemplate: false,
          isAbstract: false,
          friends: [],
        }
        scopeStack.push(newContext)
        pushedScope = true
      } else if (type === "class_specifier" || type === "struct_specifier" || type === "union_specifier") {
        // Forward declaration (`class X;`) — no body: NOT a symbol, no scope
        // push (matches the C negative contract: forward decls produce no
        // symbol). Only the type identifier lives inside, so walk children
        // (harmless) and continue.
        let bodyNode = this.findChild(node, "field_declaration_list")
        if (!bodyNode) {
          // D15: this specifier has no body, but it may still BE a class whose head
          // carries a macro — `class GTEST_API_ Widget { … };`, which the grammar
          // recovers as a `function_definition` with the MACRO as the specifier's name
          // field and the real name as a bare sibling. Declining it here is what lost 32
          // classes outright, and it left their members' `contains` edges owned by a
          // same-named CONSTRUCTOR. The body and the name both come off the parent.
          const decorated = macroDecoratedClassDecl(node)
          if (decorated) {
            // D16 (ONTOLOGY `contains`): this symbol used to be published with
            // `scope: "global"` and NO `ownerName`, which is not a cosmetic
            // difference. `parallel-indexer.ts` reads the owner as
            // `symbol.ownerName || symbol.scope`, so a nested decorated class
            // stored with ownerName undefined resolved its owner to the literal
            // string "global", found no such symbol, and persisted it with
            // `owner_symbol_id = NULL` — the containment fact was gone from the
            // store, and the post-loop `contains` post-pass (which reads the
            // same `ownerName || scope`) emitted `contains global -> X`, an edge
            // shape this lane's own ontology table says never occurs. Measured on
            // the two pinned C++ corpora: 10 decorated classes published with no
            // owner, one of them (`struct BENCHMARK_EXPORT Run` nested inside
            // `class BENCHMARK_EXPORT BenchmarkReporter`) a class that HAS a
            // real owner and lost it.
            const ownerName = parentContext?.name
            // D18: the bases an inheritance clause on the decorated head carried.
            // Read through `extendsTargetName`, the SAME helper the ordinary
            // `base_class_clause` branch and the override resolver use, so the D2
            // self-base refusal and the template-argument strip cannot disagree
            // across the two shapes. Without this the clause is simply absent —
            // measured as 3 sites over 128 files where the grammar put
            // `Name : access Base` in an ERROR node and the analyzer published no
            // `extends` edge and no `classBases` entry, which is also why
            // `overrides` fired ZERO times on this corpus despite 77 WRITTEN
            // `override` specifiers in 26 files.
            const decorBases: string[] = []
            for (const b of decorated.bases) {
              const target = extendsTargetName(b.text, decorated.name)
              if (!target) continue
              decorBases.push(target)
              relationships.push({
                source: decorated.name,
                target,
                type: ASTEngine.RelationshipType.Extends,
                confidence: 1.0,
                line_number: this.nameLine(b),
                metadata: { nodeType: b.type, macroDecoratedHead: true, ...indexBaseFacts(target) },
              })
            }
            classBases.set(decorated.name, decorBases)
            // ONTOLOGY `exports`: a macro in the class head that is an export
            // marker. See `cppExportMarker` for why the marker cannot be decided
            // by "some all-caps macro".
            const decorMacro = node.childForFieldName?.("name")?.text?.trim() ?? ""
            if (decorMacro && cppExportMarker(decorMacro)) {
              const ek = `exports::${decorated.name}::${decorMacro}`
              if (!exportsSeen.has(ek)) {
                exportsSeen.add(ek)
                relationships.push({
                  source: decorated.name,
                  target: decorMacro,
                  type: ASTEngine.RelationshipType.Exports,
                  confidence: 1.0,
                  line_number: this.nodeLine(node),
                  metadata: { relationshipType: "module_export", exportMacro: decorMacro, reasonCode: "export-marker-in-specifier" },
                })
              }
            }
            // The bare sibling is the NAME, not a declarator: descending into it would
            // mint a function symbol for the class's own name.
            //
            // ONTOLOGY/D23, second half: this scope carried no `symbolRef`, so the
            // `isExit` handler that copies `isAbstract` onto the class SYMBOL could
            // not fire for a macro-decorated head — and those are precisely the
            // abstract bases the corpus inherits most: `BenchmarkReporter` (9 of the
            // 42 `extends` edges), `ConsoleReporter`, `JSONReporter`, `BenchmarkName`.
            // The exit record is pushed BEFORE the body so the LIFO pops the body
            // first and the flag lands after the members have been walked; the
            // shared exit push at the end of the loop is unreachable from here
            // because this branch `continue`s.
            const decoratedSym: ASTEngine.UniversalSymbol = {
              name: decorated.name,
              kind: ASTEngine.SymbolKind.Class,
              range: {
                startLine: node.startPosition.row + 1,
                startColumn: node.startPosition.column + 1,
                endLine: decorated.body.endPosition.row + 1,
                endColumn: decorated.body.endPosition.column + 1,
                startIndex: node.startIndex,
                endIndex: decorated.body.endIndex,
              },
              ...(ownerName ? { ownerName, ownerKind: parentContext?.kind } : { scope: "global" }),
              visibility: parentContext?.visibility || "public",
              metadata: {
                isCppClass: true,
                isTemplate: false,
                nameLine: this.nodeLine(decorated.nameNode),
                macroDecoratedHead: node.childForFieldName?.("name")?.text?.trim() ?? "",
                baseClasses: decorated.bases.map((b) => extendsTargetName(b.text, decorated.name)).filter((x): x is string => !!x),
              },
            }
            symbols.push(decoratedSym)
            newContext = {
              node: decorated.owner,
              name: decorated.name,
              kind: ASTEngine.SymbolKind.Class,
              visibility: "public",
              isTemplate: false,
              isAbstract: false,
              friends: [],
              symbolRef: decoratedSym,
              locals: new Set<string>(),
            } as any
            pushedScope = true
            stack.push({ node: decorated.owner, parentContext: newContext, isExit: true })
            stack.push({ node: decorated.body, parentContext: newContext })
            continue
          }
          newContext = parentContext
          for (let i = node.namedChildCount - 1; i >= 0; i--) {
            const child = node.child(i)
            if (child) stack.push({ node: child, parentContext: newContext })
          }
          continue
        }
        // CPPD1 (M37.9 probe, fmt corpus): partial/explicit class template
        // SPECIALIZATION (`template <typename T> class Box<T*>`, `template <>
        // class Box<int>`) carries its name in a template_type child
        // (`Box<T*>`), not a bare type_identifier — so every specialization
        // fabricated a bogus `anonymous` class symbol (255 across fmt). The
        // base name of the template_type IS the class (a specialization is
        // the same class Box, not a new anonymous type).
        const name =
          this.childText(node, "type_identifier") ||
          // D7 arm A: a `class`/`struct` may have a QUALIFIED name (an explicit
          // specialization, `template <> struct fmt::formatter<T> : formatter<U>
          // { … }`), which the direct-child `type_identifier` scan cannot see, so
          // the class published as `anonymous` — the no-name sentinel. The rule
          // is CPPD1's leaf, read off the grammar's `name` field.
          specifierDeclaredName(node) ||
          (() => {
            const tt = this.findChild(node, "template_type")
            if (tt) {
              const tn =
                tt.childForFieldName?.("name") ||
                this.findChild(tt, "type_identifier") ||
                this.findChild(tt, "qualified_identifier")
              if (tn?.text) return tn.text
              const lt = tt.text.indexOf("<")
              return lt > 0 ? tt.text.slice(0, lt).trim() : null
            }
            return null
          })() ||
          CPP_ANONYMOUS
        const kind = ASTEngine.SymbolKind.Class
        const defaultVis = type === "class_specifier" ? "private" : "public"

        // ONTOLOGY/D21, the class half: an ANONYMOUS union or struct is a real
        // C++ construct — `union { void (*xLegacy)(void*,const char*); int (*xV2)(u32,void*,void*,void*); } trace;`
        // — and it has no name. The old fallback published the literal
        // `anonymous` for all of them.
        //
        // PROBED IN BOTH DIRECTIONS before the rule was written, because
        // "declined" and "lost" look identical on a symbol count. Over the two
        // pinned corpora, every one of the 41 non-namespace `anonymous` symbols
        // sits on a line whose text after the `class`/`struct`/`union` keyword
        // carries NO identifier at all (39 anonymous unions/structs in
        // `sqlite/src/sqliteInt.h`, 2 anonymous enums) — 0 carry a name that
        // failed to resolve, so nothing real is deleted. And the members are not
        // lost either: an anonymous union's members are members of the ENCLOSING
        // class by definition ([class.union.anon]), so `contains` now reads
        // `Table -> addColOffset` where it read `anonymous -> addColOffset`, and
        // the first resolves to a real symbol.
        if (name === CPP_ANONYMOUS) {
          newContext = parentContext
          for (let i = node.namedChildCount - 1; i >= 0; i--) {
            const child = node.namedChild(i)
            if (child) stack.push({ node: child, parentContext: newContext })
          }
          continue
        }

        // D1: a class/struct/union is named by an identifier, and the name is
        // the anchor for every `contains`, `extends` and `overrides` edge that
        // follows. A keyword spelling is recovery, and a class published under
        // one would anchor a whole subgraph on a name nothing can resolve — so
        // the scope is not entered either (entering it would attribute the
        // members to a class that was never declared).
        if (!isCppSpelledName(name)) {
          newContext = parentContext
          for (let i = node.namedChildCount - 1; i >= 0; i--) {
            const child = node.namedChild(i)
            if (child) stack.push({ node: child, parentContext: newContext })
          }
          continue
        }

        const isTemplate = node.parent?.type === "template_declaration"

        newContext = { node, name, kind, visibility: defaultVis, isTemplate, isAbstract: false, friends: [] }
        scopeStack.push(newContext)
        pushedScope = true

        const baseClasses: string[] = []
        /**
         * M14 ONTOLOGY (this round): `implements`.
         *
         * The previous ruling — "C++ has no separate interface construct:
         * interface satisfaction IS inheritance, and inheritance is emitted as
         * `extends`" — was PROSE, and the ontology gate exists because prose
         * lost this argument once already. It is also wrong about the language,
         * and the corpus says so with a number: the construct IS spelled, in the
         * base clause itself, by `virtual void f() = 0;`. A base with at least
         * one pure virtual member IS C++'s interface (C.120, "prefer using
         * abstract interfaces as NVI"), and `struct Derived : public IFace` is
         * the one spelling that says "implements this contract".
         *
         * What makes it derivable rather than invented is that `implements` adds
         * information `extends` does not: WHICH base is a contract and which
         * carries state. Both edges are emitted for such a base, deliberately,
         * because they are two facts — the family contract that forbids a
         * duplicate row is about one fact stated twice (containment, an include
         * dependency), not about one pair carrying two labels.
         *
         * The rule is applied at EMISSION time, not at read time, for a reason
         * that is a correctness requirement rather than a style choice: whether a
         * base is a contract depends on whether a pure virtual is declared in its
         * BODY, which for a base declared LATER in the file, or in another file,
         * is not known when the derived class is walked. So the registry is
         * filled first (every class-scope `= 0` member, at its own node) and the
         * `implements` edges are emitted after the walk, from the same
         * `classBases` registry `overrides` uses. A base the analyzer never saw
         * declared simply produces no `implements` edge, which is the honest
         * per-file answer rather than a guess.
         *
         * Measured population over the corpus: 127 pure-virtual members in 26
         * files, 28 classes that declare at least one, 171 (derived → contract)
         * pairs.
         */
        const baseClause = this.findChild(node, "base_class_clause")
        if (baseClause) {
          // Pinned-wasm shape: base_class_clause children are FLAT
          // (access_specifier / type_identifier / template_type). The old
          // 'base_class' wrapper branches were dead literals (grammar audit).
          for (let i = 0; i < baseClause.namedChildCount; i++) {
            const bc = baseClause.namedChild(i)
            if (!bc || bc.type === "access_specifier") continue
            const typeNode =
              this.findChild(bc, "type_identifier") ||
              this.findChild(bc, "qualified_identifier") ||
              this.findChild(bc, "template_type") ||
              bc
            // CPPD4 (M37.9 fmt probe, base.h is_std_string_like): the extends
            // EDGE target must be the BASE CLASS NAME — leaf segment, template
            // ARGUMENTS stripped. Simple bases already parse to a bare
            // type_identifier (native_formatter), but a QUALIFIED templated
            // base (`detail::is_convertible<decltype(...)>`) fell through to
            // the whole template_type text, fabricating extends edges whose
            // target is the full argument list. Template args are ARGUMENTS,
            // never the inherited base (family contract, mirror of the
            // JS/TS/Dart heritage rule). The registry below applies exactly this
            // clean — the edge and the registry read the same leaf, from one
            // helper, so they cannot disagree (D2, D6).
            //
            // D2: a base whose cleaned leaf equals this class's own name is
            // refused outright — `priority_tag : priority_tag<N-1>` and
            // `char_traits : std::char_traits<T>` both cleaned to themselves,
            // and publishing them asserted that a class inherits from itself.
            const target = extendsTargetName(typeNode.text, name)
            if (target) {
              baseClasses.push(target)
              relationships.push({
                source: name,
                target,
                type: ASTEngine.RelationshipType.Extends,
                confidence: 1.0,
                // a type expression's start is not always the
                // line of the names inside it (a specifier starts at its
                // KEYWORD) — `nameLine` prefers the grammar's `name` field.
                line_number: this.nameLine(typeNode),
                metadata: { nodeType: typeNode.type, ...indexBaseFacts(target) },
              })
              // The `implements` candidate is recorded HERE, with the line the
              // base name is written on, and adjudicated after the walk once
              // the pure-virtual registry is complete. Recording it here rather
              // than emitting it here is the whole of the rule's correctness:
              // see the registry's own comment.
              pendingImplements.push({ derived: name, base: target, line: this.nameLine(typeNode) ?? 1 })
            }
          }
          // Registry key = the SAME leaf the edge names (template args stripped,
          // last qualifier segment) - methods register under the declared class
          // name, so a raw 'numpunct<Char>' key never matched the 'numpunct'
          // registry. D2: a refused self-base is not in `baseClasses` and so
          // cannot seed an override chain either.
          classBases.set(name, [...baseClasses])
        }

        const sym: ASTEngine.UniversalSymbol = {
          name,
          kind: ASTEngine.SymbolKind.Class,
          range: this.nodeToRange(node),
          visibility: parentContext?.visibility || "public",
          ownerName: parentContext?.name,
          ownerKind: parentContext?.kind,
          metadata: {
            isCppClass: true,
            isTemplate,
            baseClasses,
            // #921: the class NAME's own line (`template <…>` puts it below).
            nameLine: this.nameLine(node),
          },
        }
        symbols.push(sym)
        newContext.symbolRef = sym
        // `exports`: `class __declspec(dllexport) Foo { … };` and
        // `struct __attribute__((visibility("default"))) Bar { … };` export the
        // class name itself. Recorded on the same list as functions so the post-
        // loop dedupes across both declaration forms.
        {
          const spelling = this.exportAttributeSpelling(node)
          if (spelling) {
            pendingExports.push({
              name,
              owner: parentContext?.name ?? null,
              line: this.nameLine(node) ?? 1,
              spelling,
            })
          }
        }
      } else if (
        type === "compound_statement" && enclosingFunctionScope() === null &&
        macroDeclaredBody(node) &&
        // D8: a trailing ANNOTATION's body reaches this branch looking exactly like
        // a macro-declared heading's body, and publishing it here is what produced
        // `function GTEST_LOCK_EXCLUDED_(mutex_)` with `expandedFrom:
        // "macro-heading"` — a symbol for a macro, carrying the REAL function's
        // statements. The `function_definition` branch refuses the annotation
        // itself; this is the second half of the same suppression, because the body
        // is a SEPARATE node and arrives here on its own.
        //
        // The body's statements are still walked (the branch is only skipped, not
        // the subtree), so its reads keep a real owner instead of a macro's.
        !this.isTrailingAnnotationMacro(node.parent as Node, content)
      ) {
        // #919: the body of a macro-declared heading (see `macroDeclaredBody`).
        // Publishing the definition the heading WRITES — the heading text
        // itself, never an invented identifier (`TEST(format_test, enum)`
        // generates `format_test_enum_Test::TestBody()`, which appears nowhere
        // in the source) — is what the graph needs: it gives the body's reads a
        // real owner instead of `global`, and it is flagged in metadata so no
        // consumer can mistake it for a hand-written function. The context gate
        // on the left is the whole safety story: inside a real (or recovered)
        // function scope a call statement followed by a block is valid C++ and
        // the enclosing function already owns those reads.
        const rec = macroDeclaredBody(node)!
        const headingText = macroInvocationText(content, rec.nameNode.startIndex)
        // A heading that cannot be read (unbalanced group, a hard token before
        // the paren, the cap) is REFUSED: the block is walked as before — no
        // scope, no symbol — rather than published under a damaged name.
        if (headingText) {
          // D14: the range spans the HEADING AND THE BODY, because the body is part
          // of the function this symbol names.
          //
          // `macroDeclaredBody` steps BACK from the compound statement to find the
          // heading, so `rec.heading` is the macro invocation line alone and
          // `nodeToRange(rec.heading)` recorded a ONE-LINE range for a function whose
          // body can run to hundreds of lines. The edges were attributed correctly —
          // this symbol exists precisely so the body's reads have a real owner — but
          // the owner did not CONTAIN them.
          //
          // MEASURED across the five pinned C++ corpora (1,502 files, 212,476 edges):
          // **1,053 macro-heading symbols and 38,899 edges** whose owner's recorded
          // range excludes the edge's own line — 99.9% of every out-of-range owner in
          // the corpus, the other 39 being 33 template functions and 6 namespaces. The
          // attribute is the same failure the 1 MiB parse cap was: nothing is wrong
          // and nothing is missing, so a consumer that finds symbols BY RANGE simply
          // cannot see them. `fmt/test/printf-test.cc:553` owns edges at 554, 556, …
          // through a symbol whose range is `553-553`.
          //
          // Fixing the OWNER here would have been wrong: the owner is right and D13
          // is the case where it is not. This is the other half — the owner is right
          // and its extent is wrong.
          const headingRange = this.nodeToRange(rec.heading)
          // THE SYMBOL'S NAME IS AN IDENTIFIER (see `macroHeadingIdentifier`); the full written
          // heading rides as evidence in `headingText`.
          const headingName = macroHeadingIdentifier(rec, headingText)
          // W1: `endPosition.row + 1` is one past the last line when the node ends at the START
          // of the row after its final token — which is exactly what a whole-document node does in
          // a file whose last line is terminated. A symbol ending at the start of line L does not
          // occupy L, so the end is clamped by one. Measured: every such file stored its `module`
          // symbol as `1-<line_count + 1>`, breaking the invariant `line_end <= file.line_count`.
          const endRow = node.endPosition.row + 1
          const endsAtLineStart = node.endPosition.column === 0 && endRow > 1
          const endLine = endsAtLineStart ? endRow - 1 : endRow
          const sym: ASTEngine.UniversalSymbol = {
            name: headingName,
            kind: ASTEngine.SymbolKind.Function,
            range: {
              ...headingRange,
              endLine,
              endColumn: node.endPosition.column + 1,
              endIndex: node.endIndex,
            },
            visibility: "public",
            metadata: {
              isCppFunction: false,
              expandedFrom: "macro-heading",
              macroName: rec.macroName,
              headingText,
            },
          }
          symbols.push(sym)
          newContext = {
            node,
            name: headingName,
            kind: ASTEngine.SymbolKind.Function,
            visibility: "public",
            isTemplate: false,
            isAbstract: false,
            friends: [],
            symbolRef: sym,
            locals: new Set<string>(),
          }
          scopeStack.push(newContext)
          pushedScope = true
        }
      } else if (type === "enum_specifier") {
        const enumNameNode = node.childForFieldName("name") || this.findChild(node, "type_identifier")
        // D7 arm B: the attribute displaced the name out of the enum and into
        // the enclosing declaration, so the `name` field holds `fmt::as_identifiers`
        // and the `type_identifier` scan finds nothing -> `anonymous`. The real
        // name is legible in the declaration; an enum has no qualified name in C++,
        // so a qualified path in this slot is never a name (see
        // `attributeDisplacedEnumName` for the full shape and the narrowness).
        const displaced = attributeDisplacedEnumName(node)
        const name = displaced || this.childText(node, "type_identifier") || specifierDeclaredName(node) || CPP_ANONYMOUS
        // D1: an enum is named by an identifier; a keyword spelling is recovery.
        // The scope is not entered either, for the reason the class branch gives.
        // ONTOLOGY/D21: an UNNAMED enum (`enum { A, B };` inside a class) is the
        // same case as an anonymous union — C++ writes no name, so none is
        // published. Measured: 2 sites over the two pinned corpora.
        if (name === CPP_ANONYMOUS || !isCppSpelledName(name)) {
          newContext = parentContext
          for (let i = node.namedChildCount - 1; i >= 0; i--) {
            const child = node.namedChild(i)
            if (child) stack.push({ node: child, parentContext: newContext })
          }
          continue
        }
        let isEnumClass = false
        for (let i = 0; i < node.childCount; i++) {
          const child = node.child(i)
          if (child && (child.text === "class" || child.text === "struct")) {
            isEnumClass = true
            break
          }
        }

        symbols.push({
          name,
          kind: ASTEngine.SymbolKind.Enum,
          range: this.nodeToRange(node),
          visibility: parentContext?.visibility || "public",
          ownerName: parentContext?.name,
          ownerKind: parentContext?.kind,
          metadata: { isCppEnum: true, isEnumClass, isScopedEnum: isEnumClass, nameLine: this.nodeLine(enumNameNode) },
        })
        newContext = {
          node,
          name,
          kind: ASTEngine.SymbolKind.Enum,
          visibility: "public",
          isTemplate: false,
          isAbstract: false,
          friends: [],
        }
        scopeStack.push(newContext)
        pushedScope = true
      } else if (type === "function_definition" || type === "field_declaration" || type === "declaration") {
        // CP2 (cpp review): friend declarations (`friend void helper();`)
        // are NOT members — the inner declaration node previously minted a
        // (private) Method symbol for someone else's function. The subtree
        // still walks (parameter names bind nothing observable), but no
        // symbol is emitted.
        //
        // D13: that rule is right for a friend DECLARATION and wrong for a friend
        // DEFINITION, which has a BODY whose reads belong to the friend and not
        // to the class. Measured on `abseil-cpp/absl/random/uniform_int_distribution.h:86`:
        //
        //   friend bool operator==(const param_type& a, const param_type& b) {
        //     return a.lo_ == b.lo_ && a.range_ == b.range_;
        //   }
        //
        // published `uses param_type -> lo_`, `-> a` and `-> b`, because no symbol
        // owns the body and the walk therefore attributed it to the enclosing class.
        // The read is real; the OWNER is wrong, and wrong in the worst direction:
        // `param_type` also has member functions named `a()` and `b()` (lines 81-82),
        // so the edge is indistinguishable from reading those. 1 unexplained row on
        // abseil, 2 more on spdlog's out-of-line constructor (`basic_file_sink-inl.h:21`,
        // owned by `global`), 3 of 22,806 analyzer edges over 1,028 files.
        //
        // The fix keeps CP2 exactly as it was for a declaration — still no symbol —
        // and only re-OWNs a definition's body, to the scope that lexically encloses
        // the CLASS rather than the class itself. A friend is not a member, so its
        // body is not the class's.
        const friendDecl = enclosingFriendDeclaration(node)
        if (friendDecl) {
          // CP2 stands for a friend DECLARATION: `friend void helper();` declares
          // someone else's function and mints no symbol.
          //
          // A friend DEFINITION is different, and leaving it unpublished was the
          // corpus's largest real loss — the free functions the source writes
          // (`operator==`, `to_json`, `from_json`, `int_to_string`) that no symbol
          // described, so every edge naming one was unresolvable. Per C++
          // [class.friend] it defines a FREE FUNCTION in the enclosing namespace,
          // reachable through ADL only, which is how nlohmann's serializers are
          // found — so it is published as a `Function` owned by the scope the walk
          // published around the class (`friendBodyOwner`), never by the class, and
          // its body's reads belong to the friend itself.
          //
          // AND ONLY A DEFINITION: the visited node's own type is the test, because
          // a definition wraps a `function_definition` and a declaration wraps a
          // `declaration` (`friend_declaration > function_definition`, verified on
          // this grammar; `template_declaration > friend_declaration >
          // function_definition` when the friend is templated). The first cut asked
          // a helper instead, and that helper climbed ANCESTORS looking for a body,
          // so in any file with a definition above it every friend declaration
          // published a symbol claiming a body it does not have.
          const friendDefines = type === "function_definition"
          const friendDetails = friendDefines ? this.getFunctionDetails(node) : null
          if (friendDetails && !friendDetails.isDestructor && !this.isMacroFunctionShape(node, friendDetails.name)) {
            const owner = friendBodyOwner(scopeStack, friendDecl)
            const fnDeclarator: Node = friendDetails.declarator
            const sym = buildFunctionSymbol(node, fnDeclarator, {
              name: friendDetails.name,
              kind: ASTEngine.SymbolKind.Function,
              visibility: parentContext?.visibility,
              // `global` (nothing published encloses the class) is the sentinel the
              // builder turns into "no owner": the friend belongs to the FILE then.
              ownerName: owner.name,
              ownerKind: owner.kind,
              metadata: {
                isCppFriendDefinition: true,
                isDestructor: false,
                isOperatorOverload: friendDetails.isOperator,
                // The friend's OWN template parameter list hangs one level higher
                // than a member's: `template_declaration > friend_declaration >
                // function_definition`, not `template_declaration >
                // function_definition`. The outer class's template is the CLASS
                // symbol's `isTemplate`, not this function's.
                isTemplate:
                  node.parent?.type === "template_declaration" ||
                  friendDecl.parent?.type === "template_declaration",
                nameLine: this.nodeLine(friendDetails.nameNode),
              },
            })
            symbols.push(sym)
            newContext = {
              node,
              name: friendDetails.name,
              kind: ASTEngine.SymbolKind.Function,
              visibility: "public",
              isTemplate: false,
              isAbstract: false,
              friends: [],
              symbolRef: sym,
              locals: new Set(declaratorParamNames(fnDeclarator)),
            }
            scopeStack.push(newContext)
            pushedScope = true
            // The branch continues past the shared exit-record push below, so record
            // the pop here (as the macro-heading branch above already warns). Without
            // it the friend stayed on `scopeStack` for the rest of the file and the
            // NEXT friend published under the previous one's name, with a fabricated
            // `contains` edge between them — both endpoints published, so only the
            // owner assert in cpp/friend-definition-published can catch it.
            stack.push({ node, parentContext: newContext, isExit: true })
          } else {
            newContext = parentContext
            if (friendDefines) {
              // A friend definition whose name or shape this analyzer must not publish
              // (a macro heading, a destructor spelling, no readable declarator): its
              // body is still re-owned to the scope the walk published, so a read
              // inside it is never attributed to the class that befriended it.
              const outer = friendBodyOwner(scopeStack, friendDecl)
              newContext = { ...parentContext!, node: outer.node, name: outer.name, kind: outer.kind }
            }
          }
          for (let i = node.namedChildCount - 1; i >= 0; i--) {
            const child = node.namedChild(i)
            if (child) stack.push({ node: child, parentContext: newContext })
          }
          continue
        }
        const funcDetails = this.getFunctionDetails(node)

        // M60.P1: the declaration's modifiers, resolved ONCE, and the metadata
        // flags are DERIVED from them.
        //
        // The four `hasDirectModifier` calls this replaces each did TWO scans (the
        // declaration's children, then `findChild(function_declarator)` and ITS
        // children) — eight scans to answer four yes/no questions that the one
        // decorator list answers exactly, in source order, as published payload.
        // `isVirtual` needed two calls for the same reason (`virtual` sits on the
        // declaration, `override` on the declarator), which is the duplication
        // this collapses: one scan of each node answers both.
        //
        // The declarator is passed in rather than re-found for the same reason
        // `declaratorParameters`/`declaredReturnType` take it, and it comes off
        // `getFunctionDetails` because that is where the declarator CHAIN is walked:
        // a direct-child lookup here returned null exactly where the chain walk
        // succeeds (a macro-decorated head, a pure virtual's `init_declarator`), so
        // the SIGNATURE payload — `parameters` — was dropped for every one of those
        // shapes while the name was read correctly. One reader, one answer.
        const fnDeclarator: Node | null = funcDetails?.declarator ?? null
        const cppDecorators = this.declarationDecorators(node, fnDeclarator)
        let isStatic = cppDecorators.includes("static")
        let isConstexpr = cppDecorators.includes("constexpr")
        let isConst = cppDecorators.includes("const")
        let isVirtual = cppDecorators.includes("virtual") || cppDecorators.includes("override")

        // D8: a TRAILING ANNOTATION is not a declaration, so it is refused HERE,
        // before `funcDetails` — and the placement is load-bearing, not tidiness.
        // `getFunctionDetails` returns null for a node with no return type, and the
        // macro-shape check below lives INSIDE `if (funcDetails)`, so an annotation
        // (which has no return type by construction) skipped it entirely and was
        // published as a real method. The first cut of this fix put the rule beside
        // the existing macro check, where it could not fire, and the fixture still
        // published `method GTEST_LOCK_EXCLUDED_`.
        if (type === "function_definition" && this.isTrailingAnnotationMacro(node, content)) {
          // Its body is empty by construction, so there is nothing to walk into a
          // scope; the children are still pushed so a nested declaration inside an
          // argument would still be seen.
          for (let i = node.namedChildCount - 1; i >= 0; i--) {
            const child = node.namedChild(i)
            if (child) stack.push({ node: child, parentContext })
          }
          continue
        }

        // A class DEFINITION is never a function's return type, so a
        // `function_definition` whose `type` field is a class/struct/union
        // specifier WITH A BODY is the recovery's invention, not a declaration.
        //
        // This is fork patch 4's side effect, and it is the half of patch 4 that
        // the analyzer has to absorb. tree-sitter-cpp's
        // `macro_prefixed_type_specifier` (fork patch 2) lets a bare macro stand
        // before a class specifier in type position, and nlohmann writes exactly
        // that:
        //
        //   NLOHMANN_BASIC_JSON_TPL_DECLARATION
        //   class basic_json { ... 2,600+ lines ... };
        //   ...
        //   basic_json(initializer_list_t init, ...) { ... }   <- a CONSTRUCTOR
        //
        // Once patch 4 (the macro access-specifier label) recovered the rest of
        // that class body, the parser could reach the constructor, and it completed
        // the shape by reading the WHOLE CLASS as the return type:
        //
        //   function_definition[26010-27617]
        //     type:       macro_prefixed_type_specifier[26010-27550]  <- the class
        //     declarator: function_declarator[27554-27556]            <- the ctor
        //     body:       compound_statement[27557-27617]
        //
        // Publishing that invents a function whose "return type" is 2,540 lines of
        // class body, and it cost the class its identity: `basic_json` stopped
        // publishing as a `class` and became a `variable`. The class is still fully
        // parsed — this drops the FUNCTION, not the class, and the children are
        // still walked so the class and its members are seen.
        // PRECEDENCE (D11 vs D15). This guard MUST run before
        // `returnTypeIsClassDefinition` below. On the macro-decorated shape the
        // grammar also populates the `type` FIELD with a `class_specifier` — the one
        // naming the MACRO — so D11 read it as an elaborated return type, descended the
        // body under the enclosing scope, and published every member a second time with
        // no owner: `constructor`+`method value` alongside `function UnitTestImpl` and
        // `function value`. D11 itself is unaffected — on a real elaborated return type
        // (`class X f() { … }`) the specifier names `X`, `macroDecoratedClassDecl`
        // declines it, and D11 still fires.

        // D15, second half: the grammar recovers `class MACRO Name { … };` as a
        // `function_definition`, and the class_specifier branch publishes the class and
        // walks its body. Without this guard the FUNCTION branch also runs and publishes
        // everything a second time — measured on the minimal repro as
        // `constructor constructor` AND `function UnitTestImpl`, `method value` AND
        // `function value`. The class branch already consumed the body, so this node has
        // nothing left to do but re-publish it.
        if (type === "function_definition" && isMacroDecoratedClassFunction(node)) {
          // DESCEND, but NOT into the body. This node is visited BEFORE its own
          // `class_specifier` child (the walk is a stack), so a bare `continue` starved
          // the specifier branch and published NOTHING — measured: `symbols: (empty)`.
          // And pushing the `compound_statement` as well walked the body TWICE, once
          // under the class context (publishing `constructor` and `method value`) and
          // once under the enclosing scope (publishing `function UnitTestImpl` and
          // `function value`) — the duplicate this guard exists to stop. So: push
          // everything EXCEPT the class body, which the specifier branch owns.
          // Skip by TYPE, not by node identity: comparing `child !== classBody`
          // re-pushed the body (measured `guardPushes: 3`, expected 2), which walked
          // every member twice — once owned by the class, once owned by nothing. On
          // this shape the `compound_statement` child of the `function_definition` IS
          // the class body; the specifier branch owns it.
          for (let i = node.namedChildCount - 1; i >= 0; i--) {
            const child = node.namedChild(i)
            if (!child || child.type === "compound_statement") continue
            stack.push({ node: child, parentContext })
          }
          continue
        }

        if (type === "function_definition" && this.returnTypeIsClassDefinition(node)) {
          // ONTOLOGY/D22, third and last site: same count/accessor mismatch. This one
          // is reachable WITHOUT ONTOLOGY/D21 — it fires whenever a function's return type is a
          // class definition (`Widget Widget::make() { … }` where the declarator chain
          // recovered a specifier), and it dropped the whole function body. Reported
          // with a measurement rather than counted as fixed silently: see the lane doc.
          for (let i = node.namedChildCount - 1; i >= 0; i--) {
            const child = node.namedChild(i)
            if (child) stack.push({ node: child, parentContext })
          }
          continue
        }

        if (funcDetails) {
          const { name: funcName, scope: explicitScope, isDestructor, isOperator, nameNode: funcNameNode } = funcDetails

          // D5: C++ HAS NO NESTED FUNCTION DEFINITION. A `function_definition`
          // whose enclosing scope is a function body cannot be a definition, so
          // what it is instead is the one thing that shape genuinely is: a LOCAL
          // VARIABLE written with direct-initialization parentheses, which is
          // ambiguous to a parser without semantics —
          //
          //   std::string contents(ReadEntireFile(flagfile));
          //   AutoHandle parent_process_handle(::OpenProcess(…));
          //   const FloatingPoint<RawType> lhs(val1), rhs(val2);
          //
          // The grammar resolves toward the function reading, so the analyzer was
          // publishing each of those variables as a FUNCTION symbol owned by the
          // enclosing function — 619 of them over 554 real C++ files, and the
          // graph's answer to "what does this function contain" was a set of
          // sibling functions.
          //
          // This is the third guard of one family, and its absence is why the
          // other two were not enough: the field/variable branch already refuses
          // to publish inside a function (`insideFunction`), and `isMacroFunctionShape`
          // already refuses an untyped heading at file scope. Neither reaches a
          // node the grammar calls a `function_definition` INSIDE a body, and
          // that is exactly where the class lives.
          //
          // The name is still BOUND as a local — a local shadows a file-scope or
          // class-scope name of the same spelling for the rest of the body, and
          // dropping that binding would fabricate a read of the outer name. No
          // symbol, no scope, and the children walk under the enclosing function
          // unchanged.
          const ownerIsFunction = ownerIsFunctionScope(parentContext)

          // ONTOLOGY `exports`, shape B: the declaration's SPECIFIER carries an export
          // marker macro (`BENCHMARK_EXPORT void Shutdown();`). Measured 102
          // `macro_prefixed_type_specifier` sites over 23 files on the two pinned C++
          // corpora, of which 65 name a marker that is an export. The edge SOURCE is
          // the DECLARED name — never the marker — so the row answers "what does
          // this translation unit publish", which is the question the `exports` type
          // exists for and the one `ExportInfo[]` cannot answer (it carries no link
          // to the declaration's owner or kind).
          //
          // Placed beside the symbol it describes rather than in a post-loop: the
          // marker is on THIS node, and a post-loop would re-derive the association
          // by name — which is how two same-named overloads in different classes end
          // up sharing one marker.
          if (funcDetails) {
            const marker = this.specifierExportMacro(node.childForFieldName?.("type") ?? null)
            if (marker && cppExportMarker(marker) && isCppSpelledName(funcName)) {
              const ek = `exports::${funcName}::${marker}`
              if (!exportsSeen.has(ek)) {
                exportsSeen.add(ek)
                relationships.push({
                  source: funcName,
                  target: marker,
                  type: ASTEngine.RelationshipType.Exports,
                  confidence: 1.0,
                  line_number: this.nodeLine(funcNameNode ?? node),
                  metadata: {
                    relationshipType: "module_export",
                    exportMacro: marker,
                    reasonCode: "export-marker-in-specifier",
                  },
                })
              }
            }
          }

          if (ownerIsFunction && !explicitScope) {
            const fnScope = enclosingFunctionScope()
            if (fnScope && isCppSpelledName(funcName)) {
              if (!fnScope.locals) fnScope.locals = new Set<string>()
              fnScope.locals.add(funcName)
            }
            newContext = parentContext
            for (let i = node.namedChildCount - 1; i >= 0; i--) {
              const child = node.namedChild(i)
              if (child) stack.push({ node: child, parentContext: newContext })
            }
            continue
          }

          // CP2: macro-function shapes (`TEST(a, b) {...}`) declare no real
          // function — `TEST` is not a name in the source — BUT the body is
          // real code whose locals must bind (shadowing) and whose nested
          // declarations must NOT leak as file-scope symbols. Without the
          // scope, TEST-body locals minted as file-scope Variables AND
          // shadow-suppression failed (phantom uses to same-named globals:
          // `copy`, `file`).
          //
          // #919: this is the SECOND spelling of a macro-DECLARED BODY (the
          // first is `macroDeclaredBody`, where the grammar leaves the block as
          // a sibling). Both are bodies written by a macro heading, and both
          // used to source their reads at `global`; both are now scoped and
          // published by the SAME policy — the heading text as the name,
          // flagged `expandedFrom: macro-heading` (see macroDeclaredBody's doc
          // for why naming is the product decision). The heading text here runs
          // from the node's start to the end of its parameter list, which is
          // exactly what the source writes; a shape with NO body (gmock's
          // decorator fragments) keeps the anonymous scope, because there is no
          // heading to read.
          if (!isDestructor && this.isMacroFunctionShape(node, funcName)) {
            // D8: a trailing ANNOTATION macro is not a function definition at
            // all — it decorates the definition immediately before it and
            // declares nothing, so it earns NO symbol and NO scope. Publishing
            // it made `GTEST_LOCK_EXCLUDED_` and `GTEST_EXCLUSIVE_LOCK_REQUIRED_(m)`
            // members of the class they annotate, one fabricated method per
            // annotated method, and the argument list in the second case became
            // part of the published NAME.
            //
            // A test-macro HEADING is the opposite case and is deliberately kept:
            // `TEST(Suite, Name) { …body… }` genuinely defines the function it is
            // named after, and its body holds the statements. The discriminator
            // is the body — an annotation's is empty, a heading's is not — and it
            // lives in `isMacroFunctionShape`, which is where the shape is decided.
            const annotation = this.isTrailingAnnotationMacro(node, content)
            const macroHeading = annotation ? null : this.macroHeadingText(node, content, funcName)
            let sym: ASTEngine.UniversalSymbol | null = null
            if (macroHeading) {
              sym = {
                name: macroHeading.name,
                kind: ASTEngine.SymbolKind.Function,
                range: this.nodeToRange(node),
                visibility: "public",
                metadata: {
                  isCppFunction: false,
                  expandedFrom: "macro-heading",
                  macroName: funcName,
                  headingText: macroHeading.headingText,
                },
              }
              symbols.push(sym)
            }
            newContext = {
              node,
              name: macroHeading?.name ?? "",
              kind: ASTEngine.SymbolKind.Function,
              visibility: "public",
              isTemplate: false,
              isAbstract: false,
              friends: [],
              ...(sym ? { symbolRef: sym } : {}),
              locals: new Set<string>(),
            }
            scopeStack.push(newContext)
            pushedScope = true
            // The branch continues past the shared exit-record push below,
            // so record the pop here (else the scope leaks into siblings).
            stack.push({ node, parentContext: newContext, isExit: true })
            for (let i = node.namedChildCount - 1; i >= 0; i--) {
              const child = node.namedChild(i)
              if (child) stack.push({ node: child, parentContext: newContext })
            }
            continue
          }

          // 3. Out-of-Line Method Orphan Fix: Use explicit scope if defined (e.g. MyClass::myMethod)
          const actualOwnerName = explicitScope || parentContext?.name
          const actualOwnerKind = explicitScope ? ASTEngine.SymbolKind.Class : parentContext?.kind

          const isConstructor = actualOwnerName === funcName && actualOwnerKind === ASTEngine.SymbolKind.Class

          // 2. Pure Virtual Hallucination Fix: Only check direct immediate children for '0' in a field declaration
          //
          // ONTOLOGY/D23: "direct immediate children" was the defect. A pure virtual
          // is `= 0`, and in this grammar the `0` sits in ONE OF TWO PLACES, and the
          // old rule saw only the first:
          //
          //   field_declaration [declarator=function_declarator type=primitive_type]
          //     virtual, primitive_type, function_declarator          <- `0` is a DIRECT child
          //
          //   declaration [declarator=init_declarator type=primitive_type]
          //     virtual, primitive_type,
          //       init_declarator [declarator=function_declarator value=number_literal]
          //                                                                <- ONE LEVEL DOWN
          //
          // Measured over the two pinned C++ corpora (7 pure-virtual sites in 4
          // files, counted structurally by `script/cpp-review/pure-virtual-census.ts`):
          // the old rule flagged 3 and MISSED 4 — both `= 0` shapes above occur in
          // one file each. The member SYMBOLS were published in all 7 cases (the
          // name does not depend on the `0`), which is why the miss was invisible to
          // every symbol count: what was lost is `metadata.isPureVirtual` on 4
          // symbols and `metadata.isAbstract` on the classes that own them.
          //
          // `BenchmarkReporter` is the corpus's most-inherited abstract base — 9 of
          // the 42 `extends` edges name it — and it was one of the misses, so
          // `isAbstract` did not fire on it. That flag is not decoration: it is the
          // only published statement that a C++ class is abstract, which is the
          // predicate any consumer (and any `implements` reader) must ask, and this
          // lane's own `implements` ruling is measured against it.
          //
          // `cppPureVirtualDeclaration` also REQUIRES the declarator to be a
          // `function_declarator`, which the direct-child scan did not: `virtual int
          // x = 0;` is a member with an initialiser, not a pure virtual.
          const isPureVirtual = cppPureVirtualDeclaration(node)

          if (isPureVirtual && parentContext && parentContext.name === actualOwnerName) {
            parentContext.isAbstract = true
          }

        const isTemplate = node.parent?.type === "template_declaration"

        // DESTRUCTORS ARE PUBLISHED (loss audit). The old rule — "compiler-managed
        // lifecycle members; exclude them from the declaration symbol set" — is not
        // true of the construct: a destructor is DECLARED BY THE SOURCE, it has a
        // name the source writes, a body whose reads belong to it, and it is a member
        // of its class like any other. Excluding it left every edge naming one
        // unresolvable and dropped the member from its class's `contains` edge.
        //
        // The name keeps the SOURCE spelling (`~lexer`, the `destructor_name` node),
        // the way operator overloads keep theirs. Constructors are the one normalized
        // spelling (`constructor`) because a constructor's spelling IS the class name
        // and would collide with the class symbol; a destructor's `~`-spelling
        // collides with nothing, so normalizing it would discard what the source
        // wrote.
        const kind = isConstructor
          ? ASTEngine.SymbolKind.Constructor
          : actualOwnerKind === ASTEngine.SymbolKind.Class
            ? ASTEngine.SymbolKind.Method
            : ASTEngine.SymbolKind.Function

        // Universal contract: constructors are normalized to the name "constructor"
        // (identical to the C# normalization); the class name stays in `ownerName`.
        const sym = buildFunctionSymbol(node, fnDeclarator, {
          name: isConstructor ? "constructor" : funcName,
          kind,
          // CP3 (cpp review, HC1 parity): file-scope `static` (internal linkage) is
          // private. Class-member `static` is NOT internal linkage — members keep
          // their access-specifier visibility.
          visibility: isStatic && actualOwnerKind !== ASTEngine.SymbolKind.Class
            ? "private"
            : parentContext?.visibility,
          isStatic,
          ownerName: actualOwnerName,
          ownerKind: actualOwnerKind,
          decorators: cppDecorators,
          metadata: {
            isTemplate,
            isVirtual,
            isPureVirtual,
            isConst,
            isStatic,
            isConstexpr,
            isConstructor,
            isDestructor,
            isOperatorOverload: isOperator,
            // #612 store-phase: DECLARATION vs DEFINITION. This branch is reached for
            // all three node types that can name a function, and the type itself is
            // the whole discriminator — the grammar parses a body as
            // `function_definition` and a prototype (file-scope `int f(void);`, an
            // in-class `int f();`, a field declaration) as
            // `declaration`/`field_declaration`. Without this key the only signal the
            // store had was the symbol NAME, so a cpp header prototype competed on
            // equal footing with the .cpp definition in another file and name
            // resolution could pick the prototype.
            ...(type === "function_definition" ? {} : { isDeclaration: true }),
            // #921 (M60): the line the declared NAME is written on. A wrapped return
            // type puts it below the declaration's start (`void NORETURN` then
            // `CheckFailed(const char *file, …)`), and the containment edge this
            // symbol may own has to name THAT line — the rule every other
            // relationship type already follows. Absent when the tree gives no name
            // node (the containment edge then falls back to the symbol range, which
            // is the pre-#921 behaviour).
            nameLine: this.nodeLine(funcNameNode),
          },
        })
          // Override tracking. The OLD code stored registries on `this`
          // AND gated registration on a prior base_class_clause - base-class
          // methods were never registered before Derived was walked
          // (top-down order), so the feature was DEAD in practice.
          // Now: EVERY class-scope method registers (C++ virtual dispatch
          // does not require the keywords); resolution is post-loop when
          // all classes/bases are known. Constructors never register.
          if (
            !isConstructor &&
            kind === ASTEngine.SymbolKind.Method &&
            parentContext?.kind === ASTEngine.SymbolKind.Class &&
            funcName !== parentContext.name
          ) {
            // Signature-aware registry: name -> normalized TYPE-ONLY
            // parameter signature. CPPD5 (M37.9 fmt probe, gtest.h
            // EmptyTestEventListener): parameter NAMES are not part of a C++
            // signature, and the gtest idiom of commenting an unused name out
            // (`const TestInfo& /*test_info*/`) made the old full-text
            // comparison diverge from the base declaration — every such
            // override was silently dropped (11 of Empty's 15 overrides).
            // Comment-stripping is insufficient: the base has the name, the
            // child has none. Compare only each parameter's TYPE (the text
            // before its declarator), so names, comments, and whitespace
            // never affect virtual-dispatch matching — while DIFFERENT
            // parameter TYPES still correctly hide (the override-signature-
            // aware fixture contract).
            const decl2 = this.functionDeclaratorOf(node)
            const paramsNode = decl2?.childForFieldName("parameters") ?? null
            const normParams = buildParamSig(paramsNode)
            const sigs = classVirtuals.get(parentContext.name) ?? new Map()
            // CPPD11 (deep review 2026-09-05): overloaded virtuals — a base
            // declaring BOTH `virtual void f(int)` and `virtual void f(double)`
            // only ever matched the LAST-registered signature, so the other
            // overload's override was silently dropped (probe: Derived
            // overriding f(int) AND f(double) emitted one edge). Registry is
            // now per-name signature LIST.
            const prev = sigs.get(funcName) ?? []
            if (!prev.includes(normParams)) sigs.set(funcName, [...prev, normParams])
            else sigs.set(funcName, prev)
            classVirtuals.set(parentContext.name, sigs)
            // M14 ONTOLOGY (this round): a PURE VIRTUAL — `virtual void f() = 0;`
            // — is what makes a class an interface, so it is recorded on the
            // declaring class for `implements`. There is NO `pure_specifier` node
            // on the pinned grammar (measured: `grammar.js` defines no such rule
            // and the wasm produces none across 182 node types), so the marker is
            // structural — an unnamed `=` child of the declaration whose next
            // sibling is a `number_literal` reading `0`. That is the only shape
            // tree-sitter-cpp gives a pure-specifier, and reading it as "the
            // declarator chain plus a zero initializer" would be a fabrication:
            // `void f() = 0` is not a default argument, and a member initializer
            // list `= { 0 }` is a different node entirely.
            if (this.isPureVirtualDeclaration(node)) {
              const pure = classPureVirtuals.get(parentContext.name) ?? new Set<string>()
              pure.add(funcName)
              classPureVirtuals.set(parentContext.name, pure)
            }
            // M14 ONTOLOGY (this round): the `override`/`final` keyword is the
            // AUTHOR'S ASSERTION that this method overrides a base virtual — the
            // strongest evidence C++ offers, and it was being read for `decorators`
            // only. Carried into the record so the resolver can (a) promote a
            // signature match from a 0.9 guess to a 1.0 fact and (b) accept a
            // cross-file base from `AnalyzeContext.overrideCompanion`, which a
            // signature cannot be checked against (the companion carries NAMES).
            const overrideKeyword = this.functionOverrideSpecifier(node)
            if ((classBases.get(parentContext.name)?.length ?? 0) > 0) {
              pendingOverrides.push({
                cls: parentContext.name,
                method: funcName,
                params: normParams,
                line: this.nodeLine(node),
                ...(overrideKeyword ? { keyword: overrideKeyword } : {}),
              })
            }
          }

          // `exports`: a declaration carrying `__declspec(dllexport)` or
          // `__attribute__((visibility("default")))` exports its name from this
          // translation unit. Recorded here, emitted after the walk, one edge per
          // name. The owner is included in the TARGET so an exported member is not
          // confused with a same-named file-scope entity — the same
          // `Owner.member` endpoint convention `overrides` already uses.
          {
            const spelling = this.exportAttributeSpelling(node)
            if (spelling) {
              const owner = parentContext && parentContext.kind !== ASTEngine.SymbolKind.Function ? parentContext.name : null
              pendingExports.push({
                name: funcName,
                owner,
                line: this.nodeLine(funcNameNode ?? node) ?? 1,
                spelling,
              })
            }
          }

          symbols.push(sym)

          if (type === "function_definition") {
            newContext = {
              node,
              // CPPD9 (deep review 2026-09-05): the scope NAME must match the
              // emitted symbol name. Constructors were pushed as the raw
              // class name (`Engine`) while their symbol was normalized to
              // "constructor" — so ctor-body calls emitted source=Engine (the
              // Class symbol) instead of the Constructor symbol, and the
              // qualified_calls payload never reached the constructor. The
              // family contract (groovy/java/csharp) scopes ctors under the
              // normalized "constructor" name, which is why the scope takes the
              // name off the SYMBOL rather than keeping a second copy of it.
              name: sym.name,
              kind,
              visibility: "public",
              isTemplate: false,
              isAbstract: false,
              friends: [],
              symbolRef: sym,
              // CP5: out-of-line class scope for member resolution.
              classScope: explicitScope,
              // CP1: parameters bind at function entry (flow-sensitive
              // shadowing like the C family — reads before any local
              // binding still resolve outward).
              locals: new Set(declaratorParamNames(this.findChild(node, "function_declarator"))),
            }
            scopeStack.push(newContext)
            pushedScope = true
          }
        } else if (type === "field_declaration" || type === "declaration") {
          const decls = this.findAllChildren(node, "init_declarator")
          if (decls.length === 0) {
            // A declaration with NO initializer still declares when its declarator
            // is wrapped — a member `UserRepository *repository_;`, a file-scope
            // `char **environ;`, an array `int a[4];`. The old test looked ONE level
            // into pointer/reference wrappers, so `**p` and arrays published no
            // symbol at all (nlohmann-json full extent: zero symbols named
            // `environ` for `extern "C" char **environ;`).
            if (declaredValueName(node)) decls.push(node)
          }

          for (let idx = 0; idx < decls.length; idx++) {
            const d = decls[idx];
            // CPPD12: the name comes off the declarator chain, never off the
            // initializer (see declaredNameNode).
            //
            // D4: and when the grammar's own recovery displaced that chain's
            // terminal, the name is in the ERROR beside it and it WINS — the
            // declarator field is then holding the source's TYPE, which is not
            // a name at all. Measured on nlohmann's
            // `primitive_iterator.hpp:38`, where a macro access-specifier label
            // (`JSON_PRIVATE_UNLESS_TESTED:`) drove the grammar into recovery:
            // the analyzer published a `property difference_type` — a name that
            // is a type, colliding with the real alias of that name in the same
            // class — and the declaration that exists, `m_it`, was not in the
            // graph at all. Order matters: the chain read is not null here (a
            // type name is a legal identifier spelling), so the recovery has to
            // be consulted FIRST, not as a fallback.
            const idNode =
              recoveredDeclaredName(d) ??
              (d.type === "init_declarator" ? declaredNameNode(d) : declaredValueName(d))
            const name = idNode ? idNode.text : ""
            // D7 arm B: this declarator can BE the enum's displaced name rather
            // than a variable. `enum class [[=fmt::as_identifiers]] color { … }`
            // parses as a declaration whose `init_declarator` is `color { … }`, so
            // publishing the declarator gave `fmt/test/enum-test.cc:24` BOTH
            // `variable "color"` and `enum "anonymous"` for one enum. The
            // evidence is the same one `attributeDisplacedEnumName` reads: the
            // declarator's `type` field is an `enum_specifier` whose own `name`
            // field holds a qualified path, which no enum name in C++ can. When
            // it is present the name belongs to the ENUM and no variable is
            // published for it.
            const isDisplacedEnumName = (() => {
              // `d` is the `init_declarator`, so the `type` field lives on its
              // parent DECLARATION — reading it off `d` finds nothing and the
              // guard silently never fires (which is what the first cut did).
              const holder: Node | null = d.type === "init_declarator" ? d.parent ?? null : d
              const tf: Node | null = holder?.childForFieldName?.("type") ?? null
              if (!tf || tf.type !== "enum_specifier") return false
              return attributeDisplacedEnumName(tf) === name
            })()
            // Function-local declarations are execution artifacts, not
            // declaration sites — only class-scope fields and file-scope
            // variables become symbols.
            const insideFunction =
              parentContext &&
              (parentContext.kind === ASTEngine.SymbolKind.Function ||
                parentContext.kind === ASTEngine.SymbolKind.Method ||
                parentContext.kind === ASTEngine.SymbolKind.Constructor)
            // CP1: ...but they DO bind locals (shadowing suppression for
            // later reads in walk order — C CGD7 contract; the RHS
            // initializer is never a binding).
            if (name && insideFunction) {
              const fnScope = enclosingFunctionScope()
              if (fnScope) {
                if (!fnScope.locals) fnScope.locals = new Set<string>()
                fnScope.locals.add(name)
              }
            }
            if (name && !isDisplacedEnumName && !stringIncludes(name, "(") && !insideFunction && !this.isBareMacroDeclaration(node, name)) {
              // File-scope static (internal linkage) → private, matching the
              // C family contract; class-scope members keep the
              // access-specifier visibility.
              const visStatic =
                isStatic && parentContext?.kind !== ASTEngine.SymbolKind.Class ? "private" : undefined
              // M60.P1 `decorators`, the field/variable half — same extraction as
              // the function branch, and passed the declarator for the same reason:
              // a member declared only inside a class (`int sum() const;`) is a
              // `field_declaration` whose `const` and `override` sit on its
              // `function_declarator`, so a declaration-only scan would leave
              // those empty exactly as it did in the function branch.
              const declDecorators = this.declarationDecorators(node, this.findChild(node, "function_declarator"))
              symbols.push({
                name,
                kind: isConstexpr
                  ? ASTEngine.SymbolKind.Constant
                  : parentContext?.kind === ASTEngine.SymbolKind.Class
                    ? ASTEngine.SymbolKind.Property
                    : ASTEngine.SymbolKind.Variable,
                range: this.nodeToRange(d),
                visibility: visStatic || parentContext?.visibility || "public",
                isStatic,
                ownerName: parentContext?.name,
                ownerKind: parentContext?.kind,
                ...(declDecorators.length > 0 ? { decorators: declDecorators } : {}),
                metadata: {
                  isConstexpr,
                  isStatic,
                  isConst,
                  // #921: the declared NAME's own line — `struct { … } options;`
                  // and a wrapped type both write it below the declaration start.
                  nameLine: this.nodeLine(idNode),
                },
              })
            }
          }
        }
      } else if (type === "enumerator") {
        const enumeratorNameNode = node.childForFieldName("name") || this.findChild(node, "identifier")
        const name = this.childText(node, "identifier")
        // D1: an enumerator declares a name, and a declared name is an
        // identifier — the same rule `declaredNameNode` applies to variables.
        if (name && isCppSpelledName(name)) {
          // CP1: function-local enumerators bind locals too (shadow
          // suppression for later reads — same walk-order discipline as
          // variable declarations).
          const fnScope = enclosingFunctionScope()
          if (fnScope && scopeStack.length > 0) {
            if (this.insideFunctionBody(node.parent)) {
              if (!fnScope.locals) fnScope.locals = new Set<string>()
              fnScope.locals.add(name)
            }
          }
          symbols.push({
            name,
            kind: ASTEngine.SymbolKind.EnumMember,
            range: this.nodeToRange(node),
            visibility: "public",
            ownerName: parentContext?.name,
            ownerKind: parentContext?.kind,
            metadata: { isCppEnumMember: true, nameLine: this.nodeLine(enumeratorNameNode) },
          })
        }
      } else if (type === "field_expression") {
        // struct.field or ptr->field → Uses relationship (family contract:
        // field access is a USES edge, never a references/uses pair). When the
        // field access is the function of a call (`obj.method()`), the
        // call_expression branch already emits the `calls` edge — skipping it
        // here avoids the redundant `uses` pair (one edge per pair).
        const field = node.childForFieldName("field")
        const obj = node.childForFieldName("argument") || node.namedChild(0)
        // CPPD3 (M37.9 fmt probe, base-test.cc): a member read on a CALL
        // TEMPORARY (`parse_arg_id("42:").res`) was dropped by the old
        // `!(obj.type === call_expression)` guard — that guard was meant to
        // skip method-call shapes, but `x().field` (read on a temporary) is a
        // genuine member READ. The correct callee discriminator is the PARENT
        // check (field_expression as the function of a call), which remains
        // below. The obj being a call says nothing about whether `.field` is
        // read or invoked.
        // CPPD2 (M37.9 fmt probe, xchar/chrono-test.cc): assignment-LHS
        // member WRITES (`tm.tm_year = 116`) emitted `uses` — only call-
        // callee positions were gated, not write designators. The family
        // contract (C CGD27, SCD1, OO member-read sweep) gates member writes:
        // the LHS of an assignment is a write, never a read-use.
        const pType = node.parent?.type
        // F6 audit: `compound_assignment_expression` is not a tree-sitter-cpp
        // type; `a += 1` parses as `assignment_expression` with a compound
        // operator token, which this condition already covers.
        const lhsAssign =
          pType === "assignment_expression" &&
          node.parent?.namedChild(0) &&
          node.parent!.namedChild(0)!.startIndex === node.startIndex
        // D1, FIELD-POSITION GATE: the third `uses` emitting position, and the
        // last one the keyword set had to reach. A trailing return type is the
        // shape that gets here — measured at
        // catch2/extras/catch_amalgamated.hpp:5522,
        //
        //   constexpr auto isBinaryExpression() const -> bool { … }
        //
        // whose `-> bool` the grammar recovers as a `field_expression` with a
        // missing object, so the branch read a member named `bool` and published
        // `uses Detail -> bool` at confidence 0.9. A keyword is not a member, and
        // the bare-read gate cannot see this position because the edge is emitted
        // here rather than from the `identifier` branch.
        if (field && field.text.trim() && isCppSpelledName(field.text) && pType !== "call_expression" && !lhsAssign) {
          const source = parentContext?.name || "global"
          const relKey = `${source}::uses::${field.text}`
          if (!usesSeen.has(relKey)) {
            usesSeen.add(relKey)
            relationships.push({
              source,
              target: field.text,
              type: ASTEngine.RelationshipType.Uses,
              confidence: 0.9,
              // / #870: the FIELD LEAF names this edge. This row
              // carried no line at all, which is the #870 measurement (a member
              // read reported at line 0 in the fmt lane).
              line_number: this.nodeLine(field),
              // M14-HONESTY-CONTRACT , and the code says what the 0.9 means:
              // the edge states that THIS SCOPE READS a member with this name, and
              // the RECEIVER'S TYPE is not resolved — nothing here carries C++ type
              // inference, so which class declares the member is unknown and a
              // same-named member on an unrelated class is indistinguishable from
              // the intended one. Measured before this field existed: 3,012 `uses`
              // rows at 0.9, none carrying a code.
              metadata: {
                relationshipType: "field_access",
                accessedFrom: obj?.text,
                reasonCode: "member-read-receiver-type-unresolved",
              },
            })
          }
        }
      } else if (type === "call_expression") {
        const funcNode = node.childForFieldName("function") || node.namedChild(0)
        if (funcNode) {
          let targetName = funcNode.text
          let qualifiedName = targetName

          // CPPD13 (deep review 2026-09-05, fmt corpus: 855 -> 214 leaky
          // targets): the CALLEE LEAF is the bare name — template args
          // (m<int>), nested `::` chains (`std::numeric_limits<X>::lowest`),
          // and defense-parentheses (`(X)()` — the Windows min/max idiom)
          // must all unwrap to the innermost identifier. Recursive descent:
          //  template_function/method  -> first named child (bare name)
          //  qualified_identifier      -> last named child (repeat for
          //                              nested chains)
          //  parenthesized_expression  -> inner expression (then unwrap)
          //  field_expression          -> field member (leaf or template)
          // Stops at identifier / field_identifier / type_identifier /
          // operator_name / destructor_name. The FULL qualified path stays in
          // qualifiedName (qc payload) — only the edge target is the leaf.
          // contract, mirrored from the C lane: a row's line is the
          // line of the node that NAMES the relationship. For a call that is the
          // CALLEE LEAF — a `call_expression` starts at its RECEIVER, so a
          // multi-line receiver (`return obj\n  .method()`) would stamp the call
          // one line early, and a receiver span (a call inside a template
          // argument) further off. This returns the NODE, not its text, so the
          // edge's `line_number` and its `target` cannot name different nodes.
          // #924 (cpp's third name-surface class): the descent ends on a
          // NAME-BEARING node or there is no named callee at all. The old code
          // returned whatever the descent stopped on, so a callee the grammar
          // does not name published its SOURCE TEXT as the target — an IIFE
          // (`[](UInt m) { … }(4)`, whose `function` field IS the
          // lambda_expression), an element call (`arr[i]()`), a compound
          // literal, an assignment, a concatenated string, an update/ unary
          // expression, a mis-nested binary expression, an ERROR region — 184
          // such call sites over the two pinned corpora, measured
          // (script/m14/tmp/c924-calls-ws.ts). `null` here means "this call has
          // no named callee", which is the SAME ruling CPPD13 already applies
          // to functor temporaries and pointer-to-member invocations: a call
          // whose callee is only knowable at runtime emits no edge.
          const NAME_BEARING = (t: string): boolean =>
            t === "identifier" || t === "field_identifier" || t === "type_identifier" ||
            t === "operator_name" || t === "destructor_name" || t === "namespace_identifier"
          const calleeLeafNode = (n: any): any => {
            let cur = n
            let guard = 0
            while (cur && guard++ < 8) {
              const t = cur.type
              if (t === "field_expression") {
                const f = cur.childForFieldName("field") ?? cur.namedChild(cur.namedChildCount - 1)
                if (!f) return null
                cur = f
                continue
              }
              if (t === "template_function" || t === "template_method") {
                const base = cur.namedChild(0)
                if (!base) return null
                cur = base
                continue
              }
              // `loc.template get<T>()` / `u.template m<int>()` — the
              // `template` disambiguator keyword makes the member a
              // dependent_name wrapping the real template_method.
              if (t === "dependent_name" && cur.namedChildCount >= 1) {
                const inner = cur.namedChild(0)
                if (inner && (inner.type === "template_method" || inner.type === "template_function" || inner.type === "identifier" || inner.type === "field_identifier")) {
                  cur = inner
                  continue
                }
                return null
              }
              if (t === "qualified_identifier" && cur.namedChildCount >= 1) {
                cur = cur.namedChild(cur.namedChildCount - 1)
                continue
              }
              if (t === "parenthesized_expression" && cur.namedChildCount >= 1) {
                cur = cur.namedChild(0)
                continue
              }
              if (!NAME_BEARING(t)) return null
              // #924 + D1: a callee the language cannot spell names no function.
              // #924 closed the builtin-TYPE half of this (`unsigned(x)` is a
              // functional cast the grammar calls an `identifier`); D1 closed
              // the rest — the CAST family, which is the same impossibility
              // (`static_cast<int>(x)` is
              // `call_expression[function=template_function[name=identifier]]`),
              // and the CONTROL-FLOW keywords the grammar's ERROR recovery
              // invents `call_expression` nodes for (`calls if`, 25 sites).
              // Measured 5,496 keyword call targets over 1,502 real C++ files.
              // The membership test and its justification are `isCppSpelledName`
              // (exported: the F5 oracle applies the same rule, never a copy).
              if (t === "identifier" && !isCppSpelledName(cur.text)) return null
              // W8 (D7 wall ledger, CLOSED 2026-11-17). A call whose callee spells a NON-CLASS
              // STANDARD TYPE is a FUNCTIONAL CAST, not a call: [cstdint]/[cstddef] guarantee those
              // names denote integer/value types, so no function can carry them and the edge has no
              // reading. The `instantiates` path has held this exact guard since `new uint8_t[5]`
              // published `instantiates -> uint8_t`; the calls path never consulted the set, and the
              // D1 keyword funnel cannot see the class because `size_t x;` is a legal declaration.
              // MEASURED: 4 residual `calls` rows over the reconstruction corpus's 7,778 files — the
              // whole of wall W8 (Rcpp `(int_fast32_t)(…)`, duckdb `std::int32_t(…)`/`std::int64_t(…)`,
              // nlohmann `std::uint64_t(0)`). Pinned by fixture cpp/typedef-functional-cast.
              if (CPP_NON_CLASS_STANDARD_TYPES.has(cur.text)) return null
              return cur
            }
            return null
          }
          const calleeLeaf = (n: any): string => calleeLeafNode(n)?.text ?? ""
          // The naming node of the call edge — the SAME leaf whose text becomes
          // `targetName` below, so line and target can never disagree.
          let calleeSite: any = calleeLeafNode(funcNode)
          if (funcNode.type === "field_expression") {
            // obj.method() or ptr->method()
            const field = funcNode.childForFieldName("field")
            const obj = funcNode.childForFieldName("argument") || funcNode.namedChild(0)
            if (field) {
              targetName = calleeLeaf(field)
              qualifiedName = obj ? `${obj.text}.${field.text}` : field.text
              calleeSite = calleeLeafNode(field)
            }
          } else {
            targetName = calleeLeaf(funcNode)
            qualifiedName = funcNode.text
          }

          const source = parentContext?.name || "global"

          // CPPD13 (deep review 2026-09-05, fmt): a call whose CALLEE is
          // itself a call_expression is a functor-temporary invocation
          // (`std::forward<F>(f)(args)`, `Op<int>()(a, b)`) — the effective
          // callee is the anonymous temporary's operator(), which has no
          // named target (the CPP-D9 operator-call ruling; the inner
          // construction call is emitted separately at its own node). The
          // pre-fix code emitted the raw callee text (`std::forward<F>(f)`)
          // as a junk target. Pointer-to-member recovery (`->*` in decltype
          // soup) is the same shape: no named callee.
          const calleeIsTempCall = funcNode.type === "call_expression"
          // #924: the descent found no name-bearing node (see `calleeLeafNode`).
          const calleeIsUnnamed = calleeSite === null
          // CPPD13 tail (gmock.h L1872): `(std::declval<Class*>()->*pmf)()` —
          // a pointer-to-MEMBER invocation. The callee is only knowable at
          // runtime (like C function pointers), and the pinned grammar
          // ERROR-recovers the shape (fn.hasError). A mangled callee has no
          // trustworthy leaf — emit nothing.
          const calleeIsError = !!funcNode.hasError
          /**
           * D25 — A CLASS CALLING ITSELF. Two rules of the language, and the edge
           * violates both at once:
           *
           *   [class.mem]  a class body DECLARES; it does not execute. A
           *                `call_expression` at class scope is not a call at all.
           *   [class.ctor] no member of a class may have the class's own name —
           *                the only such member is the constructor, which is not
           *                callable and has no body to call from.
           *
           * So `calls C -> C` sourced at a class is a fabrication. The shape
           * arrives through the D15/D8 recovery — a macro-decorated head
           * (`class BENCHMARK_EXPORT CPUInfo { … }`) hands its body over as an
           * ERROR'd `compound_statement` and the constructor declaration inside it
           * is recovered as an expression statement.
           *
           * Measured over 912 cpp corpus files: 1,455 `calls` rows with
           * `source === target`, of which 923 are sourced at a METHOD and 450 at a
           * FUNCTION — all of them real recursion, and every one of them survives
           * this rule because a method or function body is the position where a
           * self-call is legal. 80 are sourced at a CLASS and 2 at a VARIABLE
           * (`BenchmarkReporter`, reporter.h:131 — a macro-decorated head published
           * as a variable, the same recovery).
           *
           * The control that makes the rule mean something: `C()` inside a member
           * function body IS a legal default-construction of a temporary, and it is
           * not refused, because the enclosing scope there is the METHOD `f`, not
           * the class `C`. The discriminator is the enclosing scope's kind, not the
           * text.
           */
          const ownerIsTypeScope =
            parentContext?.kind === ASTEngine.SymbolKind.Class ||
            parentContext?.kind === ASTEngine.SymbolKind.Struct
          const classCallingItself = ownerIsTypeScope && parentContext?.name === targetName
          if (!targetName.startsWith("operator") && !calleeIsTempCall && !calleeIsUnnamed && !calleeIsError && !classCallingItself) {
            const indexReceiverFacts = indexReceiverOwnerFacts(funcNode, targetName)
            const callRow: ASTEngine.UniversalRelationship = {
              source,
              target: targetName,
              fromSymbol: source,
              toSymbol: qualifiedName,
              type: ASTEngine.RelationshipType.Calls,
              // M14 ONTOLOGY (this round), question 6 ("is `confidence` right?").
              // This row carried NO `confidence` at all, and it is the largest edge
              // family in the lane: measured 101,340 `calls` rows over 929 corpus
              // files, every one of them `undefined`, against a documentation
              // table that claimed 1.0. A consumer reading `rel.confidence` got
              // `undefined` on three quarters of the lane's output, and
              // `classifyEvidenceTier` papered over it by defaulting a missing
              // value to 1 — so the missing field was invisible from inside the
              // analyzer and from the evidence tier at the same time.
              //
              // 1.0 is the honest value, and it is not a claim that the CALLEE is
              // the function the author meant: it is a claim about what the edge
              // IS. A `call_expression` whose callee leaf is a name is a
              // deterministic AST fact, which is why `uses`/`extends`/
              // `instantiates`/`references` all publish a number for the same kind
              // of edge. Which overload a bare name selects is recorded separately
              // and honestly, in `metadata.qualified` (the full callee path) — it
              // is not a confidence question.
              confidence: 1.0,
              // / M60.P1 (#873): ONE line, ONE base, ONE node. The
              // row's `line_number` is the callee leaf's line (the node that
              // names the edge) and the metadata mirror repeats THAT value
              // instead of the call node's — a mirror that named a different
              // node would make "the row's line" ambiguous again, which is what
              // #873 was about. Base stays 1-based (R6).
              line_number: this.nodeLine(calleeSite),
              // task-22 (flag-gated): the project index's declaration facts for this callee. Empty
              // object = flag off / incomplete index, so the row is byte-identical to the verdict.
              metadata: {
                line: this.nodeLine(calleeSite),
                qualified: qualifiedName,
                ...indexCallFacts(targetName),
                // task-22: a QUALIFIED callee names its owner syntactically; the owner channel can
                // resolve the row through it. Emitted only under the flag + a complete index + the
                // index agreeing the class-like owner DECLARES the member.
                ...indexOwnerFacts(qualifiedName, targetName),
                // task-22 milestone 5: the three declaration-bearing RECEIVER classes (constructor-temp,
                // typed-local, implicit-this). Empty for opaque receivers — the owner is never guessed.
                ...indexReceiverFacts,
                // ISO C++ citation claim (Lead vocabulary `iso-cpp-stdlib`, flag-gated): ONLY a listed
                // symbol whose own spelling root is std; verified by the arbiter as extOK, never resolved.
                ...cppCitationFacts(qualifiedName, targetName),
                // The package-scope claim (flag-gated): the callee is a member of a dependency the
                // GOVERNING MANIFEST declares, on the evidence of the translation unit's external
                // include roots. The package name carried is the MANIFEST'S OWN SPELLING, so the
                // arbiter's exact-match verification holds and the claim cannot refute itself.
                ...cppPackageScopeFacts(targetName, qualifiedName, packageScopeRoots, packageScopePackages),
              },
            }
            relationships.push(callRow)
            // ── LOCAL ENCLOSING-CLASS RECEIVER EVIDENCE (index-free), recorded for the post-pass.
            // The INDEX facts win when they exist: the index sees inheritance-closed members this file
            // cannot. Otherwise the callee's own spelling decides whether an anchor exists at all
            // (bare callee → implicit `this`; `this->` → the receiver is the enclosing object); the
            // post-pass then attaches `metadata.owner` ONLY IF this file publishes such a member on
            // that class — see the block before `classifyEvidenceTier`.
            //
            // SHIPPED DEFAULT-ON, with `BB_CPP_LOCAL_RECEIVER=0` as the KILL-SWITCH: the shape adds
            // `metadata.owner` to rows that already existed, which changes no row and no target, but
            // DOES change production's stored bindings (a receiver-bearing row the owner channel
            // declines is held NULL rather than bound by bare name). Keeping one environment variable
            // that reproduces the pre-shape output is the same contract the ISO citation claim
            // carries; the incoming gate re-runs both arms and reports the delta.
            if (process.env.BB_CPP_LOCAL_RECEIVER !== "0" && typeof (indexReceiverFacts as any).owner !== "string") {
              const anchorOwner = localReceiverAnchor(funcNode)
              // A class member is not the receiver when a function-scope binding of the same name
              // shadows it at this call site (a local/parameter, or a block-scope using-declaration).
              if (anchorOwner !== "" && !localNameShadowedAt(targetName)) {
                localReceiverCandidates.push({ rel: callRow, owner: anchorOwner, leaf: targetName })
              }
            }
            // #383 payload: qualified path WITHOUT argument text (C++ keeps
            // :: separators), attributed to the enclosing function/method
            // symbol DIRECTLY (family contract — groovy/java push onto
            // parentContext.symbolRef at the call site). CPPD10 (deep review
            // 2026-09-05): the old post-loop merge keyed payloads by bare
            // method NAME, so two same-named methods in different classes
            // (Alpha.run / Beta.run) shared one bucket and BOTH symbols
            // carried BOTH classes' call lists (probe: 192 names / 640 excess
            // owners across fmt). Direct symbolRef attach is exact — and it
            // also fixes CPPD9's lost ctor payload (the ctor scope now has
            // name "constructor" == its symbol name).
            const caller = parentContext?.symbolRef
            if (caller && (caller.kind === ASTEngine.SymbolKind.Method || caller.kind === ASTEngine.SymbolKind.Function || caller.kind === ASTEngine.SymbolKind.Constructor)) {
              if (!caller.qualified_calls) caller.qualified_calls = []
              caller.qualified_calls.push(qualifiedName)
            }
          }
        }
      } else if (type === "new_expression") {
        // Track instantiations: new Foo() or new std::vector<int>()
        const typeNode = node.namedChild(0)
        if (typeNode) {
          let typeName = typeNode.text
          // CPPD8 (M37.9 fmt probe, gtest Message ctor): a leading global-scope
          // `::` adds a NESTED qualified_identifier level, so `new
          // ::std::stringstream` parses as qualified_identifier >
          // qualified_identifier("std::stringstream") > type_identifier. One
          // unwrap left "std::stringstream" — still qualified — and the clean
          // leaf regex below dropped the whole edge, while `new ::Foo` (single
          // unwrap reaches the leaf) worked. Descend to the innermost name
          // (the pinned grammar nests every namespace chain — `::` prefix or
          // Foo::Bar::Baz — as qualified_identifier levels; probed 2026-09-05:
          // no cpp shape emits scoped_type_identifier, so only
          // qualified_identifier is unwrapped here).
          let cur: any = typeNode
          while (cur && cur.type === "qualified_identifier" && cur.namedChildCount >= 1) {
            const inner = cur.namedChild(cur.namedChildCount - 1)
            if (!inner) break
            cur = inner
          }
          if (cur && cur !== typeNode) typeName = cur.text
          // Template arguments are not part of the constructed type name
          // (`new std::vector<int>` instantiates vector, not 'vector<int>').
          const lt3 = typeName.indexOf("<")
          if (lt3 !== -1) typeName = typeName.slice(0, lt3)
          // CPPD6 (M37.9 fmt probe, gtest.h/gmock.h): macro-mangled
          // new_expression recovery fabricates garbage constructed-type
          // targets (`(static_cast`, `typename Derived::template
          // gmock_Impl`, `(&locale_)`) from ERROR-region node soup. A real
          // constructed type is a clean identifier (optionally namespace-
          // qualified before template stripping) — anything else is a
          // recovery artifact and emits no edge (the C-wave CGD19 class).
          // ≡ /^[A-Za-z_]\w*$/ — full-string identifier shape: first char a
          // letter/underscore, every later char word-class. \w ≡ [A-Za-z0-9_]
          // in non-unicode mode, which is how this file's regexes run.
          // THREE TRUTH GUARDS, all measured on cpp-example and all about a
          // target that cannot be a class no matter which file is read:
          //
          //   `new char[4]` publishes `instantiates -> char` — a primitive, and a
          //   name spelled with a KEYWORD resolves to nothing (the D1 rule this
          //   analyzer already holds every declared name to; CPP_KEYWORDS carries
          //   the type keywords, so one funnel covers every builtin spelling).
          //
          //   `new Reporter(n)` inside `template <typename Reporter> …` publishes
          //   `instantiates -> Reporter` — a TEMPLATE PARAMETER bound by the
          //   enclosing parameter list (doctest's `reporterCreator<Reporter>`),
          //   which is a type, not a declared class, so no store can resolve it.
          //   `isTemplateParameterName` reads the binding off the tree.
          //
          //   `new uint8_t[5]` publishes `instantiates -> uint8_t` — an array of
          //   integers: a standard typedef the standard REQUIRES to name an
          //   integer type, so it is never a class being constructed, and the
          //   keyword funnel cannot see it because `size_t x;` is a legal
          //   declaration (which is why the set is separate from CPP_KEYWORDS).
          //   One row corpus-wide (`unit-deserialization.cpp:551`).
          if (this.isPlainIdentifier(typeName) && isCppSpelledName(typeName) &&
              !CPP_NON_CLASS_STANDARD_TYPES.has(typeName) &&
              !this.isTemplateParameterName(node, typeName)) {
            const source = parentContext?.name || "global"
            relationships.push({
              source,
              target: typeName,
              fromSymbol: source,
              toSymbol: typeNode.text,
              type: ASTEngine.RelationshipType.Instantiates,
              confidence: typeNode.hasError ? 0.6 : 1.0,
              // the constructed type's own node names this edge —
              // `new` and its type can sit on different lines. Same value in the
              // #873 mirror, 1-based.
              line_number: this.nodeLine(typeNode),
              metadata: { line: this.nodeLine(typeNode), isNew: true },
            })
          }
        }
      } else if (type === "identifier") {
        // CP1 (cpp review): bare value reads. The analyzer previously
        // emitted NO bare-identifier edges at all (`return g;` produced
        // zero relationships) while the oracle only audited calls and
        // member reads — a both-sides blind spot. Every bare identifier
        // naming a file-visible VALUE is a Uses edge (C family contract),
        // with the C family's exclusion discipline:
        // declaration positions (leftmost-declarator rule), call callees
        // (calls branch owns them), member leaves (field path owns them),
        // qualified reads (limitation), preprocessor text (CGD11), labels,
        // attributes, lambda-capture bindings — and shadowing suppression
        // via function locals/params. Resolvability is required: unknown
        // names stay silent (no junk edges to std/external names).
        const p = node.parent
        // Lambda capture binding (`[z = g]`: z binds, g reads).
        if (p && p.type === "lambda_capture_initializer" && p.namedChild(0)?.startIndex === node.startIndex) {
          const fnScope = enclosingFunctionScope()
          if (fnScope) {
            if (!fnScope.locals) fnScope.locals = new Set<string>()
            fnScope.locals.add(node.text)
          }
        } else if (isDeclarationPosition(node) && !isFunctionOwnName(node)) {
          // Declaring occurrences bind locals in walk order (flow-sensitive
          // like the C family) — lambda/catch params, local struct members,
          // enumerators. The defined function NAME itself never binds
          // (self-shadow would eat same-named overload reads; oracle parity).
          const fnScope = enclosingFunctionScope()
          if (fnScope) {
            if (this.insideFunctionBody(p)) {
              if (!fnScope.locals) fnScope.locals = new Set<string>()
              fnScope.locals.add(node.text)
            }
          }
        } else if (
          node.text &&
          // D1, EDGE GATE. The roster gate above is the structural fix; this is
          // the edge-level guarantee, so the impossibility holds on the row
          // itself even if a future path adds a name to a roster directly. A
          // keyword names no value, so it is never a read.
          isCppSpelledName(node.text) &&
          !isDeclarationPosition(node) && !isPreprocText(node) &&
          // Assignment LHS is a WRITE, never a read (C CGD1 / family
          // write-is-not-a-use contract — plain and compound assignments
          // both carry the LHS as first named child).
          !((p && p.type === "assignment_expression") &&
            p.namedChild(0)?.startIndex === node.startIndex &&
            (p.namedChild(0)?.endIndex ?? 0) >= node.endIndex) &&
          // Call callee (span-matched like C CGD17, climbing through
          // template/dependent/parenthesized wrappers like the calls
          // branch's calleeLeaf) — the calls branch owns it.
          !isCallCallee(node) &&
          // Member leaves — the field path owns them (both read and call
          // positions). The OBJECT of a field access is a genuine read and
          // stays (CGD31 contract): only the field-role leaf is skipped.
          // CPPD14: seen through template wrappers (`key.get_ref<string_t&>()`).
          !isMemberLeaf(node) &&
          // Qualified reads (`ns::x`) — limitation, stays silent.
          !hasQualifiedAncestor(node) &&
          // Labels and attributes never name values.
          !(p && (p.type === "goto_statement" || p.type === "labeled_statement")) &&
          !hasAttributeAncestor(node)
        ) {
          const fnScope = enclosingFunctionScope()
          const shadowed = !!fnScope?.locals?.has(node.text)
          if (!shadowed && isResolvableRead(node.text)) {
            const source = parentContext?.name || "global"
            const relKey = `${source}::uses::${node.text}`
            if (!usesSeen.has(relKey)) {
              usesSeen.add(relKey)
              relationships.push({
                source,
                target: node.text,
                type: ASTEngine.RelationshipType.Uses,
                confidence: 1.0,
                line_number: this.nodeLine(node),
                metadata: { relationshipType: "identifier_usage", nodeType: node.type },
              })
            }
          }
        }
      }

      if (pushedScope) {
        stack.push({ node, parentContext: newContext, isExit: true })
      }

      for (let i = node.namedChildCount - 1; i >= 0; i--) {
        const child = node.namedChild(i)
        if (child) {
          stack.push({ node: child, parentContext: newContext })
        }
      }
    }

    // Populate exports for file-scope public symbols
    // M49 JVM-closure exports invariant (F3 gate in run-fixtures.ts): export
    // names must be UNIQUE and resolve to top-level symbols. The old
    // class-scope member branch emitted methods/ctors (duplicate `run`/
    // `log`/`constructor` across classes; `operator()` payloads) — the
    // member half is removed; membership rides Contains. Members of anonymous
    // (unnamed-namespace) constructs are likewise dropped.
    const seenExportNames = new Set<string>()
    for (const sym of symbols) {
      if (!sym.ownerName && !sym.ownerKind) {
        // File-scope: global namespace
        const isPrivate = sym.visibility === "private" || sym.isStatic
        // #919: a macro-declared body's heading is the file's test/block
        // heading, not an exported API — the generated function has internal
        // linkage in every macro that writes this shape (gtest's TEST, doctest's
        // TEST_CASE, fmt's own macros), so it is not an export.
        const isMacroExpansion = sym.metadata?.expandedFrom === "macro-heading"
        // ONTOLOGY/D21: this was `startsWith("anonymous")`, which also excluded a
        // class legitimately named e.g. `anonymousCallback` or
        // `anonymous_namespace_helper` — real C++ spellings, not the sentinel.
        // With ONTOLOGY/D21 nothing is published under the sentinel, so the exact test is
        // both sufficient and narrower.
        if (!isPrivate && !isMacroExpansion && sym.name !== CPP_ANONYMOUS && !seenExportNames.has(sym.name)) {
          seenExportNames.add(sym.name)
          exports.push({
            name: sym.name,
            kind: sym.kind,
            range: sym.range,
            visibility: sym.visibility || "public",
          })
        }
      }
    }

    // POST-LOOP override resolution: every class and virtual is known now.
    // Resolves transitively (A->B->C) with a depth cap.
    //
    // M14 ONTOLOGY (this round) — the `override`/`final` keyword, and the
    // cross-file companion. Two additions, both measured, and the numbers say the
    // previous form was reading only a quarter of what the language spells out:
    // 735 `override`-keyword sites in the corpus, 185 `overrides` edges emitted.
    //
    // What the keyword buys, precisely:
    //
    //   - CONFIDENCE. `void D::m(int) override` is not a shape to be matched; it
    //     is the author asserting that `m` overrides a base virtual. Once a base
    //     with a matching signature is found, the edge is a FACT (1.0), not a
    //     0.9 signature-match inference. Without the keyword the same edge stays
    //     0.9, because without it a same-name/same-parameter coincidence is
    //     indistinguishable from an override on this evidence alone.
    //   - CROSS-FILE BASES. `AnalyzeContext.overrideCompanion` (the channel
    //     `types.ts` documents and eighteen sibling lanes already read) carries
    //     `owner → declared method NAMES` from previously parsed files. It has
    //     no signatures, so on its own it cannot tell an override from
    //     name-hiding — which is exactly why PERL-MR15 measured 75.6% of its
    //     companion-based edges to be FALSE and withdrew them. Here the keyword
    //     supplies what the companion lacks, and the combination is sound: the
    //     companion proves the base DECLARES the method, the keyword proves the
    //     method OVERRIDES one. 0.95, not 1.0, because "the first ancestor in
    //     declaration order that declares the method" is still a choice.
    //
    // Without a keyword and without an in-file signature match, nothing is
    // emitted — including for a companion-declared base. That is the perl-MR15
    // ruling applied rather than re-derived.
    const companion: Map<string, Set<string>> | undefined =
      context?.overrideCompanion instanceof Map ? context.overrideCompanion : undefined
    {
      type Resolved = { base: string; confidence: number; reasonCode: string }
      const resolves = (startCls: string, method: string, params: string, keyword: boolean): Resolved[] => {
        const found: Resolved[] = []
        const seen = new Set<string>()
        const queue = [startCls]
        let depth = 0
        while (queue.length && depth < 10) {
          depth++
          const cls = queue.shift()!
          if (seen.has(cls)) continue
          seen.add(cls)
          for (const base of classBases.get(cls) ?? []) {
            // CROSS-FILE BASE COLLISION GUARD: `class format_facet : public
            // fmt::format_facet<std::locale>` leaf-cleans to a base named
            // `format_facet` — identical to the class's own name. Resolving it
            // against the in-file registry (which holds the class's OWN
            // methods) fabricates a self-override (`format_facet.do_put ->
            // format_facet.do_put`). A class cannot inherit from itself, so any
            // base equal to the start class is a cross-file name collision and
            // must be skipped, not resolved.
            if (base === startCls) continue
            const baseSigs = classVirtuals.get(base)
            // SIGNATURE-AWARE: a same-name DIFFERENT-parameter overload is
            // C++ name-hiding, not virtual dispatch. CPPD11: the registry is
            // now a per-name LIST of signatures — any matching signature is a
            // real virtual override.
            const sigMatch = !!baseSigs && (baseSigs.get(method) ?? []).includes(params)
            if (sigMatch) {
              found.push({
                base,
                confidence: keyword ? 1.0 : 0.9,
                reasonCode: keyword ? "override-keyword+signature-match" : "signature-match",
              })
            } else if (keyword && companion) {
              // A base declared in ANOTHER file has no in-file registry entry, so
              // the signature arm is silent for it. The companion supplies the
              // declaration; the keyword supplies the intent. No keyword means no
              // edge here — see the block comment above.
              const declared = companion.get(base)
              if (declared && declared.has(method)) {
                found.push({ base, confidence: 0.95, reasonCode: "override-keyword+companion-declares-method" })
              }
            }
            queue.push(base)
          }
        }
        return found
      }
      // CPPD11: overloads whose sigs all override the same base collapse to
      // the same (cls.method, base.method) pair under the no-arity edge model
      // — emit each pair once.
      const seenOv = new Set<string>()
      for (const pend of pendingOverrides) {
        for (const hit of resolves(pend.cls, pend.method, pend.params, !!pend.keyword)) {
          // The key is INTERNAL (never emitted) but it is spelled in the same `::` as the row it
          // keys, so a reader comparing a key to the edge it produced sees one convention and not
          // two. The dedup semantics are unchanged: the key is still (cls, method, base, method).
          const k = `${pend.cls}::${pend.method}|${hit.base}::${pend.method}`
          if (seenOv.has(k)) continue
          seenOv.add(k)
          relationships.push({
            // ★ THE SOURCE IS THE `::`-QUALIFIED MEMBER (M65). This line read
            // `${pend.cls}.${pend.method}` — a DOT — and the dot is not C++ scope syntax. It was
            // not unresolvable, and that is the part worth stating precisely: the resolver's own
            // `extractLeaf` (`pool-worker.ts:879`) splits on BOTH `:` and `.`, so a dot-spelled
            // source still reaches its LEAF and still binds — to a NAME, not to a declaration.
            //
            // MEASURED, and the measurement is the whole argument. Over the two-repo M65 corpus
            // (134 `overrides` rows), the DOT form resolved **134/134 — and 134/134 of them landed
            // on an AMBIGUOUS key**, because the leaf is declared more than once in every file
            // (`no_grouping.do_decimal_point` and `special_grouping.do_decimal_point` are
            // indistinguishable once the class is dropped; in fmt's `xchar-test.cc` the leaf
            // `do_decimal_point` is declared 4×). The `::` form resolves **134/134 as well, but
            // 120 of them EXACTLY and unambiguously, with 14 left ambiguous** — and those 14 are
            // genuine C++ (a declaration and an out-of-line definition of one method, e.g.
            // `Mutex::Lock` at two lines), not a spelling defect.
            //
            // So this is a WRONG BINDING, not a missing one, and that distinction is why it
            // survived: the row is present, it resolves, and no "unresolved" count moves. What it
            // costs is `bb_impact` — the edge is attributed to an arbitrary same-named method, so
            // changing the overriding method does not reach its base and changing a DIFFERENT
            // class's same-named method does.
            //
            // The `::` spelling is also what the analyzer itself publishes for members (the L-W4
            // block below emits `qualifiedName = Owner::member`), so this makes the source and the
            // published key agree instead of relying on a leaf fallback the block was written to
            // supersede.
            source: `${pend.cls}::${pend.method}`,
            // THE TARGET IS THE DECLARED MEMBER, NOT `Base.method`. The resolver matches an
            // edge target against a SYMBOL NAME (or a qualified-name alias), and a cpp member
            // symbol publishes only its leaf — `pool-worker.ts` normalises `qualifiedName` to
            // `name` for a symbol with no `scope`/`fqn`, so `Base.method` is a spelling no
            // declaration answers to. Measured before this spelling was restored: 1,875 of
            // 1,875 `overrides` edges unresolved on the whole cpp population (CPP-RESIDUAL ).
            // This is commit a29357562's landed fix ("the leaf spelling … WITH the owner carried
            // in metadata", measured there as 86 edges: 86 unresolved -> 0), which the
            // `0b597d2e4` take-main merge dropped and this iteration restores.
            target: pend.method,
            type: ASTEngine.RelationshipType.Overrides,
            confidence: hit.confidence,
            // the overriding method's own declaration site (the
            // pending record carries the line captured where the method was
            // walked — a post-loop resolution has no node to ask).
            line_number: pend.line,
            metadata: {
              isVirtualOverride: true,
              reasonCode: hit.reasonCode,
              // THE OWNER CARRIES THE DISTINCTION THE TARGET NO LONGER CAN. Two methods named
              // `run` in two classes are two declarations; the leaf names both, so the base
              // that was actually matched by the signature/keyword evidence rides HERE rather
              // than disappearing. This is the field the lane's own fixtures pin
              // (`meta.overriddenOwner`), and it is the machine-readable answer to "which
              // declaration did the resolver intend" when the leaf alone is ambiguous.
              overriddenOwner: hit.base,
              // task-22 (flag-gated): does the INDEX's inheritance-closed member view confirm this
              // base declares the method? Absent when there is no complete index.
              ...indexOverridesFacts(hit.base, pend.method),
              // M14-HONESTY-CONTRACT : any edge under 1.0 carries a
              // machine-readable reason code, and `override`/`final` is
              // recorded so a reader can tell an asserted override from an
              // inferred one without re-parsing the source.
              ...(pend.keyword ? { overrideSpecifier: pend.keyword } : {}),
            },
          })
        }
      }
    }

    // M14 ONTOLOGY (this round): `implements`, emitted post-walk for the reason
    // the registry comment gives — whether a base is a CONTRACT is a fact about
    // the base's body, which is not known when the derived class is walked.
    //
    // One edge per (derived, base) pair. The `extends` edge for the same pair is
    // NOT a duplicate of this one: containment is one fact stated once, whereas
    // "inherits from" and "implements this contract" are two different readings
    // of the same base clause, and only this one tells a consumer which bases
    // carry no state. The population is measured, not estimated: 171
    // (derived → contract) pairs over the corpus, and 12 of them inside
    // `cpp-example` alone — so a ruling that `implements` does not apply to C++
    // is falsified by the corpus, which is precisely the gate's own lesson about
    // `overrides` having been ruled on prose for a whole wave.
    {
      const seenImpl = new Set<string>()
      for (const pend of pendingImplements) {
        const k = `${pend.derived} ${pend.base}`
        if (seenImpl.has(k)) continue
        const pure = classPureVirtuals.get(pend.base)
        // No in-file declaration of the base, or a base with no pure virtual:
        // either way there is no contract to implement, and a guess here is the
        // fabrication this workstream exists to prevent.
        if (!pure || pure.size === 0) continue
        seenImpl.add(k)
        relationships.push({
          source: pend.derived,
          target: pend.base,
          type: ASTEngine.RelationshipType.Implements,
          confidence: 1.0,
          line_number: pend.line,
          metadata: {
            // WHY this base is a contract, stated in machine-readable form so a
            // consumer can re-derive it: the pure virtual members it declares.
            reasonCode: "pure-virtual-base",
            pureVirtuals: [...pure],
            pureVirtualCount: pure.size,
            ...indexBaseFacts(pend.base),
          },
        })
      }
    }

    // M14 ONTOLOGY (this round): `exports` relationships. The
    // `ExportInfo[]` payload above is a FILE-SCOPE surface list ("everything
    // public at the top level"), which is a different question from "the author
    // marked this symbol as exported from this shared library". The graph edge
    // carries the answer to the second question, and it is the only place it
    // exists: a consumer asking "what does this library export" gets
    // dllexport/visibility-default names, not every public top-level symbol.
    {
      for (const pend of pendingExports) {
        const target = pend.owner ? `${pend.owner}.${pend.name}` : pend.name
        if (exportsSeen.has(target)) continue
        exportsSeen.add(target)
        relationships.push({
          source: "global",
          target,
          type: ASTEngine.RelationshipType.Exports,
          confidence: 1.0,
          // the exported NAME's line, which is the declaration's
          // `nameLine`, not the attribute's — `__declspec` precedes the type.
          line_number: pend.line,
          metadata: {
            // WHICH spelling declared the export. Recorded because the two
            // mechanisms have different reach — `dllexport` is MSVC and
            // `visibility("default")` is GCC/Clang ELF — and a reader triaging
            // a symbol's visibility needs to know which one the author used.
            exportSpelling: pend.spelling,
            relationshipType: "export_attribute",
          },
        })
      }
    }

    // Post-loop: add contains for owned symbols (class→method, class→field, namespace→class)
    //
    // D3: ONE EDGE PER PAIR. `contains` is a containment relation between two
    // named entities — `person contains constructor` is a fact about the class,
    // not a fact about each of its overloads. But constructors are normalized to
    // the single name "constructor" (the family contract, C# parity) and
    // operator overloads keep their spelling, so a class with 14 constructors
    // published 14 identical rows, and two same-named members published two.
    // Measured 841 excess `contains` rows over 554 real C++ files (fmt +
    // nlohmann-json), the top pairs being `person constructor` x14 and
    // `formatter format` x12.
    //
    // The FIRST occurrence wins, and walk order is source order, so the edge
    // lands on the first declaration of the name — which is the declaration a
    // consumer navigating to the name wants. The overloads remain as SYMBOLS
    // (each with its own range and line); only the duplicated EDGE is dropped,
    // so nothing that was resolvable stops being resolvable.
    //
    // `calls` is deliberately NOT deduped here, and that is a measured
    // distinction rather than an oversight: line N calling `foo` and line M
    // calling `foo` are two facts, each carrying its own `line_number`,
    // and the C, TypeScript and Java lanes all emit both. The family's
    // "one edge per pair" set (`emittedUseRelationships` in C, `usesSeen` here)
    // covers `uses`/`references` — the read/include shapes, where many sites
    // express one fact.
    const containsSeen = new Set<string>()
    for (const s of symbols) {
      const _owner = s.ownerName || s.scope
      if (!_owner) continue
      // D24: the separator was a LITERAL NUL byte in this source file. Two measured
      // costs, neither of them visible in a diff: `grep` classifies a file holding a
      // NUL as BINARY and answers "binary file matches" instead of printing lines, so
      // every grep-based reader of this analyzer silently got nothing; and
      // `script/m14/audit-analyzer-grammar.ts` parses this file with
      // tree-sitter-typescript, where the NUL became an ERROR node, so it printed
      // "[warn] real-cpp-analyzer.ts: source did not parse cleanly; extraction may be
      // incomplete" over cpp's `refs=88 unknown=0` row. The escape below is the SAME
      // runtime string and the same key, written as source text.
      const relKey = `${_owner}\u0000${s.name}`
      if (containsSeen.has(relKey)) continue
      containsSeen.add(relKey)
      relationships.push({
        source: _owner,
        target: s.name,
        type: ASTEngine.RelationshipType.Contains,
        confidence: 1.0,
        // + #921 (M60): a contains edge takes the CHILD's line,
        // and "the child's line" means the line that NAMES it — the rule every
        // other relationship type already follows (`nameLine`) and the rule the
        // Tier A oracle checks. The symbol's RANGE still starts at its whole
        // declaration node (search, edit anchors and the M73 line base read
        // that), so the two are no longer forced to agree: a wrapped return
        // type used to put the edge on the declaration's first line, where the
        // name is not written (`void NORETURN` then `CheckFailed(…)`).
        line_number: (s.metadata as any)?.nameLine ?? s.range?.startLine,
        metadata: {},
      })
    }



    // Dedupe direct-attached qualified_calls per symbol (a method calling the
    // same target twice must list it once — the old Set-merge did this).
    for (const sym of symbols) {
      if (Array.isArray(sym.qualified_calls) && sym.qualified_calls.length > 1) {
        sym.qualified_calls = [...new Set(sym.qualified_calls)]
      }
    }

    // ── LOCAL ENCLOSING-CLASS RECEIVER EVIDENCE, decided against the FINISHED symbol table.
    //
    // Every candidate row was recorded during the walk; here the file's symbols are complete, so a
    // member declared BELOW the calling body (cpp/local-implicit-owner's `shapeLate`) is visible at
    // last. THREE CONDITIONS MUST ALL HOLD before the owner is attached, and the second and third
    // exist because the first version of this arm — keyed by the owner NAME alone — was MEASURED
    // producing false claims on the two-repo corpus (NEXT-WORK §14.18):
    //
    //   1. THE CLASS IS DECLARED IN THIS FILE, EXACTLY ONCE BY THAT NAME. A member table keyed by
    //      the owner name coalesces template specializations (`UniversalPrinter<Optional<T>>` and six
    //      siblings in gtest.h) and same-named classes in different namespaces — a call in one would
    //      inherit a member of another. Two declarations of the name ⇒ no claim. This also refuses
    //      the amalgamated-vendored shape (gmock-gtest-all.cc), where the class body is in an
    //      included header and only OUT-OF-LINE definitions live in this file.
    //   2. THE MEMBER IS DECLARED INSIDE THAT CLASS BODY. A member symbol whose range lies outside
    //      the class's range is an out-of-line definition; alone it does not prove which declaration
    //      of the (possibly header-only) class the call's scope belongs to.
    //   3. NO FUNCTION-SCOPE BINDING SHADOWS THE NAME AT THE CALL SITE — the walk already refused
    //      those candidates (`localNameShadowedAt`): a local/parameter, or a block-scope
    //      `using std::swap;`, hides the class member ([basic.scope.block], [namespace.udecl]/11),
    //      so the member is not the receiver there.
    //
    // No member → no owner; no row is created, suppressed or re-typed. A non-callable member with
    // the same spelling is deliberately NOT evidence: the owner channel would decline a call to a
    // data member anyway, so claiming it could only withdraw a binding without replacing it.
    if (localReceiverCandidates.length > 0) {
      const CLASS_LIKE_OWNER_KINDS = new Set<string>([
        ASTEngine.SymbolKind.Class, ASTEngine.SymbolKind.Struct, ASTEngine.SymbolKind.Union,
      ])
      /** owner name → the line range of its ONE class declaration in this file, or `null` when the
       *  name is declared more than once here (a coalesced member table is not evidence). */
      const classDeclByName = new Map<string, { startLine: number; endLine: number } | null>()
      for (const sym of symbols) {
        if (!CLASS_LIKE_OWNER_KINDS.has(String((sym as any)?.kind ?? ""))) continue
        const name = String((sym as any)?.name ?? "")
        if (name === "") continue
        const r = (sym as any)?.range
        if (!r || typeof r.startLine !== "number") continue
        classDeclByName.set(
          name,
          classDeclByName.has(name) ? null : { startLine: r.startLine, endLine: Number(r.endLine ?? r.startLine) },
        )
      }
      const declaresCallableMemberInside = (owner: string, leaf: string): boolean => {
        const decl = classDeclByName.get(owner)
        if (!decl) return false
        for (const sym of symbols) {
          const kind = String((sym as any)?.kind ?? "")
          // Method covers every class-scope function INCLUDING the destructor (its name keeps the
          // source spelling `~T`); Constructor is the lane's normalized ctor name. `function` is
          // deliberately absent: a friend definition carries no member semantics even when written
          // inside the class body.
          if (kind !== ASTEngine.SymbolKind.Method && kind !== ASTEngine.SymbolKind.Constructor) continue
          if (String((sym as any)?.name ?? "") !== leaf) continue
          if (String((sym as any)?.ownerName ?? "").trim() !== owner) continue
          const r = (sym as any)?.range
          if (!r || typeof r.startLine !== "number") continue
          if (r.startLine >= decl.startLine && r.startLine <= decl.endLine) return true
        }
        return false
      }
      for (const cand of localReceiverCandidates) {
        const md = (cand.rel as any).metadata
        if (!md || typeof md.owner === "string") continue
        if (declaresCallableMemberInside(cand.owner, cand.leaf)) md.owner = cand.owner
      }
    }

    // ═══════════════════════════════════════════════════════════════════════════════════════════
    // TYPE-POSITION `references` (deep review F7) — the ontology's definition, read literally.
    //
    // `references` is "a mention of a name that is not a call, a use or a containment". A type named
    // in a declaration is exactly that, and until now this lane emitted `references` ONLY for
    // `using`-dependencies (1,882 rows whole-population), so a field's type, a parameter's type, a
    // local's type and a return type were mentions the graph did not carry. The C lane emits exactly
    // these (its #1003 class), and the applicability question was never answered for C++ — the deep
    // review measured the class before writing this: **13,859 sites over a 167-file draw** (≈551k
    // whole population), 17.8% naming a symbol declared in the SAME file, 79% a type declared
    // elsewhere (resolvable through the project key space when that file is in the run).
    //
    // SCOPE AND HONESTY, each measured rather than assumed:
    //   * the SOURCE is the enclosing function/class/method's published name, or `global` at file
    //     scope — the same owner discipline every other family here uses;
    //   * `base_class_clause` positions are NOT re-emitted: `extends` already carries that fact, and
    //     a second label on one construct is the double-count this lane refuses;
    //   * builtin keywords and the non-class standard typedefs are skipped (`int`, `size_t`), because
    //     a keyword names no declaration and a claim about one would be a fact about nothing;
    //   * a row is deduped on (source, leaf, line): two mentions on one line are one mention for the
    //     graph, the same split `imports` and `uses` make between occurrences and dependencies.
    {
      const TYPE_POSITIONS: Record<string, string> = {
        field_declaration: "field",
        parameter_declaration: "parameter",
        declaration: "local",
        function_definition: "return",
        type_definition: "alias",
      }
      /** A `declaration` whose declarator is a FUNCTION is a prototype: its type field is a RETURN type. */
      const isPrototypeReturn = (decl: Node): boolean => {
        const d = decl.childForFieldName?.("declarator")
        if (!d) return false
        const t = String(d.type)
        if (t !== "function_declarator" && t !== "pointer_declarator" && t !== "reference_declarator") return false
        return String(d.text ?? "").includes("(")
      }
      const scopeByStartLine = new Map<number, string>()
      for (const sym of symbols) {
        const k = String((sym as any)?.kind ?? "")
        if (k !== "function" && k !== "method" && k !== "class" && k !== "struct" && k !== "constructor") continue
        const r = (sym as any)?.range
        if (r && typeof r.startLine === "number" && !scopeByStartLine.has(r.startLine)) scopeByStartLine.set(r.startLine, String((sym as any).name ?? ""))
      }
      const seenTypeRef = new Set<string>()
      const stack: Node[] = [rootNode]
      while (stack.length > 0) {
        const n = stack.pop()!
        const parent = n.parent
        if (parent && (n.type === "type_identifier" || n.type === "qualified_identifier" || n.type === "template_type")) {
          const position = TYPE_POSITIONS[parent.type] === "local" && isPrototypeReturn(parent) ? "return" : TYPE_POSITIONS[parent.type]
          // A MACRO INVOCATION'S "PARAMETERS" ARE NOT TYPE MENTIONS. `TEST(my_case, keeps_its_locals)`
          // parses as a function_declarator whose parameter_declarations hold the macro's ARGUMENTS as
          // bare type_identifiers, so without this guard the emission invents two references to names
          // the declaration never mentions (probe, fixture cpp/macro-declared-body-919). A real
          // parameter that is UNNAMED (`void f(Foo)`) is the one shape this refuses with them, and that
          // cost is stated rather than hidden.
          const macroArgumentShape = parent.type === "parameter_declaration" && parent.childForFieldName?.("declarator") == null
          // A TYPEDEF'S DECLARATOR NAME IS THE NEW NAME, NOT A TYPE MENTION. `typedef Point PointAlias;`
          // parses both children as `type_identifier`, so reading every type_identifier under a
          // `type_definition` invented a reference to `PointAlias` — the name being DECLARED. Only the
          // `type` field names a type.
          const typedefDeclaratorName =
            parent.type === "type_definition" &&
            (parent.childForFieldName?.("type")?.startIndex ?? -1) !== n.startIndex
          if (position !== undefined && !macroArgumentShape && !typedefDeclaratorName) {
            // the LEAF, from the node's own structure: a template_type's name child, otherwise the
            // last `::` segment. Pure String work on the node's text (this lane's no-regex rule).
            let written = String(n.text ?? "").trim()
            if (n.type === "template_type") {
              const nameNode = n.childForFieldName?.("name") ?? n.namedChild(0)
              written = String(nameNode?.text ?? written).trim()
            }
            // ONE TOKEN, NOT A DECLARATION FRAGMENT: a type node's text can carry the declarator with it
            // (`HINSTANCE instance`, `wchar_t* command_line` — macro-expanded parameter lists parse
            // that way), and the type is the FIRST token. Found by `cpp-name-shape-audit.ts` on a draw
            // after this emission landed: two rows whose "name" contained a space.
            {
              let cut = written.length
              for (const sep of [" ", "\t", "\n", "\r"]) {
                const i = written.indexOf(sep)
                if (i >= 0 && i < cut) cut = i
              }
              written = written.slice(0, cut)
            }
            while (written.length > 0 && (written.endsWith("*") || written.endsWith("&"))) written = written.slice(0, -1)
            const lt = written.indexOf("<")
            if (lt > 0) written = written.slice(0, lt)
            // OFF-BY-ONE THAT ONLY A PROBE CATCHES: `lastIndexOf("::")` is -1 when the spelling has no
            // scope, and `slice(-1 + 2)` = `slice(1)` silently dropped the first character of every
            // unqualified type (`my_case` -> `y_case`). Found by reading the emitted rows on the
            // fixture, not by a fixture: no expectation pins a reference yet.
            const sep = written.lastIndexOf("::")
            const leaf = (sep >= 0 ? written.slice(sep + 2) : written).trim()
            const isNameShape = leaf.length > 0 && !CPP_BUILTIN_TYPE_KEYWORDS.has(leaf) && !CPP_NON_CLASS_STANDARD_TYPES.has(leaf)
            if (isNameShape) {
              let owner = "global"
              let cur: Node | null = parent
              while (cur) {
                const nm = scopeByStartLine.get(cur.startPosition.row + 1)
                if (nm !== undefined && nm !== "") { owner = nm; break }
                cur = cur.parent
              }
              const line = this.nodeLine(n)
              const key = `${owner}\u0000${leaf}\u0000${line}`
              if (!seenTypeRef.has(key)) {
                seenTypeRef.add(key)
                relationships.push({
                  source: owner,
                  target: leaf,
                  type: ASTEngine.RelationshipType.References,
                  confidence: 1.0,
                  line_number: line,
                  metadata: {
                    relationshipType: "type_reference",
                    typePosition: position,
                    reasonCode: "type-named-in-a-declaration",
                    // A `std::`-qualified TYPE in a declaration is claimable with the SAME committed
                    // vocabulary the calls arm uses (`iso-cpp-stdlib`), and the arbiter verifies it the
                    // same way: `languageNamespace` names the leaf, `strict-absent` keeps the name
                    // model's answer where the run declares the name itself.
                    ...(written.startsWith("std::") ? cppCitationFacts(written, leaf) : {}),
                  },
                })
              }
            }
          }
        }
        for (let i = n.namedChildCount - 1; i >= 0; i--) { const c = n.namedChild(i); if (c) stack.push(c) }
      }
    }

    // #419-D evidence tiers on EVERY edge (family classifier).
    this.classifyEvidenceTier(relationships)

    // ═══════════════════════════════════════════════════════════════════════════════════════════
    // L-2026-10-21-01 — W4's FALSIFIER: THE MEMBER'S OWNER-QUALIFIED SPELLING, PUBLISHED.
    //
    // WHAT THE CENSUS MEASURED (whole admitted population, 871,129 residual rows, 30 repos,
    // 7,366 files re-parsed — `script/m14/cpp-scope-form-census.ts`, artifact
    // `.tmp-cpp/scope-form-fmt2.json`): the "::" form DECIDES 22,770 of 871,129 residual rows
    // (2.61 %) — 7,670 unique-leaf and 15,100 many-leaf. A DECIDED class is a class-like OWNER
    // that declares the member, so the deciding instrument's falsifier (the wording:
    // "if bucket (B) > 0 … then W4's falsifier applies and you publish `qualifiedName` for cpp
    // members and re-measure") IS IN SCOPE. Bucket (B) > 0. ⇒ THIS BLOCK IS THAT FALSIFIER.
    //
    // THE SPELLING CONTRACT. The cpp scope-resolution separator is `::` (`A::B`), NOT the dot
    // (`A.B`) the analyzer's own OVERRIDE SOURCE uses (`Derived.f`, `FileChannel.open`). The
    // owner-qualified variant of a member target is therefore `${owner}::${member}` — the same
    // form the 75 spelling-contract forbid rows now pin.
    //
    // WHY IT IS SAFE BY CONSTRUCTION, AND WHY IT STILL HAS TO BE MEASURED. The arbiter's key
    // space is a SET of identities per declaration (`incoming-gate.ts:1739-1777`): the bare
    // `name`, the `qualifiedName`, and `metadata.fqn` are ALL counted, and the qualified name is
    // counted AS THE SAME DECLARATION under a second key. So publishing `qualifiedName` on a
    // member ADDS a key; it does not REPLACE the leaf key. An `A::B` target, which no key
    // answered to before, now answers to a real declaration.
    //
    // THE ONE WAY THIS COULD HURT, STATED PLAINLY SO IT IS MEASURED RATHER THAN ASSUMED: the
    // gate's BINDING COLLAPSE (`incoming-gate.ts:1963-1985`) collapses a leaf key to ONE
    // declaration when every declaration of that key carries the SAME non-empty qualified name.
    // Today a cpp member's `qualifiedName` IS its leaf (pool-worker's fallback), so the collapse
    // condition (`symQual !== name`) is FALSE and a leaf key never collapses. Publishing
    // `Owner::member` makes the condition TRUE for a leaf key whose declarations agree — and
    // FALSE (differing names) for a leaf key whose declarations disagree, which is exactly the
    // MANY-LEAF class the census decided. ⇒ the movement in BOTH directions is a MEASUREMENT,
    // and the re-measurement is the census re-run over the new arm. This block publishes the
    // spelling; it does not claim the movement.
    //
    // THE SCOPE OF THE PUBLICATION, and why it is not wider:
    //   * a member (a symbol carrying an owner) gets `Owner::member`;
    //   * a FILE-SCOPE symbol gets NOTHING (its qualified name stays the leaf through
    //     pool-worker's own fallback) ⇒ no file-scope key space changes at all;
    //   * a symbol that ALREADY carries a qualified name is left exactly as it is.
    for (const sym of symbols) {
      const owner = String((sym as any)?.ownerName ?? "").trim()
      if (owner === "" || owner === "global") continue
      const name = String((sym as any)?.name ?? "").trim()
      if (name === "") continue
      const existing = (sym as any)?.qualifiedName
      if (typeof existing === "string" && existing !== "") continue
      ;(sym as any).qualifiedName = `${owner}::${name}`
    }

    return {
      symbols,
      relationships,
      imports,
      exports,
      errors,
      metadata: {
        linesOfCode: content.split("\n").length,
        cyclomaticComplexity: 1 + fileDecisions,
        complexity: 1 + fileDecisions,
        patterns: (() => { const arr: string[] = []; for (const p in patterns) arr.push(p); return arr; })(),
        detectedFrameworks: (() => { const arr: string[] = []; for (const f in frameworks) arr.push(f); return arr; })(),
        memorySafetyScore,
      },
    }
  }

  // CP2 (cpp review): test/macro function shapes — `TEST(suite, name)
  // {...}`, `BOOST_AUTO_TEST_CASE(x) {...}` parse as function_definitions
  // whose declarator params are BARE identifiers (macro paste-tokens, no
  // types). Minting a `TEST` Function symbol per site (11 in one file) and
  // resolving reads against it fabricates API + edges for a preprocessor
  // fiction (C-D2: no macro expansion). Detection: ALL-CAPS declarator
  // name + a non-empty parameter list in which NO parameter carries a type
  // node. Real functions always type their params (`void f()`/`f(void)`
  // have empty/void lists and are kept); ALL-CAPS real functions with
  // typed params (`WINAPI Foo(int)`) are kept.
  // #919: the heading TEXT of a `function_definition`-spelled macro body — from
  // the node's start to the end of its parameter list, i.e. exactly the text the
  // source writes before the block (`TEST(my_case, keeps_its_locals)`). Returns
  // null when the shape has no body (a decorator fragment such as gmock's
  // `GTEST_LOCK_EXCLUDED_(g_gmock_mutex) = 0;`), because then there is no
  // heading/body pair at all.
  private macroHeadingText(node: Node, content: string, funcName: string): { name: string; headingText: string } | null {
    if (!node.childForFieldName("body")) return null
    const decl = this.findChild(node, "function_declarator")
    if (!decl) return null
    // The heading starts at the MACRO'S NAME, never at the node's start: the
    // grammar's recovery can swallow a preceding statement into this
    // `function_definition`'s specifier region (measured: `FMT_END_NAMESPACE\n\n
    // TEST(args_test, custom_format) {…}` makes the node start at the earlier
    // macro line), and the node may equally swallow LATER code into its
    // argument list. The name identifier is the declarator's own leftmost
    // identifier — the same occurrence `getFunctionDetails` named — and the text
    // runs to the close of that name's own paren group (see
    // `macroInvocationText` for why structural slicing cannot do this).
    let nameNode: Node | null = null
    {
      let cur: Node | null = decl
      while (cur) {
        if ((cur.type === "identifier" || cur.type === "field_identifier") && cur.text === funcName) { nameNode = cur; break }
        let next: Node | null = null
        for (let k = 0; k < cur.namedChildCount; k++) {
          const c = cur.namedChild(k)
          if (c && (c.type.endsWith("declarator") || c.type === "identifier" || c.type === "field_identifier")) { next = c; break }
        }
        cur = next
      }
    }
    if (!nameNode) return null
    const heading = macroInvocationText(content, nameNode.startIndex)
    if (!heading) return null
    // THE NAME MUST BE AN IDENTIFIER (deep review; see `macroHeadingIdentifier`). This spelling of a
    // macro-declared body published the WHOLE invocation as the name for three rounds, and a property
    // audit over a 45-file draw found 419 of 3,144 edge sources (13%) carrying quotes, spaces and
    // parentheses: a name is a graph key, so those edges named something no consumer can address.
    // The `function_declarator` here is the same call_expression shape, so the same rule reads it: a
    // macro whose first argument is an IDENTIFIER (`TEST(Suite, Name)`) names the function after it,
    // a macro whose first argument is a STRING (`TEST_CASE("name")`) names it after the words, and
    // anything else falls back to the macro's own name. The written heading stays as evidence.
    // BOTH ARE RETURNED: the identifier is the NAME, the written heading is EVIDENCE
    // (`metadata.headingText`). Returning only the identifier left `headingText` holding a name-shaped
    // string, which is exactly the kind of evidence loss that makes a later reader unable to check what
    // the source wrote.
    return { name: macroHeadingIdentifier({ heading: node, macroName: funcName }, heading), headingText: heading }
  }

  // #919: is this node inside a function BODY? Two shapes qualify — a
  // `function_definition`, and the body of a macro-declared heading (which has
  // no `function_definition` at all: see `macroDeclaredBody`). A class/struct/
  // union boundary ends the search, exactly as the inline walk did before this
  // was factored out: a declaration inside a nested class belongs to that class,
  // not to the enclosing function whose locals we are collecting.
  private insideFunctionBody(node: Node | null): boolean {
    let cur: Node | null = node
    while (cur) {
      if (cur.type === "function_definition") return true
      if (cur.type === "class_specifier" || cur.type === "struct_specifier" ||
          cur.type === "union_specifier") return false
      if (macroDeclaredBody(cur)) return true
      cur = cur.parent
    }
    return false
  }

  /**
   * Is this `function_definition` actually a MACRO INVOCATION?
   *
   * Two independent signals, and the second is the one that catches the annotation
   * class. The first is the historical one: an ALL-CAPS name whose parameters are
   * typeless (`TEST(a, b) { … }`).
   *
   * D8: a THREAD-SAFETY ANNOTATION is recovered as a whole extra function
   * definition. Given
   *
   *     virtual void SetReaction(int obj, long r) GTEST_LOCK_EXCLUDED_(mu) {}
   *
   * the grammar emits the real definition AND a second, phantom one whose entire
   * text is `GTEST_LOCK_EXCLUDED_(mu) {}` — the annotation, parsed as a function
   * named after the macro. The analyzer published that phantom as a real method,
   * so `GTEST_LOCK_EXCLUDED_` and `GTEST_EXCLUSIVE_LOCK_REQUIRED_(m)` became
   * members of the class. (In the second one the published name even carried the
   * argument list, because the declarator is an identifier followed by a
   * parenthesised argument the grammar reads as a function-pointer declarator.)
   *
   * Why the existing parameter test could not see it: the argument of an
   * annotation is an EXPRESSION — a mutex variable, a member name — and
   * `internal::g_mutex` is spelled exactly like a parameter that has a type, so
   * `paramHasType` said yes and the function-shape test bailed. Testing the
   * parameter was always a proxy for "is this a macro invocation", and the
   * RETURN TYPE is the real thing: **C++ has no function definition without one.**
   * A constructor or destructor has no return type either, but its declarator
   * names the class, and a class name spelled in all caps is not a shape this
   * codebase has to survive. Measured on this lane's corpora: the annotation
   * phantoms are uniformly `type=(NONE)` while every real definition carries
   * `primitive_type`, `sized_type_specifier`, `qualified_identifier` or a
   * `macro_prefixed_type_specifier`.
   */
  private isMacroFunctionShape(node: Node, funcName: string): boolean {
    const decl = this.findChild(node, "function_declarator")
    if (!decl) return false
    // D8: the all-caps test must run on the BARE declarator name, not on
    // `funcName`. For an annotation the two differ, because the declarator is an
    // identifier followed by a parenthesised argument the grammar reads as a
    // function-pointer declarator — so `funcName` arrives as
    // `GTEST_LOCK_EXCLUDED_(internal::g_mutex)`, which contains `(`, `:` and
    // lower case and therefore FAILS an all-caps test. Testing the whole string
    // is why this class slipped past a check that was otherwise working.
    const bare = this.bareDeclaratorName(decl) ?? funcName
    if (!this.isAllCapsName(bare)) return false

    // D8 arm 1: NO return type at all. C++ has no function definition without
    // one, and a constructor/destructor names its class rather than being
    // all-caps. The empty body is what separates a TRAILING ANNOTATION from a
    // test-macro heading: `GTEST_LOCK_EXCLUDED_(mu) {}` is an annotation that
    // decorates the definition before it and declares nothing, whereas
    // `TEST(Suite, Name) { …body… }` is a macro that genuinely defines the
    // function it is named after, and that one still earns its heading symbol.
    if (!node.childForFieldName?.("type")) {
      const body = this.findChild(node, "compound_statement")
      if (this.findChild(decl, "parameters") && body && body.namedChildCount === 0) return true
    }

    // D8 arm 0 (historical): ALL-CAPS name with TYPELESS parameters — the
    // `TEST(a, b) { … }` test-macro shape.
    const params = decl.childForFieldName("parameters")
    if (!params || params.namedChildCount === 0) return false
    for (let i = 0; i < params.namedChildCount; i++) {
      const p = params.namedChild(i)
      if (!p) continue
      if (p.type === "comment") continue
      if (this.paramHasType(p)) return false
    }
    return true
  }

  /**
   * The BARE name a declarator chain declares: the first `identifier` /
   * `field_identifier` down the chain, with no argument list and no qualifier.
   * For `GTEST_LOCK_EXCLUDED_(mu)` that is `GTEST_LOCK_EXCLUDED_`; for
   * `namespace::detail::Widget` it is `Widget`. Returns null when the chain has
   * no spelled name, so a caller can fall back to the name it already has.
   */
  /**
   * D8: is this no-return-type `function_definition` a TRAILING ANNOTATION — one
   * that decorates the declaration immediately before it and declares nothing?
   *
   * The shape is fixed by the grammar. Given
   *
   *     void SetReaction(int obj, long r) GTEST_LOCK_EXCLUDED_(mu) { …body… }
   *
   * the grammar ends the `declaration` at the `)` and starts a SECOND
   * `function_definition` whose declarator is the annotation and whose BODY is the
   * real function's body. So the node is not a phantom with an empty body — it
   * carries the statements — and publishing it as a method both invents a symbol
   * and misattributes every read in that body to the macro.
   *
   * The discriminator is structural and it is the only one that held up against
   * the corpus. Everything else tried was confounded by real data:
   *
   *   * the annotation's ARGUMENT looks like a parameter type
   *     (`internal::g_gmock_mutex`), so the historical "params are typeless" test
   *     cannot see it
   *   * the body's being empty does not hold — this node HAS the body
   *   * the character before the macro in the SOURCE does not hold: it is `)` for
   *     some sites and `t` (of a trailing `const`) for others, and a `TEST` macro
   *     preceded by a comment ending in `)` reads as `)` too
   *   * `prevNamedSibling` is `null` throughout this grammar
   *
   * What does hold: the annotation's immediately preceding NAMED SIBLING is the
   * `declaration`/`field_declaration` of the function it decorates, and that
   * declaration carries a `function_declarator` — the grammar cut it at the `)`.
   * A `TEST(Suite, Name) { …body… }` heading has no such predecessor: it is the
   * first thing in its statement, so its previous named sibling is a comment, a
   * brace, or another `function_definition`. The `function_declarator` requirement
   * is what keeps `int x;` immediately before a `TEST` from being read as a
   * continuation.
   *
   * Node-only on purpose: it must be decidable WITHOUT `getFunctionDetails`, which
   * is null for exactly the nodes this rule is about.
   */
  /**
   * Is this `function_definition`'s return type a class DEFINITION?
   *
   * C++ has no such thing: a function cannot return a class *definition*, only a
   * class type (by name, or an elaborated `class X` with no body). So a
   * `function_definition` whose `type` field resolves to a `class_specifier` /
   * `struct_specifier` / `union_specifier` that CARRIES A BODY is the recovery's
   * invention.
   *
   * The unwrap matters: fork patch 2's `macro_prefixed_type_specifier` puts the
   * class one level down, so the `type` field is that node and the specifier is its
   * child. Requiring a body is what separates this from the legal
   * `class X f() { ... }` (an elaborated return type), which has no body and must
   * keep publishing its function.
   */
  private returnTypeIsClassDefinition(node: Node): boolean {
    const t = node.childForFieldName?.("type")
    if (!t) return false
    const spec =
      t.type === "macro_prefixed_type_specifier"
        ? (t.namedChildren ?? []).find(
            (c: any) =>
              c.type === "class_specifier" || c.type === "struct_specifier" || c.type === "union_specifier",
          )
        : t
    if (!spec) return false
    if (
      spec.type !== "class_specifier" &&
      spec.type !== "struct_specifier" &&
      spec.type !== "union_specifier"
    ) {
      return false
    }
    return (spec.namedChildren ?? []).some((c: any) => c.type === "field_declaration_list")
  }

  private isTrailingAnnotationMacro(node: Node, content: string): boolean {
    if (node.childForFieldName?.("type")) return false
    const body = this.findChild(node, "compound_statement")
    if (!body) return false
    const decl = this.findChild(node, "function_declarator")
    if (!decl || !this.findChild(decl, "parameter_list")) return false
    const bare = this.bareDeclaratorName(decl)
    if (bare === null || !this.isAllCapsName(bare)) return false
    return this.continuesADeclaration(node.startIndex, content)
  }

  /**
   * D8's discriminator, and the only formulation that held up against the corpus:
   * does this macro invocation CONTINUE the declaration in front of it?
   *
   * Everything structural was confounded by real data, and each was tried and
   * measured before being dropped:
   *
   *   * the annotation's ARGUMENT looks like a parameter type
   *     (`internal::g_gmock_mutex`), so the historical "params are typeless" test
   *     cannot see it
   *   * the body's being empty does not hold — the node CARRIES the real body
   *   * the previous named sibling is unreliable: `prevNamedSibling` is `null`
   *     throughout this grammar, and finding the predecessor by index in the
   *     parent's child list yields `declaration` for a real annotation AND for a
   *     `TEST` that happens to follow a function declaration — that version
   *     deleted every gtest heading, which is the largest single loss available
   *   * `TEST` is itself spelled in all caps, so the macro-name test cannot
   *     separate the two families
   *
   * What separates them is where the invocation SITS. An annotation is trailing:
   * it follows the parameter list (and possibly a trailing `const`/`&`/`noexcept`)
   * of the declaration it decorates. A heading is a statement in its own right.
   * So scan back over whitespace and comments; if the previous significant
   * character could END a statement, this macro OPENS one and is not an
   * annotation.
   *
   * Comments must be skipped, and that is not a refinement — the first attempt
   * did not skip them and read a `TEST` preceded by a comment ending in `)` as an
   * annotation, which is how the first version of this rule deleted the whole
   * gtest suite's worth of headings.
   */
  private continuesADeclaration(startIndex: number, content: string): boolean {
    let j = startIndex - 1
    while (j >= 0) {
      const c = content[j]
      if (c === " " || c === "\t" || c === "\r" || c === "\n") { j--; continue }
      break
    }
    if (j < 0) return false

    // If a comment sits between the macro and whatever precedes it, the macro was
    // written at STATEMENT position. This check is what makes the rest of the rule
    // safe to read backwards: the first attempt tried to skip comments while
    // scanning backwards, which cannot work — the scan meets the comment's TEXT
    // before its `//`, so a comment ending in a letter read as a continuation and
    // every `TEST` preceded by a comment was deleted.
    const tail = content.slice(Math.max(0, j - 40), startIndex)
    if (tail.indexOf("//") !== -1 || tail.indexOf("/*") !== -1) return false

    const c = content[j]
    // the end of a parameter list, or a declarator suffix
    if (c === ")" || c === "&" || c === ">" || c === "*") return true
    // a trailing return-type / specifier SUFFIX, which sits between the parameter
    // list and the annotation: `int f() const GTEST_LOCK_EXCLUDED_(mu)`. Read
    // backwards, so the word appears reversed.
    // …and the word ENDS at the character we stopped on, so the window must include
    // it. An off-by-one here reads "cons" instead of "const" and silently drops
    // every annotation written after a trailing `const` — which is the majority of
    // the gmock sites.
    const upTo = content.slice(Math.max(0, j - 12), j + 1).toLowerCase()
    let letters = ""
    for (let k = 0; k < upTo.length; k++) {
      const ch = upTo[k]
      if (ch >= "a" && ch <= "z") letters += ch
    }
    for (const kw of ["const", "noexcept", "override", "final", "mutable", "volatile"]) {
      if (letters.endsWith(kw)) return true
    }
    return false
  }

  private bareDeclaratorName(decl: Node): string | null {
    let cur: Node | null = decl
    for (let i = 0; i < 8 && cur; i++) {
      if (cur.type === "identifier" || cur.type === "field_identifier") return cur.text
      const next: Node | null = cur.childForFieldName?.("declarator") ?? null
      if (!next) {
        for (let k = 0; k < cur.namedChildCount; k++) {
          const c = cur.namedChild(k)
          if (c && (c.type === "identifier" || c.type === "field_identifier")) return c.text
        }
        return null
      }
      cur = next
    }
    return null
  }

  // #915: a bare top-level macro must not become a `variable`. Two consecutive
  // macros at file scope are recovered by the grammar as a `declaration` whose
  // "type" is itself a macro and whose terminator is MISSING
  // (`FMT_END_EXPORT` / `FMT_END_NAMESPACE` -> type_identifier + identifier +
  // MISSING `;`), and the declaration branch then names the symbol after the
  // second macro. Measured on fmt: 13 such phantoms in a 58-file draw, all bare
  // ALL-CAPS macro names (`variable FMT_END_NAMESPACE` x8, `GTEST_ATTRIBUTE_UNUSED_`
  // x2, `RUN_ALL_TESTS`, `GTEST_DEFAULT_DEATH_TEST_STYLE`, `FMT_BEGIN_EXPORT`),
  // and 0 on nlohmann-json. This is the BARE sibling of the call-shaped class
  // `isMacroFunctionShape` already suppresses.
  //
  // Three conditions, each doing real work — the first two alone would lose a
  // real symbol:
  //   * the name is ALL-CAPS            (`MAX_SIZE` stays a symbol, `MAX_SIZE;`)
  //   * the node is ERROR-RECOVERED     (a clean `MyType MAX_SIZE;` is kept,
  //                                      because its terminator is real; only
  //                                      already-broken code is affected)
  //   * it carries NO hard type         (`int MAX_SIZE` and
  //                                      `MyType *MAX_SIZE` are kept — a lone
  //                                      `type_identifier` is the grammar's
  //                                      classification of macro soup, not a type,
  //                                      the same reading `paramHasType` uses)
  private isBareMacroDeclaration(node: Node, name: string): boolean {
    if (!this.isAllCapsName(name)) return false

    let recovered = false
    const walkRecovered: Node[] = [node]
    while (walkRecovered.length > 0) {
      const m = walkRecovered.pop()!
      if (m.isMissing || m.isError) {
        recovered = true
        break
      }
      for (let i = 0; i < m.childCount; i++) {
        const c = m.child(i)
        if (c) walkRecovered.push(c)
      }
    }
    if (!recovered) return false

    const walkType: Node[] = [node]
    while (walkType.length > 0) {
      const m = walkType.pop()!
      if (
        m.type === "primitive_type" || m.type === "sized_type_specifier" ||
        m.type === "template_type" || m.type === "qualified_identifier" ||
        m.type === "dependent_type" || m.type === "decltype" ||
        m.type === "struct_specifier" || m.type === "union_specifier" ||
        m.type === "enum_specifier" || m.type === "class_specifier" ||
        m.type === "placeholder_type_specifier" || m.type === "macro_prefixed_type_specifier"
      ) {
        return false
      }
      for (let i = 0; i < m.childCount; i++) {
        const c = m.child(i)
        if (c) walkType.push(c)
      }
    }
    return true
  }

  private isAllCapsName(name: string): boolean {
    let hasUpper = false
    for (let i = 0; i < name.length; i++) {
      const c = name[i]
      if (c >= "a" && c <= "z") return false
      if (c >= "A" && c <= "Z") hasUpper = true
    }
    return hasUpper
  }

  private paramHasType(param: Node): boolean {
    // A parameter is typed iff it carries an unambiguous type node
    // (primitive/sized/template/qualified/typename/decltype/struct/union/
    // enum) or a type_identifier BESIDE a distinct declarator identifier
    // (`MyClass x`). A LONE type_identifier is the grammar's classification
    // of a bare macro-soup name (`TEST(a, b)` → type_identifier(a)) — NOT a
    // type. Accepted residual: `void F(T)` (all-caps, single abstract
    // type_identifier param) misreads as macro — near-nonexistent in real
    // code, and both sides skip identically so no edge pair can result.
    let sawHardType = false
    let sawTypeIdent = false
    let sawNameIdent = false
    const stack: Node[] = [param]
    while (stack.length > 0) {
      const m = stack.pop()!
      if (
        m.type === "primitive_type" || m.type === "sized_type_specifier" ||
        m.type === "template_type" || m.type === "qualified_identifier" ||
        m.type === "dependent_type" || m.type === "decltype" ||
        m.type === "struct_specifier" || m.type === "union_specifier" ||
        m.type === "enum_specifier"
      ) {
        sawHardType = true
        break
      }
      if (m.type === "type_identifier") sawTypeIdent = true
      if (m.type === "identifier" || m.type === "field_identifier") sawNameIdent = true
      for (let i = 0; i < m.namedChildCount; i++) {
        const c = m.namedChild(i)
        if (c) stack.push(c)
      }
    }
    return sawHardType || (sawTypeIdent && sawNameIdent)
  }

  /**
   * M60.P1 `decorators`: a declaration's modifiers, as the SOURCE SPELLINGS the
   * node carries, in source order — so a consumer reads `["static", "constexpr"]`
   * instead of reversing four booleans back into words.
   *
   * This is the declared payload field, and the `metadata` flags
   * (`isVirtual`/`isConst`/`isConstexpr`/`isStatic`) were duplicating its content
   * without ever filling it: the M60 payload-seam matrix recorded
   * `UniversalSymbol.decorators` as a DEAD emit cell for cpp while this file's own
   * documentation claimed the row was supported.
   *
   * Shared by the function and the field/variable branch, because
   * `static constexpr int kMax = 10;` carries exactly as much modifier
   * information as `virtual int area() const = 0;` and a payload field that only
   * answered for one of them is a field a consumer cannot rely on.
   *
   * A destructor and an operator overload are deliberately ABSENT: `~File` and
   * `operator==` are part of the NAME, not modifiers applied to it, and listing
   * them here would put a name in a field whose meaning is "applied to this
   * declaration".
   *
   * The scan keys off the child's TEXT and EXCLUDES the declaration's own
   * payload fields (`type`, `declarator`, `default_value`, …), not off
   * `isNamed`. The grammar is inconsistent here and both forms occur in this
   * lane's own fixtures: `virtual int area() const = 0;` exposes `virtual` as an
   * UNNAMED token, while `static constexpr int kMax = 10;` exposes `static` and
   * `constexpr` as NAMED `storage_class_specifier` / `type_qualifier` wrappers.
   * A rule that only read unnamed tokens would find the modifier on the method
   * and miss it on the field, which is the worst of both — a payload field that
   * answers sometimes.
   */
  private declarationDecorators(node: Node, declarator: Node | null = null): string[] {
    const out: string[] = []
    const MODIFIERS = new Set([
      "static", "constexpr", "const", "inline", "virtual", "explicit", "extern",
      "friend", "mutable", "thread_local", "volatile", "override", "final",
    ])
    // Fields that carry the DECLARATION's own payload. A child in one of these
    // is content the author wrote inside the declaration, so matching it against
    // a modifier word would read a VALUE as a modifier — the risk that makes an
    // `isNamed`-only rule tempting, and the reason it is wrong.
    const PAYLOAD_FIELDS = new Set([
      "type", "declarator", "default_value", "value", "initializer", "parameters",
      "body", "name", "argument", "condition", "left", "right", "operator",
    ])
    const seen = new Set<string>()
    const scan = (n: Node | null) => {
      if (!n) return
      for (let i = 0; i < n.childCount; i++) {
        const c = n.child(i)
        if (!c) continue
        const field = n.fieldNameForChild ? n.fieldNameForChild(i) : null
        if (field && PAYLOAD_FIELDS.has(field)) continue
        if (MODIFIERS.has(c.text) && !seen.has(c.text)) {
          seen.add(c.text)
          out.push(c.text)
        }
      }
    }
    scan(node)
    // The DECLARATOR carries the modifiers that belong to the function itself,
    // and they are the ones a declaration-only scan always missed: a method's
    // trailing `const` (`int sum() const`) and its `override`/`final`
    // `virtual_specifier`s are children of the `function_declarator`, not of the
    // declaration. `const` is on essentially every getter in the corpus, so a
    // rule that stopped at the declaration published `decorators: []` for all of
    // them while looking correct on `static`/`virtual`, which DO sit on the
    // declaration. Two nodes, one scan each, and the list is complete.
    scan(declarator)
    return out
  }

  /**
 * The `function_declarator` of a declaration, descending one `init_declarator`.
 *
 * ONTOLOGY `overrides`, second-order defect. `virtual bool ReportContext(const
 * Context&) = 0;` — the PURE VIRTUAL, which is how C++ spells the interface a
 * derived class implements — does not put the declarator where the shallow scan
 * looks:
 *
 *   declaration [declarator=init_declarator type=primitive_type]
 *     virtual, primitive_type "bool"
 *     init_declarator [declarator=function_declarator value=number_literal]
 *       function_declarator [declarator=identifier parameters=parameter_list]
 *
 * So `findChild(node, "function_declarator")` returned null, the signature
 * normaliser registered the base method with an EMPTY parameter list, and no
 * derived signature could ever equal it. `Finalize()` resolved only because it
 * takes no parameters and `""` matched `""` — which is why the pre-fix count on
 * `reporter.h` was 2 of 4 and both happened to be the zero-argument ones.
 *
 * Scoped to ONE level and ONE wrapper on purpose. A general "descend until you
 * find a declarator" walk would also reach through `pointer_declarator` and
 * `reference_declarator`, where the pointer/reference is part of the C++ type
 * and dropping the wrapper would make `void f(Widget&)` and `void f(Widget)`
 * hash alike — the exact defect D8 removed from the published `parameters`
 * field. `init_declarator` carries no type, so descending through it loses
 * nothing.
 */
private functionDeclaratorOf(node: Node | null): Node | null {
    if (!node) return null
    const direct = this.findChild(node, "function_declarator")
    if (direct) return direct
    const init = this.findChild(node, "init_declarator")
    return init ? this.findChild(init, "function_declarator") : null
  }

  private methodComplexityCpp(node: Node): number {
    // T1 family contract: 1 + decision points (branch constructs +
    // short-circuit operators; else adds nothing).
    const decisionTypes = new Set([
      "if_statement", "for_statement", "while_statement", "do_statement",
      "case_statement", "catch_clause", "conditional_expression",
    ])
    let c = 1
    const st: Node[] = [node]
    while (st.length) {
      const n = st.pop()!
      if (decisionTypes.has(n.type)) c++
      else if (n.type === "binary_expression") {
        const op = n.childForFieldName("operator")?.text
        if (op === "&&" || op === "||") c++
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const ch = n.namedChild(i)
        if (ch) st.push(ch)
      }
    }
    return c
  }

  /**
   * #419-D - evidence-tier classification for EVERY emitted relationship
   * (same rules as the JVM/web family).
   */
  private classifyEvidenceTier(relationships: ASTEngine.UniversalRelationship[]): void {
    for (const r of relationships) {
      const md = r.metadata ?? (r.metadata = {})
      if (md.evidenceClass) continue
      const t = String(r.type ?? "")
      const conf = typeof r.confidence === "number" ? r.confidence : 1
      if (t === "contains" || t === "exports") { md.evidenceClass = "structural"; continue }
      // M60/#910 (this round, cpp row): `#include` is now a first-class
      // `imports` edge rather than `references` + metadata.isImport, and the
      // tier follows the kind — the same rule the C lane states for the same
      // construct. Without this arm the new kind fell through to the
      // `usage_contextual` fallback below, which is the tier for a contextual
      // usage and says nothing about a module dependency.
      if (t === "imports") { md.evidenceClass = "import_based"; continue }
      if (t === "references") { md.evidenceClass = md.isImport ? "import_based" : "reference_qualified"; continue }
      // M65: `part_of` IS A FILE-LEVEL DEPENDENCY, AND IT HAD NO ARM.
      //
      // A quoted `#include` is C++'s textual-inclusion directive — the same construct family as
      // `imports` (both are `preproc_include`), separated by the WRITTEN FORM. Every row fell
      // through to the final `usage_contextual` default below, which is the tier for a
      // contextual usage: it said the row was an inference about a name when the row is a fact
      // read off a NAMED grammar node. Measured over the two-repo M65 corpus: **365 of 365
      // `part_of` rows carried `usage_contextual` and 0 carried `structural`**
      // (`validation/cpp-audit/census.json`), while `docs/analyzers/cpp.md`'s own relationship
      // table claimed `structural` for the type — a doc/code contradiction on every row it
      // emits. It is the same argument the `imports` arm above was added for: a dependency row
      // whose evidence is a directive is a module dependency, not a usage.
      if (t === "part_of") { md.evidenceClass = "structural"; continue }
      if (t === "extends" || t === "implements" || t === "overrides") {
        md.evidenceClass = conf >= 1 ? "structural" : conf >= 0.85 ? "usage_contextual" : "inferred"
        continue
      }
      if (t === "instantiates") { md.evidenceClass = "structural"; continue }
      md.evidenceClass = "usage_contextual"
    }
  }

  /**
   * M65: the PARAMETER NAMES of a function-like macro, read off the directive's own text from the
   * opening paren. This is the same shape the `preproc_function_def` branch produces (name + `any`
   * type), so a consumer cannot tell a recovered function-like macro from a parsed one.
   *
   * Deliberately simple, because a macro parameter list is not a C++ parameter list: the
   * parameters are TOKENS, not typed declarations, and the `...` of a variadic macro is a token
   * rather than a `variadic_parameter_declaration`. The scan stops at the matching close paren,
   * skips whitespace and comments, and splits on the top-level commas.
   */
  private recoveredMacroParams(line: string, from: number): ASTEngine.Parameter[] {
    const out: ASTEngine.Parameter[] = []
    let i = from
    while (i < line.length && (line[i] === " " || line[i] === "\t")) i++
    if (line[i] !== "(") return out
    i++
    let depth = 1
    let cur = ""
    const flush = (): void => {
      const t = cur.trim()
      cur = ""
      if (t === "") return
      if (t === "...") { out.push({ name: "...", type: "variadic", modifiers: [] }); return }
      out.push({ name: t, type: "any" })
    }
    for (; i < line.length && depth > 0; i++) {
      const c = line[i]
      if (c === "(") { depth++; cur += c; continue }
      if (c === ")") { depth--; if (depth === 0) { flush(); break } cur += c; continue }
      if (c === "," && depth === 1) { flush(); continue }
      cur += c
    }
    return out
  }

  /**
   * The EXPORT MARKER macro of a declaration-specifier, or `undefined`.
   *
   * The other half of `specifierTypeText`, and the reader for ONTOLOGY `exports`.
   * Both walk the same node and neither imports the other, because they answer
   * different questions — one asks what the type IS, the other asks what the
   * declaration is DECORATED with — and a node can answer both at once only if
   * both are asked. `cppExportMarker` decides whether the macro is an export
   * marker; see its comment for the measured population that forced the rule.
   */
  private specifierExportMacro(t: Node | null): string | undefined {
    if (!t || t.type !== "macro_prefixed_type_specifier") return undefined
    for (let i = 0; i < t.namedChildCount; i++) {
      const c = t.namedChild(i)
      if (c && c.type === "macro_specifier") return c.text.trim()
    }
    return undefined
  }

  /**
   * the line of the node that NAMES a relationship, 1-based, or
   * `undefined` when the site is not attributable — never a fabricated 0 and
   * never an enclosing declaration's line. The C lane carries the identical
   * helper; the contract is "call-site line or NULL" ().
   */
  private nodeLine(node: Node | null | undefined): number | undefined {
    if (!node || !node.startPosition || typeof node.startPosition.row !== "number") return undefined
    return node.startPosition.row + 1
  }

  /**
   * a type expression's start is not the line of the names inside
   * it. A specifier starts at its KEYWORD, and a wrapped declaration puts the
   * name on the following line:
   *
   *   struct          <- the specifier's start
   *   Bigint {        <- where the name is written
   *
   * The grammar's `name` field is the site when it exists; otherwise the node is.
   * (Mirror of the C lane's `nameLine`.)
   */
  private nameLine(node: Node | null | undefined): number | undefined {
    if (!node) return undefined
    const nameField =
      typeof (node as any).childForFieldName === "function" ? node.childForFieldName("name") : null
    return this.nodeLine(nameField ?? node)
  }

  private nodeToRange(node: Node) {
    // W1: `endPosition.row + 1` is one past the last line when the node ends at the START
    // of the row after its final token — which is exactly what a whole-document node does in
    // a file whose last line is terminated. A symbol ending at the start of line L does not
    // occupy L, so the end is clamped by one. Measured: every such file stored its `module`
    // symbol as `1-<line_count + 1>`, breaking the invariant `line_end <= file.line_count`.
    const endRow = node.endPosition.row + 1
    const endsAtLineStart = node.endPosition.column === 0 && endRow > 1
    const endLine = endsAtLineStart ? endRow - 1 : endRow
    return {
      startLine: node.startPosition.row + 1,
      startColumn: node.startPosition.column + 1,
      endLine,
      endColumn: node.endPosition.column + 1,
      startIndex: node.startIndex,
      endIndex: node.endIndex,
    }
  }

  private findChild(node: Node, type: string, text?: string): Node | null {
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (child && child.type === type) {
        if (text === undefined || child.text === text) return child
      }
    }
    return null
  }

  private findAllChildren(node: Node, type: string): Node[] {
    const res: Node[] = []
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (child && child.type === type) res.push(child)
    }
    return res
  }

  private childText(node: Node, type: string): string | null {
    const child = this.findChild(node, type)
    return child ? child.text : null
  }

  /**
   * The `override` / `final` `virtual_specifier` on a function declaration, or
   * null. Read from the DECLARATOR, because that is where the pinned grammar puts
   * it: measured on the fork,
   *
   *   field_declaration[declarator="go() override"]
   *     primitive_type
   *     function_declarator[declarator="go"]
   *       field_identifier
   *       parameter_list
   *       virtual_specifier "override"        <- a CHILD of the declarator
   *
   * so a declaration-level scan never fires — which is why the `decorators`
   * payload needed its own second lookup, and why override RESOLUTION ignored the
   * strongest evidence C++ offers until this round.
   */
  private functionOverrideSpecifier(declaration: Node | null): "override" | "final" | null {
    if (!declaration) return null
    const fd = declaration.type === "function_declarator" ? declaration : this.findChild(declaration, "function_declarator")
    if (!fd) return null
    for (let i = 0; i < fd.childCount; i++) {
      const c = fd.child(i)
      if (c?.type !== "virtual_specifier") continue
      const txt = String(c.text ?? "").trim()
      if (txt === "override" || txt === "final") return txt
    }
    return null
  }

  /**
   * The EXPORT attribute a declaration carries, or null. Which spelling exists is
   * a measurement, not a preference — see `docs/analyzers/cpp.md`
   * "the exports construct, measured three ways".
   *
   * Two are readable on the pinned grammar and one of them is not:
   *
   *   1. `__declspec(dllexport)` — MSVC. The grammar keeps the paren group as a
   *      `ms_declspec_modifier` node whose named children are the attribute names
   *      (`ms_declspec_modifier [__declspec ( identifier)]`), so the spelling is a
   *      node, not text.
   *   2. `__attribute__((visibility("default")))` — GCC/Clang ELF. An
   *      `attribute_specifier` holding an `argument_list` whose
   *      `call_expression` names `visibility` with a `"default"` string argument.
   *   3. `#define FOO __declspec(dllexport)` + `FOO void f();` — how both of the
   *      above are ACTUALLY used. Measured over the corpus: 11 macro definitions
   *      name `dllexport` and 0 declarations spell it inline except through one.
   *      Reading that needs macro expansion, which is a DECLARED limitation of
   *      this lane (M14-HONESTY-CONTRACT , "macro/template expansion
   *      boundaries (c, cpp, rust, hcl)"), so the macro-mediated population is
   *      reported with its count rather than resolved.
   *
   * `dllimport` is the opposite direction (this translation unit imports the
   * symbol from another module) and `visibility("hidden")` is the opposite of
   * default visibility, so neither is an export and neither is emitted.
   */
  private exportAttributeSpelling(node: Node): "declspec-dllexport" | "attribute-visibility-default" | "attribute-dllexport" | null {
    for (let i = 0; i < node.namedChildCount; i++) {
      const c = node.namedChild(i)
      if (!c) continue
      if (c.type === "ms_declspec_modifier") {
        for (let j = 0; j < c.namedChildCount; j++) {
          const a = c.namedChild(j)
          if (a?.type === "identifier" && a.text === "dllexport") return "declspec-dllexport"
        }
        continue
      }
      if (c.type === "attribute_specifier") {
        // A role walk, not a text scan: find a `visibility` CALLED with `"default"`.
        let hit = false
        const visit = (n: Node): void => {
          if (hit) return
          if (n.type === "call_expression") {
            const fn = n.childForFieldName?.("function")
            if (fn && String(fn.text ?? "").trim() === "visibility") {
              const args = n.childForFieldName?.("arguments")
              if (args) {
                for (let k = 0; k < args.namedChildCount; k++) {
                  const arg = args.namedChild(k)
                  const lit = arg?.type === "string_literal" ? arg : arg ? this.findChild(arg, "string_literal") : null
                  if (lit && stripIncludeChars(String(lit.text ?? "")).trim() === "default") { hit = true; return }
                }
              }
            }
          }
          for (let k = 0; k < n.namedChildCount; k++) { const g = n.namedChild(k); if (g) visit(g) }
        }
        visit(c)
        if (hit) return "attribute-visibility-default"
      }
      if (c.type === "attribute_declaration") {
        // The C++11 `[[...]]` SPELLING of the same two attributes, and the one the
        // STANDARD defines: `[[gnu::visibility("default")]]` and
        // `[[msvc::dllexport]]` are what a C++11-and-later author writes instead
        // of the vendor keyword forms, and GCC, Clang and MSVC all accept them.
        //
        // It is measured, not assumed. On the pinned fork:
        //
        //   attribute_declaration "[[gnu::visibility(\"default\")]]"
        //     (anon) [[            attribute_declaration
        //     attribute "gnu::visibility(\"default\")"
        //       identifier "gnu"      <- the VENDOR
        //       (anon) ::
        //       identifier "visibility" <- the ATTRIBUTE NAME (the last identifier)
        //       argument_list "(\"default\")" > string_content "default"
        //     (anon) ]]
        //
        // so the name to read is the LAST `identifier` of the `attribute` — the
        // vendor prefix is not part of it — and the argument is a `string_literal`
        // inside the `attribute`'s own `argument_list`. `[[nodiscard]]`,
        // `[[maybe_unused]]`, `[[noreturn]]` and `[[deprecated]]` are the corpus's
        // real population (285 / 9 / 8 / 6 of 308 `attribute_declaration` nodes over
        // 912 cpp files) and none of them names an export, which is why the test is
        // the attribute's NAME and not "this declaration carries an attribute".
        const hit = this.attributeRoleExport(c)
        if (hit) return hit
      }
    }
    return null
  }

  /**
   * Does an `attribute_declaration` (`[[...]]`) export its declaration?
   *
   * Returns the spelling, or null. Node walk only: the attribute's last
   * `identifier` is its name, and the argument is read from the `argument_list`
   * child rather than sliced out of the attribute's text — so a COMMENT naming
   * `visibility` and a `visibility` inside a string literal cannot produce an
   * edge, which is the whole reason this lane holds no regexes.
   */
  private attributeRoleExport(attrDecl: Node): "attribute-dllexport" | "attribute-visibility-default" | null {
    for (let i = 0; i < attrDecl.namedChildCount; i++) {
      const attr = attrDecl.namedChild(i)
      if (attr?.type !== "attribute") continue
      // the last identifier in the chain is the attribute NAME (`gnu::visibility`
      // -> `visibility`); a bare `[[nodiscard]]` is one identifier.
      let name: string | null = null
      for (let j = 0; j < attr.namedChildCount; j++) {
        const c = attr.namedChild(j)
        if (c?.type === "identifier") name = String(c.text ?? "")
      }
      if (name === "dllexport") return "attribute-dllexport"
      if (name !== "visibility") continue
      const args = this.findChild(attr, "argument_list")
      if (!args) continue
      for (let k = 0; k < args.namedChildCount; k++) {
        const arg = args.namedChild(k)
        const lit = arg?.type === "string_literal" ? arg : arg ? this.findChild(arg, "string_literal") : null
        if (lit && stripIncludeChars(String(lit.text ?? "")).trim() === "default") return "attribute-visibility-default"
      }
    }
    return null
  }

  /**
   * Is this class-scope function declaration PURE VIRTUAL — `virtual void f() = 0;`?
   *
   * Structural, because the pinned grammar has no reachable node for it. The
   * fork DOES declare a `pure_virtual_clause` rule, but reaches it only from
   * `inline_method_definition` / `constructor_or_destructor_definition` and the
   * corpus produces none of them, so the marker has to be read from the tree.
   *
   * TWO SHAPES, because the grammar produces two and they occur inside the same
   * file (measured on cpp-example: 19 of 34 sites are the first, 15 the second):
   *
   *   field_declaration [declarator=function_declarator type=primitive_type]
   *     virtual, primitive_type "bool", function_declarator …
   *     "=", number_literal "0"                       <- `0` a DIRECT child
   *
   *   declaration [declarator=init_declarator type=primitive_type]
   *     virtual, primitive_type "bool",
   *       init_declarator [declarator=function_declarator value=number_literal]
   *                                                     <- `0` nested under value
   *
   * D23: the first cut read the `=`/`0` pair off the declaration's own direct
   * children only, which is why the second shape — the one `reporter.h` and
   * `json.hpp` actually use — was never registered as an interface operation.
   * A member variable initialised to zero (`virtual int x = 0;`) is NOT a pure
   * virtual, and in both shapes the declarator must be a `function_declarator`;
   * that pairing is what separates the two. A defaulted argument (`void f(int x =
   * 0)`) puts its `=` inside the `parameter_list`, which no arm here reads.
   */
  private isPureVirtualDeclaration(declaration: Node): boolean {
    if (declaration.type !== "field_declaration" && declaration.type !== "declaration") return false
    // shape 1: the declarator IS the function declarator, so the `= 0` is direct
    const direct = declaration.childForFieldName?.("declarator")
    if (direct?.type === "function_declarator" && hasZeroLiteralChild(declaration)) return true
    // shape 2: the declarator is an `init_declarator` whose VALUE is the `0`
    for (let i = 0; i < declaration.namedChildCount; i++) {
      const c = declaration.namedChild(i)
      if (!c || c.type !== "init_declarator") continue
      const value = c.childForFieldName?.("value")
      const inner = c.childForFieldName?.("declarator")
      if (value?.type === "number_literal" && String(value.text ?? "").trim() === "0" &&
          inner?.type === "function_declarator") return true
    }
    return false
  }

  /**
   * Truth guard for `instantiates`: is this constructed-type name bound by an
   * enclosing template's parameter list?
   *
   * `new Reporter(n)` inside `template <typename Reporter> Reporter*
   * reporterCreator(...)` constructs a TYPE PARAMETER, not a class, and the
   * published row named a target no translation unit can declare — measured on
   * cpp-example as `instantiates -> Reporter` from doctest's
   * `reporterCreator<Reporter>`, next to `instantiates -> char` from
   * `new char[4]` (refused by the keyword funnel beside this call). Both are
   * fabricated rows in the sense the honesty contract cares about: they are
   * stored, compared against nothing, and unresolvable in every file.
   *
   * TWO ARMS, because the binding survives in two spellings:
   *
   *   (1) the ORDINARY shape — an ancestor `template_declaration` whose
   *       `template_parameter_list` is a real node. The walk ascends through every
   *       one of them (a nested template's inner list can bind a name an outer list
   *       does not), and the declared names come from `templateParameterNames`.
   *   (2) the RECOVERY shape — the list is displaced out of the ancestor chain
   *       entirely, left as a `< … >` frame among the preceding children of the ERROR
   *       region the grammar produced (`isTemplateParameterListFrame`), introduced by
   *       the `template` token beside it. Measured at `doctest.h:2104`: that whole
   *       file is one ERROR region, no `template_declaration` node exists for
   *       `reporterCreator`, and arm (1) can never see the binding — which is why
   *       `instantiates -> Reporter` survived this guard's first cut. Both arms ask
   *       `templateParameterNames` the same question, so the two spellings cannot
   *       drift apart.
   *
   * Arm (2) reads only nodes that START before the construction: a frame written
   * after it cannot have bound the name.
   */
  private isTemplateParameterName(node: Node, name: string): boolean {
    for (let cur: Node | null = node.parent, i = 0; cur && i < 64; i++, cur = cur.parent) {
      if (cur.type === "template_declaration") {
        const params = this.findChild(cur, "template_parameter_list")
        if (params && templateParameterNames(params).has(name)) return true
        continue
      }
      if (cur.type !== "ERROR") continue
      for (let k = 0; k < cur.childCount; k++) {
        const frame = cur.child(k)
        if (!frame || frame.startIndex >= node.startIndex) break
        if (!isTemplateParameterListFrame(frame)) continue
        if (cur.child(k - 1)?.type !== "template") continue
        if (frame.startIndex <= node.startIndex && frame.endIndex >= node.endIndex) continue
        if (templateParameterNames(frame).has(name)) return true
      }
    }
    return false
  }

  private hasDirectModifier(node: Node, modifier: string): boolean {
    for (let i = 0; i < node.childCount; i++) {
      const child = node.child(i)
      if (!child) continue
      if (child.text === modifier) return true
      if (
        (child.type === "type_qualifier" ||
          child.type === "storage_class_specifier" ||
          child.type === "virtual_specifier") &&
        child.text === modifier
      ) {
        return true
      }
    }
    // Also check inside function_declarator for virtual_specifier (override keyword)
    const funcDecl = this.findChild(node, "function_declarator")
    if (funcDecl) {
      for (let i = 0; i < funcDecl.childCount; i++) {
        const child = funcDecl.child(i)
        if (child?.type === "virtual_specifier" && child.text === modifier) return true
      }
    }
    return false
  }

  /**
   * #921 (M60): `nameNode` is the node whose text IS the declared name (the
   * qualified form returns its LAST named child, the constructor/destructor and
   * operator spellings included). The containment edge needs the line that
   * NAMES the child — a wrapped return type puts the name one or more lines
   * below the declaration's start (`void NORETURN` then `CheckFailed(…)`).
   */
  private getFunctionDetails(
    node: Node,
  ): { name: string; scope?: string; isDestructor: boolean; isOperator: boolean; nameNode: Node; declarator: Node } | null {
    // CPPD17/CPPD18 (#612 family round): the function_declarator can sit UNDER a
    // declarator wrapper, because a macro between the return type and the name
    // changes how the grammar nests the declaration. Measured in
    // `include/nlohmann/json_v3_10_5.hpp` (`binary_reader::sax_parse`):
    //
    //   JSON_HEDLEY_NON_NULL(3)
    //   bool sax_parse(const input_format_t format, …, const bool strict = true) { … }
    //     function_definition
    //       parenthesized_declarator        <- the macro's own parens, recovered
    //         function_declarator           <- the real declarator, one level down
    //
    // This lookup was DIRECT (`findChild` scans one level), with a one-level
    // pointer/reference fallback for a wrapped RETURN type. Neither reaches a
    // `parenthesized_declarator`, so this method returned null — and the caller
    // pushes the function's SYMBOL and its SCOPE out of this result, so the
    // method vanished and, with no function scope, the body's parameter reads
    // resolved OUTWARD. That is the whole of the lane's one remaining unexplained
    // edge at the nlohmann full extent (`uses binary_reader -> strict @8299`: the
    // parameter `strict` reaching `error_handler_t::strict` 8k lines away).
    // The descent is the declarator CHAIN (pointer/reference/parenthesized), the
    // same wrappers the rest of this file already unwraps for names and types, and
    // it SUBSUMES the one-level pointer/reference fallback it replaces.
    let decl = this.findChild(node, "function_declarator")
    if (!decl) {
      // ONTOLOGY `overrides`, and the SYMBOL loss under it: `init_declarator` is
      // the wrapper for `= <initialiser>`, and the place C++ writes a PURE VIRTUAL:
      //
      //   virtual bool ReportContext(const Context& context) = 0;
      //     declaration [declarator=init_declarator type=primitive_type]
      //       init_declarator [declarator=function_declarator value=number_literal]
      //
      // `init_declarator` was missing from this list, so the lookup missed the
      // declarator and `getFunctionDetails` returned null — and the caller takes
      // the function's SYMBOL and its SCOPE out of this result, so a pure virtual
      // was published nowhere at all. Measured on the two pinned C++ corpora
      // (`cpp-sample/include/benchmark/reporter.h`): `BenchmarkReporter` published
      // `ReportRunsConfig`, `Finalize`, `List` and nine more, and NOT
      // `ReportContext` or `ReportRuns` — the two members that are the interface.
      // The base is then absent from the virtual registry, so the derived
      // `bool ReportContext(const Context&) override;` has nothing to match.
      //
      // It belongs here, and the three wrappers below stay, because
      // `init_declarator` carries no TYPE: descending through it loses nothing,
      // whereas descending through `pointer_declarator` or `reference_declarator`
      // would drop the pointer/reference that is part of the C++ type. The
      // `= 0` is a `value` field, not a declarator, so it is not followed.
      const WRAPPERS = ["init_declarator", "pointer_declarator", "reference_declarator", "parenthesized_declarator"]
      let cur: Node | null = null
      for (const w of WRAPPERS) { cur = this.findChild(node, w); if (cur) break }
      const enterRecovery = !!this.findChild(node, "compound_statement") || this.recoveryStatesType(cur)
      for (let i = 0; cur && i < 8; i++) {
        const found = this.firstDeclaratorIn(cur, enterRecovery)
        if (found) { decl = found; break }
        let next: Node | null = null
        for (const w of WRAPPERS) { next = this.findChild(cur, w); if (next) break }
        cur = next
      }
    }

    if (!decl) return null

    // CPPD17 (#612 family round): the NAME can be WRAPPED one declarator down.
    // The grammar keeps `function_declarator` direct under the definition but
    // routes a parenthesized NAME through its declarator field:
    //
    //   bool parse_result(const bool strict = true) { … }
    //     function_declarator[declarator: field_identifier parse_result, …]
    //   bool (parse_result)(const bool strict = true) { … }
    //     function_declarator[declarator: parenthesized_declarator[field_identifier], …]
    //
    // The lookups below scan the declarator's DIRECT named children, so the
    // wrapped spelling found no name at all and this method returned null — and
    // with it went the method's SYMBOL *and*, because the caller pushes the
    // function scope out of this result, the function scope itself. Measured on
    // the nlohmann-json full extent (496 files, the first .cpp-inclusive run):
    // `include/nlohmann/json_v3_10_5.hpp` declares its readers this way, and with
    // no scope there is no function-local roster for the body's reads to consult,
    // so every parameter read resolved OUTWARD — the lane's one remaining
    // unexplained edge, `uses binary_reader -> strict @8299` (the parameter
    // `strict` reaching the namespace-scope enumerator `error_handler_t::strict`
    // 8k lines away). Minimal reproduction, same defect on both spellings:
    // fixture-shaped `bool parse_result(const bool strict = true)` publishes the
    // symbol and binds the parameter; `bool (parse_result)(…)` published neither.
    // The descent is the declarator CHAIN only (parenthesized wrappers; repeated
    // spelling `((name))` cannot recurse more than a few levels) and stops at the
    // same five name kinds, so qualified/operator/destructor spellings keep the
    // handling below unchanged.
    let nameNode: Node | null = null
    {
      let cur: Node | null = decl
      for (let i = 0; cur && i < 8; i++) {
        nameNode =
          this.findChild(cur, "identifier") ||
          this.findChild(cur, "field_identifier") ||
          this.findChild(cur, "destructor_name") ||
          this.findChild(cur, "operator_name") ||
          this.findChild(cur, "qualified_identifier")
        if (nameNode) break
        cur = this.findChild(cur, "parenthesized_declarator")
      }
    }

    if (!nameNode) return null
    // #921: the node the returned name was READ FROM, kept so the caller can ask
    // the tree (not a text search) where the name is written.
    let namedNode: Node = nameNode

    let name = nameNode.text
    let scope: string | undefined = undefined
    let isDestructor = nameNode.type === "destructor_name" || name.startsWith("~")
    let isOperator = nameNode.type === "operator_name" || name.startsWith("operator")

    // D1, FUNCTION-NAME GATE. The declared-name choke point above cannot reach a
    // function's own name (this method reads the declarator directly), so the
    // same impossibility is enforced here: a function's name is an identifier,
    // and C++ has no identifier spelled with a keyword. Measured `noexcept` as a
    // published `function` symbol. `operator=`, `operator()` and every other
    // operator overload are ordinary names and pass — the set is an exact-match
    // test, and `operator` alone is in it precisely because nothing declares it.
    if (!isCppSpelledName(name)) return null

    if (nameNode.type === "qualified_identifier") {
      // #924: the name is the deepest qualifier's LAST segment, and a segment
      // above it is an OWNER only when a real `::` token joins them — a
      // misplaced return type rejoined to the name by the grammar is neither a
      // name nor a scope. See `qualifiedDeclaratorLeaf`.
      const parts = qualifiedDeclaratorLeaf(nameNode)
      const actualNameNode = parts?.nameNode ?? nameNode.namedChild(nameNode.namedChildCount - 1)
      const scopeQid: Node | null = parts?.scopeQid ?? null
      let scopeNode: Node | null = null
      for (let i = 0; scopeQid && i < scopeQid.namedChildCount - 1; i++) {
        const c = scopeQid.namedChild(i)
        if (c && (c.type === "namespace_identifier" || c.type === "type_identifier" || c.type === "identifier")) {
          scopeNode = c
          break
        }
        // `Registry<T>::add` — the scope is a template_type (`Registry<T>`);
        // use its underlying type name so template method definitions resolve
        // their owner correctly (instead of leaking to the namespace).
        if (c && c.type === "template_type") {
          const tname = c.childForFieldName("name") || this.findChild(c, "type_identifier")
          if (tname) {
            scopeNode = tname
            break
          }
        }
      }
      // Defensive fallback (unreachable after the descent above — the
      // deepest qualifier's first child is always a scope leaf): keep the
      // scope empty rather than guessing.
      const firstChild = scopeQid?.namedChild(0)
      if (!scopeNode && firstChild && firstChild.type === "qualified_identifier") {
        scopeNode = firstChild
      }

      if (actualNameNode) {
        name = actualNameNode.text
        namedNode = actualNameNode
        if (scopeNode) scope = scopeNode.text
        if (actualNameNode.type === "destructor_name" || name.startsWith("~")) isDestructor = true
        if (actualNameNode.type === "operator_name" || name.startsWith("operator")) isOperator = true
      }
    }

    // ★ V3 (#924 NAME SURFACE, cpp) — THE DERIVATION RULE, and the one place it can live.
    // `name` at this point is `nameNode.text` (or `actualNameNode.text` on the qualified
    // branch), i.e. a SOURCE SLICE taken from the node the descent landed on. That is a
    // NAME only when the tree actually named a function. MEASURED DEFECT this declines:
    // `nlohmann-json/include/nlohmann/detail/input/input_adapters.hpp` has a
    // `#if defined(__cpp_lib_concepts) …` block INSIDE a class body whose recovered
    // `declaration` made the pre-fix analyzer publish a METHOD whose name was
    // `"sized_sentinel_for<SentinelType, IteratorType>"` — a TEMPLATE-ID with a space
    // where the argument comma is, which no consumer can ever match.
    // Declining here is the same discipline as #924's callee rule (a callee the language
    // cannot spell emits no edge) and D21's unnamed scope (an unnamed scope publishes no
    // symbol): an unnamed construct has no name, and inventing one from source text is
    // the fabrication the lane's gates exist to prevent.
    if (!isPublishableFunctionName(name)) return null
    return { name, scope, isDestructor, isOperator, nameNode: namedNode, declarator: decl }
  }

  /**
   * The FIRST `function_declarator` in DOCUMENT order under a declarator wrapper.
   * `findChild` scans one level, and inside a recovered head the wrapper's DIRECT
   * children can hold a DECOY the recovery read out of a mem-initializer, while the
   * declarator the source wrote sits one level deeper, in the grammar's own ERROR:
   *
   *   JSON_HEDLEY_NON_NULL(3)
   *   invalid_iterator(int id_, const char* what_arg) : exception(id_, what_arg) {}
   *     function_definition[type: JSON_HEDLEY_NON_NULL]
   *       parenthesized_declarator            <- the macro's own parens
   *         ERROR                             <- the recovery
   *           number_literal(3)
   *           function_declarator(invalid_iterator)   <- the DECLARED name
   *         function_declarator(exception)            <- the base ctor CALL
   *
   * The recovery writes them in source order, so the first is the declared name;
   * taking the direct child instead published `method invalid_iterator.exception` —
   * a member named after the class's own BASE, with no parameters and a body it
   * does not have, while the constructor itself stayed unpublished. Depth is bounded
   * and the descent stays inside declarator wrappers, so a declarator inside the
   * function's BODY can never be reached.
   *
   * `enterRecovery` gates the descent into an ERROR, and the caller sets it from the
   * declaration's own evidence: a body, or a TYPE in the recovery. The same recovery
   * wraps a macro INVOCATION in the macro's parens, and there the ERROR holds an
   * EXPRESSION, not a declarator — `CHECK(p3.getHairColor() == "blue");` inside a
   * test macro's body recovers with the CALL's own `function_declarator`, and reading
   * it published a method nobody declared.
   */
  private firstDeclaratorIn(container: Node, enterRecovery: boolean, depth = 0): Node | null {
    if (depth > 6) return null
    for (let i = 0; i < container.namedChildCount; i++) {
      const c = container.namedChild(i)
      if (!c) continue
      if (c.type === "function_declarator") return c
      if (c.type.endsWith("declarator")) {
        const inner = this.firstDeclaratorIn(c, enterRecovery, depth + 1)
        if (inner) return inner
      } else if (enterRecovery && c.type === "ERROR") {
        const inner = this.firstDeclaratorIn(c, enterRecovery, depth + 1)
        if (inner) return inner
      }
    }
    return null
  }

  /**
   * The other half of the declaration test for entering a recovery: does the wrapper
   * the macro left behind STATE A TYPE? That is what separates the declaration the
   * recovery swallowed from a macro INVOCATION, and the two are one node type apart:
   *
   *   JSON_HEDLEY_RETURNS_NON_NULL            CHECK(p3.getHairColor() == "blue");
   *   char* to_chars(…)                       //  field_declaration
   *     parenthesized_declarator                parenthesized_declarator
   *       ERROR                                   ERROR
   *         identifier(JSON_HEDLEY_…)               identifier(p3)
   *         primitive_type(char)   <- the TYPE      function_declarator(getHairColor)
   *         pointer_declarator       <-    (the call, no parameters)
   *
   * `char` is the discriminator: only a declaration of something states a type before
   * its declarator, and `recoveredTypeSpelling` reads it with the same narrowness the
   * return-type arm uses.
   */
  private recoveryStatesType(wrapper: Node | null): boolean {
    if (!wrapper) return false
    for (let i = 0; i < wrapper.namedChildCount; i++) {
      const c = wrapper.namedChild(i)
      if (c && c.type === "ERROR" && this.recoveredTypeSpelling(c)) return true
    }
    return false
  }

  /**
   * D17's premise test: did the recovery leave material BETWEEN the decorator and
   * the declarator? A decorated head does — the macro's own parens, or an ERROR
   * holding the displaced type — while `HANDLE Open();` does not, and only the
   * first can be a decorator. Stops at the declarator, so an unrelated ERROR inside
   * the function's BODY cannot make a type look decorated.
   */
  private recoveredDecoratorHead(node: Node, declarator: Node | null): boolean {
    for (let i = 0; i < node.namedChildCount; i++) {
      const c = node.namedChild(i)
      if (!c || (declarator && c.startIndex > declarator.startIndex)) break
      if (c.type === "ERROR" || c.type === "parenthesized_declarator") return true
    }
    return false
  }

  /**
   * D18 arm B: the return type the recovery DISPLACED out of the `type` field,
   * visible as material between the decorator and the declarator:
   *
   *   JSON_HEDLEY_NON_NULL(1)                 JSON_HEDLEY_WARN_UNUSED_RESULT
   *   void grisu2(char* buf, …)                 constexpr bool is_primitive() const
   *     ERROR[number_literal(1),                  type_qualifier(constexpr)
   *           primitive_type(void)]               ERROR[identifier(bool)]
   *
   * The type is the LAST type the recovery left before the declarator, read
   * OUTWARD from the declarator (its own ERROR first, then each enclosing node up
   * to the declaration) so the nearest evidence wins. Returns undefined when the
   * recovery left no type at all — a constructor's decorated head, where the ERROR
   * holds only the macro's argument and the declarator.
   */
  private displacedReturnType(node: Node, declarator: Node | null): string | undefined {
    if (!declarator) return undefined
    let cur: Node | null = declarator
    for (let depth = 0; cur && depth < 8; depth++) {
      const parent: Node | null = cur.parent
      if (!parent) break
      // The walk is bounded by the DECLARATION's span, not by node identity: a
      // `Node` handle is not reference-stable in this binding (the `child !== body`
      // lesson this file already records), so `parent === node` compared two fresh
      // handles and never fired — measured on `exceptions.hpp:233`, where the walk
      // left the constructor, crossed into the class, and published the CLASS NAME
      // as the constructor's return type.
      if (parent.startIndex < node.startIndex || parent.endIndex > node.endIndex) break
      let found: string | undefined = undefined
      for (let i = 0; i < parent.namedChildCount; i++) {
        const c = parent.namedChild(i)
        if (!c || c.startIndex >= declarator.startIndex) break
        const spelling = this.recoveredTypeSpelling(c)
        if (spelling) found = spelling
      }
      if (found) return found
      cur = parent
    }
    return undefined
  }

  /**
   * The type ONE recovered node states, or undefined when it states none.
   *
   * A bare `identifier` counts only when the ERROR holds exactly one named child,
   * the same narrowness `recoveredDeclaredName` uses for a displaced NAME: `bool`
   * and `T` arrive that way (the recovery does not classify them as types), and
   * anything richer is the recovery's own soup rather than a type. A macro
   * spelling never counts — the decorator is not the type it decorates, which is
   * the whole point of the arm.
   */
  private recoveredTypeSpelling(n: Node, depth = 0): string | undefined {
    if (depth > 6 || n.type === "function_declarator") return undefined
    if (n.type === "ERROR") {
      if (n.namedChildCount === 1) {
        const only = n.namedChild(0)
        if (only && only.type === "identifier") {
          const single = collapseSpaces(only.text)
          return single && !isMacroSpelling(single) ? single : undefined
        }
      }
      let found: string | undefined = undefined
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (!c || c.type === "function_declarator") break
        const spelling = this.recoveredTypeSpelling(c, depth + 1)
        if (spelling) found = spelling
      }
      return found
    }
    if (
      n.type === "primitive_type" || n.type === "sized_type_specifier" ||
      n.type === "template_type" || n.type === "qualified_identifier" ||
      n.type === "dependent_type" || n.type === "decltype" ||
      n.type === "struct_specifier" || n.type === "union_specifier" ||
      n.type === "enum_specifier" || n.type === "placeholder_type_specifier" ||
      n.type === "macro_prefixed_type_specifier" || n.type === "type_identifier"
    ) {
      // `specifierTypeText` is for the SPECIFIER alone (its children are the decorator
      // and one type); every other node here states its type in its own TEXT, where the
      // `::` of a qualified name is an unnamed token a children-join would drop.
      const text = n.type === "macro_prefixed_type_specifier" ? (specifierTypeText(n) ?? "") : collapseSpaces(n.text)
      return text && !isMacroSpelling(text) ? text : undefined
    }
    return undefined
  }

  // ≡ /^[A-Za-z_]\w*$/ (zero-regex helper, M49 closure wave) — full-string
  // identifier shape: letter/underscore head, word-class tail. CGD19 class:
  // recovery-artifact type names (qualified, templated, mangled) fail this
  // and emit no edge.
  private isPlainIdentifier(s: string): boolean {
    if (s.length === 0) return false
    const c0 = s.charCodeAt(0)
    const firstOk = (c0 >= 65 && c0 <= 90) || (c0 >= 97 && c0 <= 122) || c0 === 95
    if (!firstOk) return false
    for (let i = 1; i < s.length; i++) {
      const c = s.charCodeAt(i)
      const ok = (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 95
      if (!ok) return false
    }
    return true
  }

  private buildFullName(scopeStack: any[], name: string): string {
    const parts: string[] = []
    for (let i = 0; i < scopeStack.length; i++) {
      if (scopeStack[i].kind === ASTEngine.SymbolKind.Namespace) {
        parts.push(scopeStack[i].name)
      }
    }
    parts.push(name)
    return parts.join("::")
  }
}
