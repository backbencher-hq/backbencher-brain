# Java analyzer — ROUND-2 deep review ledger (2026-12-27)

**Branch:** `java-review-2026-12-26` · **Worktree:** `.agents/worktrees/java-review-2026-12-26`
**Main:** round-1 work merged into `main` at `4bedd3c43`; this branch then merged `main` back.

Round-1 ledger: [JAVA-REVIEW-LEDGER.md](./JAVA-REVIEW-LEDGER.md) (35 findings fixed, 1 rejected, 1 blocked-by-design).
Round-2 reports: `ROUND2-CORE.md`, `ROUND2-XLANG.md`.

Scope of round 2: read the whole Java analyzer, store passes and cross-language layer again for
unresolved / ambiguous / unexplained relationships, wrong cross-language claims, missing symbols and
performance; mine the `.tmp-java-review/arm-final.txt` dump (878,265 non-resolved rows) to find the
largest unresolved classes rather than guessing.

## Ledger (round 2)

| ID | Sev | Area | Issue | Evidence | State | Fix |
|---|---|---|---|---|---|---|
| JAVA-R2-L-001 | P1 | references | Cast/instanceof/class-literal over a **primitive array** (`(long[]) value`, `value instanceof byte[]`, `int[].class`) published a `references` edge to the primitive KEYWORD as the element type — a target no declaration can carry and the analyzer never marks external | dump: 1,648 unresolved rows (`int` 543 · `byte` 355 · `char` 210 · `long` 152 · `double` 143 · `float` 137 · `short` 78 · `boolean` 33); probe `(long[]) value` -> `references long` | FIXED `1b45d3498` | scalar cast sites already refuse primitives via `javaDeclaredTypeBaseName`; the array form now refuses through `JAVA_PRIMITIVE_KEYWORDS` |
| JAVA-R2-L-002 | P2 | overloads | Static-receiver rebinds refused **every** overload set, ignoring the `argumentCount` metadata the analyzer already records and the method `parameters` stored on the symbol | dump: `ret1` 4,008 ambiguous (`Util.ret1(Object,Object)` vs `Util.ret1(ISeq,Object)`); `Multi.overloads(int)`/`(int,int)` gate arm | FIXED `ff5428357` | arity-aware selection in both static-receiver rebinds: fixed-arity match beats varargs (JLS 15.12.2), exactly one candidate binds, none/several still refuse; varargs parameters marked `variadic: true` by the analyzer |
| JAVA-R2-L-003 | P2 | routes | Relative Spring/JAX-RS method path (`@GetMapping("health")` under `@RequestMapping("/api")`) composed WITHOUT a separator -> `api_contract_path` `/apihealth`, disagreeing with the cross-language composer's `/api/health` | probe `RouteRel.java`: pre-fix `/apihealth`; derived route `/api/health` | FIXED `63db4216e` | composition inserts the separator for a relative path; probe now `/api/health` |
| JAVA-R2-L-004 | P1 | xlang evidence | JVM dotted imports were indexed by every directory suffix, so an import of a NON-EXISTENT package (`import acme.Service`) certified against `com/acme/Service.java`; wildcard imports (`com.acme.*`) never matched; same-package Kotlin/Scala interop got no mechanism | `r2-import-overclaim-probe.ts`, `r2-jvm-interop-probe.ts` | FIXED `9f58c12f7` | index keyed by one source-root-relative package per file; wildcard package import and same-package interop certified |
| JAVA-R2-L-005 | P0 | ffi | JNI paired by BARE Java name (`native compute` -> any C `compute`), so two same-named natives in classes A/B both linked to one export and a native paired with a plain C function that is not a JNI export; `NATIVE_LANGS` included `java` | `r2-jni-pair-probe.ts`; the old xl-probe "ffi 1" was the defect itself | FIXED `9f58c12f7` | JNI mangling implemented (`Java_…`, `_1`, `_00024`, overload prefix); Java pairs only through the mangled export; java removed from `NATIVE_LANGS` |
| JAVA-R2-L-006 | P1 | xlang routes | Round-1 JVM HTTP clients were inert (candidate query did not select `RestTemplate`/`WebClient`/`OkHttpClient` symbols); `api_contract_path` for a relative Spring path was wrong (see L-003); analyzer vs derived route shapes disagreed | `r2-xlang-probe.ts`, `r2-route-symbol-probe.ts` | FIXED `9f58c12f7`, `63db4216e` | candidate query widened; route composition fixed |
| JAVA-R2-L-007 | P2 | receiver typing | Untyped lambda / `var` receivers inherited an enclosing field's owner (shadowing) | probe `ShadowVar.java`: `xs.forEach(w -> w.paint())` where a field `Widget w` exists — the lambda param shadowed the field but the field's type was attached | FIXED `0e0925ee0` | `shadowedNames` in the method/lambda scope: an untyped lambda param / uninferable `var` shadows the field and returns a typeless binding (no owner), probe now emits no owner |
| JAVA-R2-L-010 | P1 | receiver typing | `return`-evidence owner came from `index.methodReturns` keyed by bare method name across the whole FILE, so `e.make().go()` attached the return type of some OTHER class's `make` | probe `Ret4`: owner X on `External.make().go()`; see `ffa21c09b` | FIXED `ffa21c09b` | `javaReceiverDeclaresMethod`: the return type is evidence only when the receiver's declared type (or its in-file ancestry) declares the method |
| JAVA-R2-L-008 | P2 | xlang perf | file-text/banner reads and import indexes rebuilt on every evidence pass | `ROUND2-XLANG.md` X-013/X-014 | OPEN | measure then cache; see report |
| JAVA-R2-L-009 | P3 | docs | `docs/analyzers/java.md` / `validation` notes need the round-2 facts (arity selection, JNI mangling, relative route composition) | `ROUND2-XLANG.md` X-015..X-019 | OPEN | update docs at the end of round 2 |
