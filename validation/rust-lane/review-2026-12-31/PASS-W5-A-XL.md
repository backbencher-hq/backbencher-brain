# PASS-W5-A-XL — Rust cross-language card/dup/label audit and C/C++/C#/ObjC counterparts (wave 5)

Worktree: `.agents/worktrees/rust-wave5-2026-12-31` (branch `rust-wave5-2026-12-31`,
base main `3eedca9df`).
Date: 2026-12-31. Read-only: no src edits; probes `.tmp-probes/probe-w5{a..l}.ts`.

**Worktree state note:** the tree changed under the audit; the lead landed the X-11/X-03
work while I probed. COMMITTED HEAD is now `da01db896` (ledger) over `f1a2bca30` (gRPC
ambiguity refusal + tonic/proto-package gates), `bdf90a26f` (docs X-10), `9fa219d8d`
(X-09 cardinality per key). After that, the lead's live edit `M src/ast/bridge-extract.ts`
implements the C# `EntryPoint` fix (RUST-W5-X-01, uncommitted at audit end). Findings
below were re-checked on the committed tree; where a row says "uncommitted" it was true at
first read and is now committed unless noted. I made no source edits; only this report is
untracked.

## 1. Wave-4 fixes re-verified (X-01..X-08)

| Fix | Verdict | Probe evidence |
|---|---|---|
| X-01 tonic `#[tonic::async_trait]` marker | **FIXED, holds** | `probe-w5a`: real server emits `defines POST /Greeter/SayHello`; no-attr → 0; tonic call in body only → 0; `// tonic` comment + `impl Display` → 0; inner `/* tonic */` → 0. Also `#[tokio::test]`/std traits not marked (probe-w4n showed `Parser` earlier — re-checked with current code: `STD_TRAITS` includes `Parser`, `Handler`, `Service`). |
| X-02 `*Client<…>`/`tonic` evidence | **FIXED, holds** | `probe-w5a`: `HelloClient<Channel>` → request; `DbClient<Pool>` → 0; `RedisClient::connect` → 0; `tonic::transport::Channel` as a plain receiver type → 0; `HelloClient::connect("http://…")` → request. |
| X-03 `grpcKeyMatches` package equality | **FIXED (qualified equality + bare ambiguity), committed `f1a2bca30`** | `probe-w5b`: `a.Hello/SayHello` vs `b.Hello/SayHello` = false; two protos `a`+`b` + Go `/b.Hello` → only `/b.Hello` pair. `probe-w5l` on committed HEAD after `f1a2bca30`: two same-leaf protos + bare rust request → `[]`; one proto → pairs; two protos + Go `/b.Hello` → only `/b.Hello`. (Before `f1a2bca30` the bare-request half returned two links, `probe-w5k`.) |
| X-04 actix/warp verb on AST node | **FIXED, holds** | `probe-w5a`: `web::resource("/get").route(web::post().to(h))` → `POST /get`; warp `path("get").and(warp::post())` → `POST /get`; warp get → `GET /a/b`; actix `.to(h)` with no verb → `* /c` (wildcard, no fabricated GET). |
| X-05 subprocess whitespace/existence | **FIXED for whitespace + absent file via knownFiles; residual echo** | `probe-w5b`: `python scripts/tool.py` command string **refused** (no fact); `scripts/tool.py` fact; `scripts/missing.py` fact but `knownFiles={scripts/tool.py}` drops the link (`probe-w5h`). Residual: `Command::new("echo").arg("hello.py")` still emits a `subprocess` fact (probe-w5b/`probe-w5e`); the code comment says a bare `hello.py` of a non-path program is "still a file name" — an `echo` argument is not a spawned script. |
| X-06 broker broker-evidence gate | **FIXED for bare receivers; residual on import text** | `probe-w5c`: no-import generic `tx.send`/`bus.subscribe` → 0; `ch.send("stop")` on a channel receiver → 0. Residual: `hasBrokerImport` tests `root.text`, so a **comment** or string naming `rdkafka` in the file re-enables `tx.send("hello")` → `message-contract` fact (`probe-w5c`/`w5i`: `// uses rdkafka` + mpsc `tx.send("hello")` → `requests:hello`). |
| X-07 build.rs ghost proto | **FIXED via knownFiles when linking; fact kept** | `probe-w5h`: raw facts include `gen:proto/ghost.proto`; `knownFiles={proto/users.proto}` → only `gen:proto/users.proto` link. Same mechanism as X-05. |
| X-08 clientVars scope | **FIXED for cross-fn/shadow/qualified ctor; residual reassignment** | `probe-w5i`: `let c = reqwest::Client::new()` in fn a, `c.get` in fn b (`c: &Widget`) → none; `db::Client::new` → none; block shadowing same fn → none; `c = other(); c.get(...)` still emits `GET /api/5` (no assignment invalidation). |

