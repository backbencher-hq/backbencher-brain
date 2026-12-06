JAVA CLAUSE 3 AND CLAUSE 6 — THE PRICED DECLARATION, 2026-12-05
===============================================================
Branch: analyzer/JAVA-final.  All numbers below are from ONE whole-population arm, run twice
identically. Nothing is carried forward from an earlier arm.

THE COMMAND (the same one, both runs; two further runs are on disk)
-------------------------------------------------------------------
  export BB_CORPUS_ROOT=$HOME/bb_tests/repositories
  BB_DUMP_LIMIT=3000000 npx tsx script/m14/incoming-gate.ts java java 0 --index --dump

  run2.log  and  run3.log  are BYTE-IDENTICAL (cmp -s -> identical, 820,472 lines each).
  BOTH report:  parse failures: 0    degraded (regex fallback): 0
  run1.log is the same command over the same population, taken BEFORE the declaration
  existed; it is kept because it is the run whose dump the price was first derived from,
  and its TABLE 1 is byte-identical to run2/run3's. Its clause 3/6 lines read FAIL, which
  is what a run before the declaration must read — the gate cannot price a file that does
  not exist yet. THE TWO RUNS THAT COUNT ARE run2 AND run3, and both are over the final
  declaration bytes.

POPULATION
----------
  parsed=11152/11152 admitted=11152 exts=java index=yes
  corpus has 11152 .java files across 19 repos  ·  19 repo indexes built, 0 cached, 0 damaged
  excluded: 282 tracked-but-absent/unreadable + 0 over the 1 MB cap

