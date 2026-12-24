# C-VARPTR — function-pointer declarations lost to a trailing attribute macro

Lane: c-family. Language: C. Corpora: `.corpus2/redis` (504 real `.c`, 1990 files).

## The defect

Redis's module API is written almost entirely as function-pointer declarations:

```c
#define REDISMODULE_API extern
#define REDISMODULE_ATTR
REDISMODULE_API int (*RedisModule_CreateCommand)(RedisModuleCtx *ctx, const char *name, ...) REDISMODULE_ATTR;
```

A **trailing attribute macro** makes tree-sitter-c fail the declaration, so the whole
declaration becomes an `ERROR` node:

```
translation_unit
  ERROR
    macro_prefixed_type_specifier "REDISMODULE_API int"
    function_declarator
      parenthesized_declarator
        pointer_declarator
          identifier "RedisModule_CreateCommand"
      parameter_list ...
    identifier "REDISMODULE_ATTR"
```

`real-c-analyzer.ts` handled `case "ERROR"` with `recoverGluedDefinitionHeader`, whose contract
is "a definition iff a body's `{` follows". A function-pointer **declaration** has no body, so it
failed that test by construction and the name was never published. `redismodule.h` declares 404
such declarators; the analyzer named **37**.

The loss is not a resolution problem: the 37 that survived resolve **67/67** as `symbol`, because
a stored file-scope `variable` is exactly what a call target needs.

## The second arrival: a typedef return type

`int (*Name)(...)` degrades to the ERROR shape above. `mstime_t (*Name)(...)` degrades further,
because the grammar has a `macro_prefixed_type_specifier` rule for a primitive return and none
for a typedef return:

```
ERROR
  function_declarator                    <- OUTER: its parameter_list IS the signature
    function_declarator                  <- INNER: a mis-parse of `(*Name)`
      type_identifier "mstime_t"         <- the return TYPE
      parameter_list
        ERROR "*"                        <- the `*` recovery could not place
        parameter_declaration "GetExpire"<- THE NAME, in a parameter's clothes
    parameter_list (RedisModuleKey *key)
```

The name is therefore not reachable through a declarator chain, but it IS mechanical: the
nested-`function_declarator` pair, the `ERROR "*"`, and the single bare `type_identifier`
parameter fix it without a guess. Nesting depth is not fixed (2–4 levels measured).

## The fix

Two additions to `case "ERROR"` in `real-c-analyzer.ts`, both calling new private methods:

- `recoverGluedVariableDeclarators` → `gluedPointerDeclaratorNames` — the declarator-chain read.
  Guards: the chain must cross a `pointer_declarator` (else it is a plain function, owned by the
  definition/prototype path); the ERROR must not sit in a `parameter_list`; the ERROR must not sit
  in a `preproc_def`; file scope only; no duplicate name.
- `typedefReturnPointerNamesAt` — the `TYPE (*Name)(args)` read, at EVERY node in the ERROR
  subtree (one ERROR spans a RUN of declarations). Four guards: nested `function_declarator` pair
  with the outer carrying its own `parameter_list`; an `ERROR` child whose text is exactly `*`
  inside the inner `parameter_list`; exactly one `parameter_declaration` holding exactly one
  type name; that name differing from the inner declarator's leading type token.

## Verification on real code

**Before/after, full population** (redis, 106,271 C edges):

| | before | after | delta |
|---|---|---|---|
| C resolved (`target_basis=symbol`) | 90,641 | 93,358 | **+2,717** |
| C unresolved | 10,857 | 8,142 | **−2,715** |
| `RedisModule_*` unresolved | 4,083 | 1,368 | **−2,715** |

C unresolved rate **10.22% → 7.66%**; 2,715 of the 4,083 `RedisModule_*` unresolved edges (66.5%)
now bind. No edge was lost — the totals agree.

**Zero false bindings.** Every one of the 7,458 bound `RedisModule_*` rows was checked: the
target symbol's `name` equals the edge's `target_external` in **all** of them (0 mismatches), and
they bind to the declarations in `src/redismodule.h` (5,417), `src/module.c` constants (1,603),
`modules/vector-sets/expr.c` (307), `src/server.h` (129).

**Zero false symbols.** A before/after differential over all 88 `src/*.h` files: **+116 symbols,
0 removed, 0 added names that the file does not declare as a `(*Name)` declarator.**

**Analyzers-level delta on the header**: 37/404 declarators named → **153/404**. The residual 251
are the `TYPE (*Name)` shape arriving with **no `ERROR` ancestor** (a pathological 250-deep
`function_declarator` nest inside a `preproc_ifdef`), so `case "ERROR"` never visits them. A
standalone replication of the four guards accepts 241 of them with **0 false positives**, but
reaching them needs a scope the ERROR pass does not own.

**Guards hold** (`.tmp-c-family/guards/g.h`): `Recover_A`/`Recover_B` recovered; function-pointer
**parameters** (`cb`), **macro parameters** (`name`) and **function-locals** (`local`) do not leak.

**Fixtures**: `--lang c` 63/63, `--lang cpp` 65/65, `--lang csharp` 27/27, baseline gate no
regressions. `npx tsc --noEmit` clean.

## What was refused

- **Not** widening `recoverGluedDefinitionHeader`'s brace test to admit declarators: that test is
  the only thing keeping prototypes and macro invocations out of the function catalog.
- **Not** claiming the residual 251 names by loosening a guard: they need a non-ERROR traversal
  scope, which is a different change with its own safety argument.
- **Not** publishing a name from a macro body or a parameter list, even when the name looks real.