## 2. X-09 cardinality on current main vs branch

**On `main` (`3eedca9df`): OPEN — still per-group.** `git show main:src/ast/bridge-contract.ts`
has `let pairCount = 0` before the `defs × reqs` loop and `const card = pairCount <= 1 ? "1:1" : "M:N"`
inside; the group key for `http-contract` is mechanism-only (`:527`), so two independent route
keys give the second `M:N`. Probe `probe-w5o` (wave 4) reproduced on main state:
`GET /a → 1:1, GET /b → M:N`.

**On the wave-5 branch (committed `9fa219d8d`, verified current file):** FIXED —
`groupPairs` + `bucketCounts` keyed `mechanism|contractKey`. `probe-w5c9` (current tree):
two independent keys → both `1:1`; one pattern key with two concrete requests → both `M:N`.
This is the correct semantics. `probe-w5o` was a wave-4 artifact; current main does not
have it yet (only the branch), so **X-09 is OPEN on main until 9fa219d8d merges**.

## 3. X-11 — gate coverage: exact snippets to add

Gate edits are NOW COMMITTED (`f1a2bca30`):
- `verify-bridge-langs.mts`: Rust positive adds `#[tonic::async_trait] impl Greeter for
  GreeterService { async fn say_hello }` + `HelloClient<Channel>` client expects; negative
  adds `// tonic` + `impl Display for Foo` and `DbClient<Pool>`. Verified by probe:
  emits `defines POST /Greeter/SayHello` and `requests POST /Hello/SayHello`, negative 0.
- `verify-bridge-schema.mts`: proto package route check (`POST /hello.v1.Hello/SayHello`)
  and the new negative block for `grpcKeyMatches` + the two-same-leaf bare-request check
  (`gRPC: bare request pairs at most one of two same-leaf qualified definitions`).

**Still missing (add):** a paired **link** assertion in `verify-bridge-contract.mts` (it only
checks `Rust ↔ TypeScript HTTP`, `Rust ↔ C FFI`, `Rust → Python subprocess`; no tonic/grpc
link and no proto→Rust link). Proposed snippet in the fixtures section of the fixture stack
or as a `pairBridgeFacts` unit block:

```ts
// verify-bridge-contract.mts — after the existing Rust checks (line ~112)
{
  const { pairBridgeFacts } = await import(join(ROOT, "src/ast/bridge-contract.ts"))
  const mk = (id: string, lang: string, role: string, key: string, file: string) => ({ id, language: lang, fact: {
    mechanism: "http-contract", role, evidenceKind: "ast", certainty: "declared",
    from: { kind: "file", name: id, file }, to: { kind: "route", name: key.split(" ")[1], method: key.split(" ")[0], file },
    contractKey: key, sourceLanguage: lang } })
  const grpcPairs = pairBridgeFacts([
    mk("proto", "protobuf", "defines", "POST /acme.v1.Hello/SayHello", "hello.proto"),
    mk("srv", "rust", "defines", "POST /Hello/SayHello", "server.rs"),
    mk("cli", "rust", "requests", "POST /Hello/SayHello", "client.rs"),
  ] as any)
  check("Rust tonic client ↔ proto gRPC link", grpcPairs.some((p) => p.defineLanguage === "protobuf" && p.requestLanguage === "rust" && p.contractKey === "POST /acme.v1.Hello/SayHello"), JSON.stringify(grpcPairs))
}
```