TABLE 1 (whole population, production's per-project scope)
----------------------------------------------------------
  kind          edges     resolved  collRes  amb(decl) amb(kind) unresolved extOK   bindOK
  calls         356,653   140,943   0        76,579    11,869    90,984     47,842  305
  uses           99,344    73,203   0        11,699     5,984     4,003     10,439    0
  contains      160,970   160,970   108,446  0          0          0         0        0
  imports       209,100    90,709   0         1,131         5      5,861    111,399    0
  references    554,563   134,877   0        59,180    57,738     44,644    313,913  1,949
  exports        10,762    10,745   0            12        12          5          0    0
  extends         6,863     2,350   0         2,849     2,781         82      1,485   97
  implements      5,260     3,913   0            14         8         93      1,239    1
  overrides      34,067    34,067   0             0         0          0          0    0
  instantiates   41,811     7,413   0        11,532    11,372        857     21,607  402
  decorates           0         0   0             0         0          0          0    0
  renders             0         0   0             0         0          0          0    0
  mixes_in            0         0   0             0         0          0          0    0
  part_of             0         0   0             0         0          0          0    0
  TOTAL       1,479,393   659,190 108,446   162,996    89,769    146,529    507,924 2,754

  RESIDUAL clause 3 prices = amb(decl) + unresolved = 162,996 + 146,529 = 309,525.

  ACCOUNTING (the trap six reports fell into): `otherUnresolved` = `bindOK` + `unresolved`.
  bindOK is a VERIFIED outcome — a target spelled `<callable>\u0000<binding>`, which no
  declaration can answer BY CONSTRUCTION. It is NOT a gap and it is NOT unpriced work.
  java's bindOK on this arm is 2,754.

THE THREE-TERM CONTROL — reads 0, and must
------------------------------------------
  own=Y AND plain=Y AND owner=N over ambiguous outcomes :     27  <- ambInFile: a QUALIFIED
                                                                    target (24 platform-qualified,
                                                                    3 dotted-type) the tie-break
                                                                    cannot reach
  own=Y AND plain=Y AND owner=N over unresolved         :      0  <- DEFECT
  two-term version (own=Y AND plain=Y) would report      : 89,759  <- WRONG

  The two-term version invents 89,759 defects. Every one of them carries `metadata.owner`,
  whose decline is checked BEFORE the tie-break by design (`incoming-rule.ts:2311`), making
  the tie-break deliberately unreachable on such a row. R138's addendum, applied.

THE DEFECT SPLIT (from the gate's own --dump; no class re-derives what a wall is)
---------------------------------------------------------------------------------
  kind          walls    extClaim  ambInFile  ambMulti   nothingAnywhere  presentNotBound  DEFECT  crossFile  ownerDecl
  calls         167,563    48,147        0      76,579        4,941            86,043         0        0        86,043
  uses           15,702    10,439        0      11,699          287             3,716         0        0         3,716
  imports         6,992   111,399        0       1,131        5,861                 0         0        0             0
  references    103,824   315,862       15      59,165       44,644                 0         0        0             0
  exports            17         0       12           0            5                 0         0        0             0
  extends         2,931     1,582        0       2,849           82                 0         0        0             0
  implements        107     1,240        0          14           93                 0         0        0             0
  instantiates   12,389    22,009        0      11,532          857                 0         0        0             0
  ---------------------------------------------------------------------------------------------------------------
  TOTAL         309,525   510,678       27     162,969       56,770            89,759         0        0        89,759

  `walls` sums to 309,525 = the residual exactly. `crossFile` is 0 because `presentNotBound`
  and `ownerDeclined` are the same 89,759 rows on this lane: every row whose name the project
  declares but which did not bind carries `metadata.owner`, so nothing is left over.

CLAUSE 3 — THE PRICE. 309,525 priced = 309,525 residual. EXACT.
---------------------------------------------------------------
| cause | count | what it accounts for | run falsifier |
| --- | ---: | --- | --- |
| `ambiguous-name-declared-more-than-once` | 162,969 | 52.6%. 2+ project declarations answer the name, none in the row's own file. `calls` 76,579 · `references` 59,165 · `uses` 11,699 · `instantiates` 11,532 · `extends` 2,849. Spellings: member-leaf 79,885 · type-shaped 71,841 · constant-shaped 8,574. The store keys by bare name and writes LIMIT 1, so a name held by two files is a choice the gate cannot make. | a run where the dump's AMBIGUOUS rows with decls>1 and own=N do not number 162,969 — or ANY row in this class reporting decls<=1 |
| `owner-channel-declined` | 89,759 | 29.0%. `calls` 86,043 · `uses` 3,716; every one member-leaf. `claimOwnerCarryingTargets` WITHDRAWS the name binding for a calls/uses row carrying `metadata.owner` and re-binds only through the channel; a decline leaves `target_symbol_id` NULL. Channel's own reasons over all 110,549 owner rows: ownerAbsent 90,029 · noMember 7,709 · ownerAmbiguous 6,469 · chainAmbiguous 5,391 · kindAmbiguous 951. **R149: this is PROTECTION, not harm — 80.5% of java's declined-but-resolvable rows would bind to a declaration of a DIFFERENT class.** | a row in this class whose dump `owner` column is not Y. MEASURED: all 89,759 carry it |
| `target-declared-nowhere-in-the-admitted-population` | 49,900 | 16.1%. No file in the project declares the spelling. `references` 44,644 · `imports` 5,861 · `calls` 4,941 · `instantiates` 857 · `uses` 287 · `implements` 93 · `extends` 82 · `exports` 5. Spellings: dotted-type 41,833 · dotted-member-path 7,907 · platform-qualified 140 · path-shaped 5 · member-leaf 15. Top: `org.jkiss.code.NotNull` 4,156 · `org.jkiss.code.Nullable` 2,644 · `org.jkiss.dbeaver.DBException` 1,959 — a project's OWN namespaces whose classes are not in the admitted set. | a row in this class whose dump `decls` column is not 0. That is the only thing the class claims |
| `target-is-a-keyword-the-declaration-does-not-name` | 6,870 | 2.2%. `calls` 4,941 · `references` 1,651 · `uses` 278. `super(...)`/`this(...)` constructor delegation publishes the KEYWORD as the target (JLS 8.8.7.1), which no declaration can answer. Unresolved BY CONSTRUCTION; a recorded limitation with a fixture behind it. Carved out of `nothingAnywhere` by a spelling fact, so the classes stay a partition. | a row in this class whose target is not `super`/`this`, or a `super`/`this`-targeted row in another class |
| `ambiguous-target-is-not-a-plain-identifier` | 27 | 0.009%. `references` 15 · `exports` 12; 24 platform-qualified + 3 dotted-type. The own file IS among the declarations and the tie-break still cannot bind, because the target is not a plain identifier. UNREACHABLE BY RULE, not broken. | a single row in this class whose dump `plain` column reads Y |
| `present-not-bound-outside-the-own-file` | **0** | 0.0%, and it is STATED rather than omitted: on java every `presentNotBound` row carries an owner, so this class is empty. A zero here is a measurement. | a row in this class reporting decls=0 or own=Y |
| **TOTAL** | **309,525** | = the residual, exactly | |

The two independent computations agree exactly: the dump's own classes (162,969 + 89,759 +
49,900 + 6,870 + 27) sum to 309,525 and the gate's verdict line reads "7 declared ruling(s)
cover 309525 of the 309525-edge residual".

`java-causes.ts` REFUSES to write (exit 3) unless that sum closes, and it refuses a sample,
a degraded arm, a non-full-form population string, and any non-zero DEFECT. The refusal is
what makes the number trustworthy; it is not decoration.

CLAUSE 6 — ALL 14 KINDS, EACH WITH A VERDICT. PASSES.
-----------------------------------------------------
  kind          edges    verdict
  calls         356,653  produced
  uses           99,344  produced
  contains      160,970  produced
  imports       209,100  produced
  references    554,563  produced
  exports        10,762  produced
  extends         6,863  produced
  implements      5,260  produced
  overrides      34,067  produced
  instantiates   41,811  produced
  decorates           0  produced          <- A GAP, REPORTED AS A DEFECT
  renders             0  produced          <- not a language limit; the refuter refutes the claim
  mixes_in            0  notExpressible    <- UNREFUTED, and that is a floor not a proof
  part_of             0  produced          <- the notExpressible shape was refuted

THE REFUTER, READ FROM THE SERVED WASM (`script/m14/java-grammar-vocab.ts`)
  wasm/tree-sitter-java.wasm  sha256 637aac4415fb39a2...  430,239 B
  322 node type ids · 320 distinct names · 143 named
  The table used is the GATE'S OWN `KIND_CANDIDATES`, extracted from `incoming-gate.ts`'s
  bytes at run time (the gate runs its arm at module top level and cannot be imported for
  one pure function; a copy would be a second rule). 14 kinds extracted, asserted.

  decorates  WOULD_BE_REFUTED  18 candidate nodes: annotation, marker_annotation,
                               annotation_argument_list, annotation_type_declaration, ...
  renders    WOULD_BE_REFUTED  template_expression, element_value_pair, record_pattern_component
  part_of    WOULD_BE_REFUTED  module_declaration, module_body, package_declaration, ...
  mixes_in   UNREFUTED         0 nodes contain mixin/trait/include

WHY EACH ZERO IS RIGHT
  `decorates` — **THE ONE REAL GAP ON THIS LANE, REPORTED NOT RULED.** Java's grammar carries
  the annotation family as real nodes and `@Foo` is the canonical decorator syntax of the JVM
  ecosystem, so `notExpressible` would be refuted. The syntax is in the corpus: the analyzer
  publishes annotation USE as `references` with `isAnnotation:true` and an `annotatedKind`
  (1,651 keyword-adjacent + the annotation-class rows above), i.e. the structure exists as
  data under a different label and the KIND is never emitted. This is a DEFECT with a fix
  shape (emit `decorates` from the annotated declaration to the annotation type) and it is
  handed to the Lead as a GAP rather than ruled away.

  `renders` — java has no JSX, so the strained reading has no target a per-file AST analyzer
  could attribute; markup is emitted through string constants, not nodes. That is a reason
  about the kind's CONTRACT, not about the language's syntax, and the refuter finds candidate
  nodes, so the verdict is `produced` with the reason stated. Not a ruling.

  `mixes_in` — the only java kind the refuter cannot refute, and the verdict is still written
  UNREFUTED rather than PROVEN. Java has no mixin construct. The strongest candidate was Java
  8+ interface DEFAULT METHODS; it is rejected on the kind's own discriminator ("it is not
  implements — no conformance is declared"), because a class that inherits a default method
  HAS declared `implements` and the analyzer already publishes that edge (5,260 rows).

  `part_of` — the old notExpressible argument ("no java directive names another .java file")
  is refuted by the vocabulary. The narrow truth: java has no construct where a compilation
  unit shares another's single scope and imports nothing (Dart's `part`/`part of`). Every
  compilation unit carries its own imports and top-level scope (JLS 7.6/7.3). The module
  system is module→PACKAGE containment, already emitted as module directives, not as part_of.