(And in `verify-bridge-langs.mts` the negative is already covered; a `DbClient` negative is
covered; `#[tonic::async_trait]`-less server is covered by the negative `impl Display` only
indirectly — add an explicit `impl Greeter for S { async fn say_hello(&self) {} }` (no attr)
negative assertion: `facts.every(f => f.contractKey !== "POST /Greeter/SayHello")` for that
snippet if a separate negative case is wanted.)

## 4. C/C++/C#/Objective-C/cgo/zig counterparts — pairing works both directions

`probe-w5f`/`probe-w5g`/`probe-w5i` through real `pairBridgeFacts`:
- Rust `#[no_mangle] fn add_numbers` ↔ C definition → `ffi rust↔c 1:1`; ↔ C++
  `extern "C"` → `rust↔cpp 1:1`; ↔ Objective-C C function → `rust↔objective-c 1:1`;
  ↔ C# `[DllImport("native")] add_numbers` → `rust↔csharp 1:1`; ↔ Go cgo `//export add_numbers`
  → `go↔rust 1:1`; ↔ Zig `export fn add_numbers` → `zig↔rust 1:1`.
- Rust `#[export_name = "renamed_c"]` → key `renamed_c`; C/ObjC definition of `renamed_c`
  pairs (`probe-w5f`). `#[no_mangle] pub static GLOBAL` key `GLOBAL` (C globals are NOT
  emitted by the C extractor, so no pair — see below).
- Rust `extern "C" { fn c_hash; static C_KEY; }` → keys `c_hash`, `C_KEY`; `c_hash` pairs with
  a C definition `void c_hash(...)` (`probe-w5f`). Both directions pair (binds are symmetric).
- **Residual gaps found:**
  1. **C# `EntryPoint=`** (`RUST-W5-X-01`) — the lead's live edit at audit time adds it to
     `extractCSharpDllImport`; verified against the worktree file (uncommitted at 06:16,
     `M src/ast/bridge-extract.ts`): `[DllImport("native", EntryPoint="c_hash")] ... Hash(...)`
     now emits key `c_hash` and pairs with Rust `extern "C" { fn c_hash; }` (probe-w5g:
     `csharp↔rust: c_hash` and `add_numbers`); before the edit it keyed on `Hash` and
     `c_hash` did not pair. **Commit state at audit end: NOT committed** (HEAD
     `da01db896` has 0 `EntryPoint` occurrences; the worktree has 6). Add a gate case for
     `EntryPoint` to `verify-bridge-langs.mts` (C# section) — currently untested.
  2. **C globals / statics**: `extractCFunctions` (`:1482-1545`) emits only
     `function_definition`; a C `int TOKEN` / `void c_hash` static export has no fact, so the
     Rust `#[no_mangle] pub static GLOBAL_VAR` and `extern "C" { pub static C_KEY }` facts
     have no C counterpart (`probe-w5j`: rust `GLOBAL_VAR` + C `int TOKEN` → no pair; rust
     `BROKEN` + C `int BROKEN` → no pair). This is a C-side gap, documented as "C/C++
     (`extern "C"` functions)" only; a Rust static export is not pairable.
  3. **Rust `#[no_mangle] pub static`** emitted as `ffi/binds` key `GLOBAL_VAR` — correct ABI
     name; only the C side lacks statics.
  4. C# `LibraryImport` with `EntryPoint` same issue.

## 5. X-10 docs — exact stale lines

`docs/analyzers/rust.md` (current HEAD `bdf90a26f` already updated `build.rs` and tonic
sentences; still stale):
- Line 280-282: "Not covered today: `include!(env!("OUT_DIR"))` generated-code and bare
  `x.rs` generated names without a banner, and `#[link(name = "…")]` library facts." —
  matches code (build.rs now covered; `.pb.rs` covered). **OK now.**
- `docs/CROSS-LANGUAGE-BRIDGE-CONTRACT.md`:
  - Line 130-131: "Rust (routes, requests, subprocess, FFI)." — **stale**: Rust also emits
    `message-contract` (broker, line 155 says so) and `http-contract` gRPC and
    `generated-code`; update to "Rust (routes, requests, subprocess, FFI, gRPC,
    message-contract, generated-code)".
  - Line 86: "`generated-code` and `schema-contract` self-pair from → to." — **stale**:
    `schema-contract` is now a JOIN (schema `defines` × consumer `requests`, and the
    `schemaRouteDefs × httpRequests` route join), see `bridge-contract.ts` `:551-570, 690+`.
    Update to say schema-contract joins `defines` × `requests` on the contract key (and route
    definitions against http-contract requests), while `generated-code` self-pairs.
  - Line 78-79: "`M:N` when several do" — with the per-key fix (`9fa219d8d`) this is accurate
    for the bucket; leave or clarify "per contract key (mechanism + define key)".
- `docs/analyzers/rust.md` line 275-277 still states the pairing accepts a qualified-vs-bare
  match "so a Rust client/server pairs with the proto definition" — with the committed
  ambiguity refusal (`f1a2bca30`) a bare request does NOT pair when two qualified definitions
  share the leaf; add "when the service leaf is unambiguous (one qualified definition)".

## 6. Residual findings (not part of X-01..X-11)

- **RUST-W5-X-02 (Low, gate gap):** no paired-link check for proto/Rust gRPC in
  `verify-bridge-contract.mts` (see section 3 snippet); the schema gate's new ambiguity
  block is a unit check only, not a stored-store link.
- **RUST-W5-X-03 (Low, gate gap):** C# `EntryPoint` is untested; add a case to
  `verify-bridge-langs.mts` C# positive/negative.
- **RUST-W5-X-04 (Info, path):** `verifiy-bridge-contract.mts` fixture has no proto/tonic
  Rust files, so end-to-end through indexing is not exercised (only pairBridgeFacts units);
  adding `rust/src/server.rs` + `client.rs` + `hello.proto` to
  `validation/cross-language-fixtures/bridge-contract/` would exercise the store path. Note
  that the fixture `rust/src/lib.rs` already has a `#[get]`, `reqwest::get`, `Command::new`,
  `#[no_mangle]` but no tonic.
- **RUST-W5-X-05 (Info):** `hasBrokerImport` reads `root.text` (comment/string incl.), so a
  comment `// uses rdkafka` re-enables generic `tx.send("hello")`; restrict to actual
  `use` declarations (`import` nodes) — probe `probe-w5i`.
- **RUST-W5-X-06 (Info):** `Command::new("echo").arg("hello.py")` still emits a subprocess
  fact; the guard only refuses whitespace. Require the program literal to be an
  interpreter/shell (`python`, `python3`, `node`, `sh`, `bash`, …) or the literal to be the
  first `.arg` path of a program that is not `echo`/`printf` etc. — or mark non-interpreter
  programs `candidate`.
- **RUST-W5-X-07 (Info):** `c = other()` reassignment doesn't clear `clientVarsOf`; add an
  `assignment_expression` handler that deletes the LHS identifier when the RHS is not a
  client constructor (`bridge-extract.ts:3109-3118`).
- **RUST-W5-X-08 (Info):** C/C++ extractor has no global/static-variable exports; Rust
  `#[no_mangle] pub static` facts never pair. Either add C variable-definition facts
  (`declaration`/`init_declarator` at file scope non-static) or document the limit in rust.md.

## 7. Summary

- X-01/02/04/05/06/07/08 fixes hold on the committed wave-5 tree (`da01db896`); residuals
  remain for X-05 echo, X-06 comment-text broker evidence and X-08 reassignment.
- **X-09: FIXED on the wave-5 branch (`9fa219d8d`); still OPEN on `main` (`3eedca9df`)** —
  main still has the per-group `pairCount`; the branch has `groupPairs`/`bucketCounts` and
  probes show per-key cardinality correct. It becomes fixed on main only when the branch
  merges.
- **X-10: docs commit `bdf90a26f` fixed the rust.md build.rs/tonic wording; the contract
  doc is still stale at lines 86 and 130-131 (and rust.md 275-277 lacks the
  unambiguous-leaf caveat).**
- **X-11: tonic + proto-package gate cases are committed (`f1a2bca30`); the one remaining
  X-11 gap is the paired-link assertion in `verify-bridge-contract.mts` (snippet in §3).**