METHODOLOGY NOTES — REASONING MOVED, NOT DELETED
-----------------------------------------------
The two former `R1`/`R2` causeRulings were TABLE 1 COLUMNS restated as causes
(`unresolved` 154,064 and `amb(decl)` 167,435 on the older arm). Together they summed to the
residual they claimed to decompose — pricing them would count every row twice and give
475,563 against a 321,499 residual. Both moved to `methodologyNotes` with a `whyNotACause`
and their falsifiers intact. `R3` carried `count: 0` and priced nothing: it was a clause-6
vocabulary claim, and clause 6 now answers for all 14 kinds. Also moved.

WHAT WAS NOT FIXED, WITH A RUN FALSIFIER
----------------------------------------
  · `decorates` IS NOT EMITTED and is not ruled away. Falsifier: a `decorates` row with a
    non-zero count in TABLE 1 would mean it IS emitted (it reads 0); a java grammar with no
    annotation node would make the notExpressible claim survivable (it carries 18 candidates).
  · `super`/`this` keyword targets: 6,870 rows unresolved by construction. Falsifier: a row
    in that class whose target is not `super`/`this`.
  · The owner channel is NOT touched. R149 measured that 80.5% of java's declined-but-
    resolvable rows would bind a declaration of a DIFFERENT class; the decline is protecting
    the index. `member-owner-resolution.ts` / `owner-channel.ts` were not modified.
  · Clause 1 still FAILS, correctly: 309,525 edges are ambiguous/unresolved, and clause 3's
    job is to price them, not to make them disappear.

REPRODUCE
---------
  export BB_CORPUS_ROOT=$HOME/bb_tests/repositories
  BB_DUMP_LIMIT=3000000 npx tsx script/m14/incoming-gate.ts java java 0 --index --dump > arm.log 2>&1
  npx tsx script/m14/java-wall-split.ts arm.log --json > split.json
  npx tsx script/m14/java-wall-split.ts arm.log                      # the table + the three-term control
  npx tsx script/m14/java-declaration.ts --arm arm.log \
      --census validation/m14/measurements/java-extended-types-census.json --write   # `types`
  npx tsx script/m14/java-causes.ts arm.log split.json               # `causeRulings`, refuses unless it closes
  npx tsx script/m14/java-grammar-vocab.ts --json \
      > validation/m14/measurements/java-grammar-vocab-2026-12-05.json
  npx tsx script/m14/java-bykind.ts arm.log --write                  # `__byKind`, all 14 kinds