- X-03 second half (ambiguity suppression when two qualified defs share a leaf) is
  committed in `f1a2bca30`; verified working (`probe-w5l`: `[]` for two same-leaf protos +
  one bare Rust request; pairs when the leaf is unambiguous).
- C/C++/C#/ObjC/cgo/zig ↔ Rust FFI pairing works in both directions for functions and
  Rust `#[export_name]` keys; C# `EntryPoint=` was mis-keyed (found here, fixed by the
  lead's live worktree edit, verified c_hash pairs; **still uncommitted** at audit end)
  and C globals/statics have no fact (`RUST-W5-X-01`, `RUST-W5-X-08`).

---

## 8. Wave-5-resume design notes (X-08, X-07, X-04) — 2026-12-31 11:xx

Read-only design + probes (`.tmp-probes/probe-w6{a..h}.ts`). No src edits.

### 8.1 RUST-W5-X-08 — C/C++ file-scope variable exports (minimal change)

**Current state:** `extractCFunctions` (`src/ast/bridge-extract.ts:1482-1565`) walks only
`function_definition` (`:1501`, `:1543`), so `int GLOBAL_VAR = 1;` emits nothing
(probe-w6c: C `int GLOBAL_VAR`, `int fn` → only `ffi/binds:fn`; C++/ObjC → nothing). The
C++ `extern "C"` arm (`bridge-extract-langs.ts:846-865`) only reads `function_definition`
/ `declaration` via `field(node, "declarator")` + `calleeNameFromDecl`, so a C++ variable
in a linkage specification also produces nothing.

**C grammar shapes (probe-w6e/w6g/w6h):**
- `int GLOBAL_VAR = 1;` → root child `declaration`; children: `primitive_type:int`,
  `init_declarator:GLOBAL_VAR = 1`, `;`; `declaration.childForFieldName("declarator")` is
  `init_declarator` whose `childForFieldName("declarator")` is `identifier:GLOBAL_VAR` and
  `childForFieldName("value")` is the initializer.
- `int TWO = 2, THREE = 3;` → ONE `declaration` with TWO `init_declarator` children; the
  field `declarator` is only the first. Walk `childNodes(declaration)` for
  `init_declarator` / bare `identifier` declarators to get all names.
- `int DECL_ONLY;` → `declaration` with `identifier:DECL_ONLY` child (no init_declarator).
- `extern int EXT_VAR;` → `storage_class_specifier:extern` + `identifier:EXT_VAR` (a
  declaration, not a definition; the definition lives elsewhere — do not emit for `extern`).
- `static int STATIC_VAR = 4;` → `storage_class_specifier:static` (internal linkage — must
  NOT emit).
- `const char *NAME = "x";` → `init_declarator` → `declarator = pointer_declarator:*NAME`;
  the name is the rightmost identifier inside the declarator chain.
- `int arr[4] = {1,2};` → `array_declarator`; not a scalar export.
- `int add_decl(int a, int b);` → `declaration` with `function_declarator` — MUST skip
  (already handled as a function declaration / not a variable; do not emit a variable fact).

**Proposed minimal code** — add a second walk at the end of `extractCFunctions`
(`bridge-extract.ts`, after the pybind11 block which ends at `:1563`, before the closing
`}` at `:1565`):

```ts
  // RUST-W5-X-08: a file-scope VARIABLE with external linkage is an exported ABI symbol
  // (`int GLOBAL_VAR = 1;` ↔ Rust `#[no_mangle] pub static GLOBAL_VAR` / `extern "C" {
  // static C_KEY; }`). Only non-static, non-extern definitions: `static` has internal
  // linkage and `extern` is a declaration, not a definition.
  walk(root, (node) => {
    if (node.type !== "declaration") return
    if (node.parent?.type !== "translation_unit") return // file scope only
    const storage = childNodes(node).filter((c) => c.type === "storage_class_specifier").map((c) => String(c.text ?? ""))
    if (storage.includes("static") || storage.includes("extern")) return
    const nameOf = (d: TSNode): string => {
      // init_declarator.declarator | pointer/array declarator chain | identifier
      let n: TSNode | null = d
      for (let guard = 0; n && guard < 8; guard++) {
        if (n.type === "identifier") return String(n.text ?? "")
        const next = n.childForFieldName?.("declarator")
        if (next) { n = next; continue }
        // pointer_declarator / array_declarator may carry the identifier as a named child
        const id = childNodes(n).find((c) => c.type === "identifier" || c.type === "pointer_declarator" || c.type === "array_declarator")
        if (id) { n = id; continue }
        return ""
      }
      return ""
    }
    for (const c of childNodes(node)) {
      if (c.type === "function_declarator") continue // a function prototype, not a variable
      const d = c.type === "init_declarator" ? c.childForFieldName?.("declarator") ?? c : c.type === "identifier" ? c : null
      if (!d) continue
      const name = nameOf(d)
      if (!name || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) continue
      out.push({
        mechanism: "ffi",
        role: "binds",
        evidenceKind: "ast",
        certainty: "declared",
        from: { kind: "symbol", name, file: filePath, line: node.startPosition?.row + 1 },
        to: { kind: "external", name, file: filePath },
        contractKey: name,
        witness: `${lang} exported file-scope variable ${name}`,
        line: node.startPosition?.row + 1,
        sourceLanguage: lang,
      })
    }
  })
```

**C++ / Objective-C / C++ linkage notes:**
- `extractCFunctions` is called only for `lang === "c" || lang === "cpp"` — the same walk
  covers C++; for `extern "C" { int BLOCK_VAR = 1; }` the declaration's parent is
  `declaration_list` inside `linkage_specification` (probe-w6f), so the
  `node.parent?.type !== "translation_unit"` guard would **skip** an `extern "C"` block
  variable. If C++ linkage-block globals are wanted, accept parent `declaration_list` when
  its parent is `linkage_specification` (but the `extern "C"` spelling in C++ is an
  explicit C ABI, so it is sound); for the C-only fixture `int GLOBAL_VAR = 1;` at
  translation-unit scope the guard is right.
- Objective-C (`extractObjC` at `bridge-extract-langs.ts:420-442`) only reads
  `function_definition`/`declaration` for `function_declarator`, so `int OBJC_VAR = 1;`
  yields nothing; a parallel variable walk there would cover .m/.mm (or share a helper).
- C++ `extern "C"` arm (`bridge-extract-langs.ts:853-860`): `body.type === "declaration"`
  with `field(body, "declarator")` — for `extern "C" int LINK_VAR = 2;` the field is
  `init_declarator`, `calleeNameFromDecl` returns "" (does not handle `init_declarator`),
  so also nothing. Add an `init_declarator` case there or leave C++ linkage globals to the
  C walk above (the `extern "C"` needs to be visible to decide — minimal is C only).

**False-positive risks:** `static` (internal) refused; `extern` declarations refused;
typedefs (`typedef int myint;` → declaration with `type_definition`, no declarator) must
not emit — the walk sees `identifier` children of `type_definition`; guard on the
`declaration` node's own declarator children only (skip `type_definition` — it is a
different node type, so `node.type === "declaration"` already excludes it; verify).
Local variables inside functions are `declaration` nodes whose parent is
`compound_statement` — excluded by the `translation_unit` parent guard. `const char
*NAME` is a pointer to const data; name extraction rightmost identifier gives `NAME`
(correct). Struct field declarations (`int a;` inside `struct S {…}`) have parent
`field_declaration_list` — excluded.

**Status:** proposal only (no src edit). After the C side emits `int GLOBAL_VAR`, the probe
`rust #[no_mangle] pub static GLOBAL_VAR` + C `int GLOBAL_VAR = 1;` → `ffi/binds` both
sides, `pairBridgeFacts` → `rust↔c` link (currently `[]`, probe-w6c).

### 8.2 RUST-W5-X-07 — assignment invalidation in `extractRustRequests`

**Current state:** `c = other(); c.get("http://x/api/5")` still emits `GET /api/5`
(probe-w6a), while `c = reqwest::Client::new(); c.get(...)` emits too. The let handler at
`bridge-extract.ts:3128-3140` only handles `let_declaration`.

**AST shape (probe-w6a):** `c = other();` is `assignment_expression` with
`childForFieldName("left") = identifier:c`, `childForFieldName("right") =
call_expression:other()`; children `[identifier:c, "=", call_expression:other()]`.
`c = reqwest::Client::new()` has the same shape with right text `reqwest::Client::new()`.

**Minimal change** — add a branch inside the `walk(root, (node) => { … })` in
`extractRustRequests` before the `if (node.type !== "call_expression") return` (around
`bridge-extract.ts:3141`):

```ts
    if (node.type === "assignment_expression") {
      const left = node.childForFieldName?.("left")
      const right = node.childForFieldName?.("right")
      if (left?.type === "identifier") {
        const set = clientVarsOf(node)
        // A reassignment replaces the binding: keep it a client only if the new value is a
        // client constructor; any other RHS drops it (RUST-W5-X-07).
        if (right && isClientInit(String(right.text ?? ""))) set.add(String(left.text))
        else set.delete(String(left.text))
      }
      return
    }
```

(`clientVarsOf(node)` is already defined at `:3095`; it resolves the enclosing function
key, so this stays function-scoped.) Note: `c = reqwest::Client::new()` should keep/add
`c`; `c = other()` drops it. Probe-w6a after the change should print `GET /api/6` only.
This is the whole X-07 fix (no other reader of `clientVarsOf` needs changing).

### 8.3 RUST-W5-X-04 — fixture files for a stored proto↔Rust gRPC link

**Verified with a tiny CLI index** (`.tmp-probes/grpcproj`, 3 files) through
`src/cli/index.ts index --force` → `brain_bridge_link` shows exactly:
`http-contract "POST /acme.hello.v1.Greeter/SayHello" protobuf -> rust 1:1`
(facts: protobuf `defines POST /acme.hello.v1.Greeter/SayHello`, rust server `defines
POST /Greeter/SayHello`, rust client `requests POST /Greeter/SayHello`; plus the
schema-contract rpc/message facts). So the contract gate's existing `has()` check will
pass once the fixture has these files.

**Proposed files** under `validation/cross-language-fixtures/bridge-contract/`:

```proto
// proto/hello.proto
syntax = "proto3";
package acme.hello.v1;
service Greeter {
  rpc SayHello (HelloRequest) returns (HelloReply);
}
message HelloRequest { string name = 1; }
message HelloReply { string message = 1; }
```

```rust
// rust/src/server.rs
use tonic::{Request, Response, Status};

pub struct GreeterService;

#[tonic::async_trait]
impl Greeter for GreeterService {
    async fn say_hello(&self, request: Request<HelloRequest>) -> Result<Response<HelloReply>, Status> {
        Ok(Response::new(HelloReply { message: format!("hello {}", request.get_ref().name) }))
    }
}
```

```rust
// rust/src/client.rs
use tonic::transport::Channel;

pub async fn call(mut client: GreeterClient<Channel>, name: String) -> Result<(), Box<dyn std::error::Error>> {
    let response = client.say_hello(HelloRequest { name }).await?;
    let _ = response.into_inner().message;
    Ok(())
}
```

**Gate assertion to add** in `verify-bridge-contract.mts` (after the existing Rust link
checks, or replace the unit block at `:114-132` with a stored check):
```ts
check("Rust tonic client ↔ proto gRPC link (stored)",
  links.some((l) => l.mechanism === "http-contract" && l.define_language === "protobuf" &&
    l.request_language === "rust" && l.contract_key === "POST /acme.hello.v1.Greeter/SayHello"),
  JSON.stringify(links))
```
(The unit block already present at `:114-132` proves `pairBridgeFacts`; the stored check
proves the index path. The fixture's `rust/Cargo.toml` exists; adding the two `.rs` files
under `rust/src/` and the `.proto` under `proto/` is enough — there is no existing
`proto/` dir in the fixture; `idl/user.proto` is unrelated.)

**Status:** proposal only; no fixture files written (read-only task). The tiny CLI
index result above is the evidence that the fixture shape produces the link.
