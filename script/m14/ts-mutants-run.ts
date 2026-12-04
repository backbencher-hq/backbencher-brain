/**
 * TYPESCRIPT MUTANT RUNNER — proves this lane's own gates can FAIL.
 *
 * `script/m14/mutate-analyzer.ts` is MASTER-owned and imports the shared
 * `MUTANTS` array, which does not yet spread `TS_MUTANTS` (the two lines of
 * wiring are reported to master rather than made here). Until that lands, this
 * runs the same transforms against the same PINS — the lane's own
 * `validation/m14/fixtures/typescript/*.expectation.json` — so the claim "this
 * mutant is caught" is a measurement and not an assertion.
 *
 * A mutant that does NOT break a pin is reported as a SURVIVOR and the script
 * exits non-zero. That is the point of F4: a surviving mutant fails the suite,
 * and a pin that cannot fail is a false assurance.
 *
 * TWO INJECTION MECHANISMS, because the defect classes are two kinds:
 *
 *  - SOURCE mutants edit the analyzer file, re-run the REAL fixture runner
 *    (`script/m14/run-fixtures.ts`), and restore the file. A source edit is the
 *    only faithful way to inject "this branch never existed", which is the shape
 *    four of these mutants are. The edit is anchored on a fixed substring and
 *    the anchor is CHECKED first: a rename that stops the mutant matching is
 *    exactly how a mutant survives unnoticed, so that is reported as a survivor
 *    rather than as a pass.
 *  - RESULT mutants are applied in process to a parse of each fixture, because
 *    they are reverts expressed over the RESULT and need no analyzer source.
 *    They are checked against the same pins with the same rule, so the two
 *    mechanisms cannot disagree about what "caught" means.
 *
 * Usage: bun run script/m14/ts-mutants-run.ts [--only <id-substring>]
 */
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { TS_MUTANTS, type TsMutant } from "./ts-mutants";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);
const FIXTURE_DIR = path.join(
  ROOT,
  "validation",
  "m14",
  "fixtures",
  "typescript",
);
const onlyIdx = process.argv.indexOf("--only");
const only = onlyIdx >= 0 ? process.argv[onlyIdx + 1] : null;

// ---------------------------------------------------------------------------
// The pin rule, the same one script/m14/run-fixtures.ts applies: an `expect`
// row must match at least one emitted row on every key it names, and NO `forbid`
// row may match any emitted row. Keys the runner does not know are dead weight,
// so only the keys this file actually compares are listed, and each one is a key
// the shared runner also allowlists.
// ---------------------------------------------------------------------------
type Row = Record<string, any>;
type Entry = Row & { confidence?: number };
const DOC_KEYS = new Set([
  "note",
  "comment",
  "rationale",
  "fixtureId",
  "language",
  "authoredBeforeAnalyzerRun",
]);

function normRel(r: any): Row {
  return {
    type: String(r?.type ?? r?.relationshipType ?? ""),
    source: String(r?.source ?? r?.from ?? r?.fromSymbol ?? ""),
    target: String(r?.target ?? r?.to ?? r?.toSymbol ?? ""),
    line_number: r?.line_number ?? null,
    metadata: r?.metadata ?? {},
  };
}

/** JSON with object keys emitted in sorted order, recursively — the shared runner's own
 * `canonicalJson` (run-fixtures.ts), copied so this file applies the SAME array rule rather than a
 * second, weaker one. An array compared by `!==` is reference equality, which no freshly parsed
 * result can ever satisfy. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]"
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    return "{" + entries.map(([k, v]) => JSON.stringify(k) + ":" + canonicalJson(v)).join(",") + "}"
  }
  return JSON.stringify(value) ?? "null"
}

/** Order-independent JSON for an ARRAY pin (run-fixtures.ts's `stableSortedJson`). */
function stableSortedJson(arr: unknown[]): string {
  return JSON.stringify([...(arr as unknown[])].map(canonicalJson).sort())
}

function rowMatches(actual: Entry, want: Row): boolean {
  for (const [k, v] of Object.entries(want)) {
    if (DOC_KEYS.has(k)) continue;
    if (k.startsWith("meta.")) {
      const got = (actual.metadata as any)?.[k.slice(5)];
      if (v === null) {
        if (got !== undefined && got !== null) return false;
        continue;
      }
      // ★ AN ARRAY PIN COMPARED BY `!==` CAN NEVER MATCH, AND THAT IS A CHECK THAT CANNOT FAIL
      // IN THE OPPOSITE DIRECTION (measured 2026-12-04). `meta.importedBindings` is an ARRAY, so
      // `got !== v` is REFERENCE equality — always true for a freshly parsed result — and the pin
      // was reported "already broken before mutation" on EVERY run, including at HEAD. This file's
      // own comparator header promises "the SAME rule it uses (run-fixtures.ts:344-357) so the two
      // mechanisms cannot disagree", and the shared runner DOES compare arrays (order-independent,
      // element-wise JSON); this branch did not. ⇒ THE ARRAY CASE NOW USES THE SHARED RULE.
      if (Array.isArray(v)) {
        if (!Array.isArray(got)) return false;
        if (stableSortedJson(got) !== stableSortedJson(v)) return false;
        continue;
      }
      if (got !== v) return false;
      continue;
    }
    if (k === "line_number") {
      if (v === null) {
        if (actual.line_number !== undefined && actual.line_number !== null)
          return false;
        continue;
      }
      if (actual.line_number !== v) return false;
      continue;
    }
    // `from`/`to` are the shared runner's aliases for `source`/`target`; both
    // spellings appear in expectation rows across the lanes, so both are read.
    const canon = k === "from" ? "source" : k === "to" ? "target" : k;
    if (canon === "type" || canon === "source" || canon === "target") {
      if (actual[canon] !== v) return false;
      continue;
    }
    // `confidence`/`confidenceMin`/`confidenceMax` and `*EndsWith` are the shared
    // runner's remaining relationship constraints. Read them with the SAME rule
    // it uses (run-fixtures.ts:344-357) so the two mechanisms cannot disagree.
    if (k === "confidence") {
      if (actual.confidence !== v) return false;
      continue;
    }
    if (k === "confidenceMin") {
      if (!(typeof actual.confidence === "number" && actual.confidence >= v))
        return false;
      continue;
    }
    if (k === "confidenceMax") {
      if (!(typeof actual.confidence === "number" && actual.confidence <= v))
        return false;
      continue;
    }
    if (k.endsWith("EndsWith")) {
      const field = k.slice(0, -"EndsWith".length);
      const aliases: Record<string, string[]> = {
        target: ["target", "to", "toSymbol"],
        from: ["from", "source", "fromSymbol"],
      };
      const vals = (aliases[field] ?? [field])
        .map((a) => (actual as any)[a])
        .filter((x) => typeof x === "string");
      if (!vals.some((x) => x.endsWith(v))) return false;
      continue;
    }
    // A key this comparator does not implement would make the row vacuously
    // false (expect) or vacuously true (forbid). Refusing is the honest answer.
    throw new Error(
      `ts-mutants-run does not implement constraint key "${k}" — refusing to score the row`,
    );
  }
  return true;
}

function checkPins(result: any, exp: any): string[] {
  const problems: string[] = [];
  const rels: Entry[] = (result?.relationships ?? []).map((r: any) => ({
    ...normRel(r),
    confidence: r?.confidence,
  }));
  for (const want of exp.expectRelationships ?? []) {
    if (!rels.some((r) => rowMatches(r, want)))
      problems.push(
        // ★ THE MESSAGE READ `undefined->undefined` ON EVERY ARRAY/ENDSWITH PIN (measured 2026-12-04):
        // the expectation rows spell these `from`/`to`, not `source`/`target`, so a refusal named
        // neither row. A diagnosis that names no row is a line a reader cannot act on — the same
        // shape as the count that named the wrong quantity. Both spellings are read, as `rowMatches`
        // already does.
        `missing expected ${want.type}:${want.from ?? want.source ?? "?"}->${want.to ?? want.target ?? (want.targetEndsWith ? `*${want.targetEndsWith}` : "?")}`,
      );
  }
  for (const want of exp.forbidRelationships ?? []) {
    const hit = rels.find((r) => rowMatches(r, want));
    if (hit)
      problems.push(
        `forbidden present ${want.type}:${want.from ?? want.source ?? "?"}->${want.to ?? want.target ?? (want.targetEndsWith ? `*${want.targetEndsWith}` : "?")}`,
      );
  }
  const syms = result?.symbols ?? [];
  for (const want of exp.expectSymbols ?? []) {
    const ok = syms.some(
      (s: any) =>
        s.name === want.name &&
        (want.kind === undefined || String(s.kind) === want.kind),
    );
    if (!ok) problems.push(`missing symbol ${want.name}:${want.kind ?? "?"}`);
  }
  return problems;
}

function loadFixtures(): { fixture: string; exp: any }[] {
  return readdirSync(FIXTURE_DIR)
    .filter((f) => f.endsWith(".expectation.json"))
    .map((f) => ({
      fixture: f.endsWith(".expectation.json")
        ? f.slice(0, -".expectation.json".length)
        : f,
      exp: JSON.parse(readFileSync(path.join(FIXTURE_DIR, f), "utf8")),
    }));
}

// ---------------------------------------------------------------------------
// SOURCE mutants: edit, run the REAL shared runner, restore.
// ---------------------------------------------------------------------------
const SOURCE_MUTANTS: Record<
  string,
  { file: string; from: string; to: string }
> = {
  // 2026-11-18: ALL FOUR ANCHORS WERE STALE and the mutants were surviving as "ANCHOR NOT FOUND"
  // — the exact defect this runner's header names ("a rename that stops the mutant matching is
  // exactly how a mutant survives unnoticed"). Re-anchored against the CURRENT source; each one
  // reverts the same real pre-fix shape, not a different one.
  "typescript/parameterized-heritage-raw-text-target": {
    file: "src/ast/real-typescript-analyzer.ts",
    // CURRENT structural leaf -> the pre-fix RAW SOURCE TEXT (`implements I<T>` -> "I<T>").
    // 2026-11-25: the formatter reflowed this call onto three lines, so the old
    // single-line anchor stopped matching and the mutant became a SURVIVOR by
    // ANCHOR-NOT-FOUND — the exact failure this runner's header warns about. The anchor
    // is now the reflowed text, whitespace included.
    // 2026-11-25 (2nd re-anchor): the hook-pollution repair restored this file to the
    // repo's semi:false / no-trailing-comma style, which dropped the trailing comma and
    // semicolon this anchor had picked up. Anchored WITHOUT them so it survives either style.
    from: "TypeScriptAnalysisRunner.heritageBaseName(type.text)",
    to: "type.text",
  },
  "typescript/re-export-dependency-not-emitted": {
    file: "src/ast/real-typescript-analyzer.ts",
    // CURRENT: the re-export branch emits an `imports` row per specifier/star. PRE-FIX: nothing was
    // emitted, only the payload entry. The guard makes the branch refuse every re-export.
    // 2026-11-25: the formatter added the semicolon and re-indented; re-anchored to
    // the current text after the mutant was reported SURVIVED by ANCHOR NOT FOUND.
    // 2026-11-25 (2nd re-anchor): the restore to semi:false dropped the semicolons this
    // anchor carried. Anchored WITHOUT them, and on the statement pair rather than the
    // exact indentation, so a style change cannot break the injection again.
    from: "if (modulePath.length === 0) return",
    to: "if (modulePath.length >= 0) return",
  },
  "typescript/accessor-named-field-name-lost": {
    file: "src/ast/real-typescript-analyzer.ts",
    // Disable the accessor-name recovery entirely. `accessor: T` is a field legitimately NAMED
    // `accessor`; the pinned grammar reads the auto-accessor KEYWORD, so PRE-FIX the symbol was
    // published with an empty name (or with the annotation as its name) and a
    // `contains X -> ""` edge resulted — the whole-population arm's single NO-TARGET LANE DEFECT.
    // `fieldDeclaresAccessorName(node) === false` is exactly the pre-fix behaviour: the written
    // name is never recovered, so the fixture's expected `accessor` member disappears.
    from: "const accessorNamed = fieldDeclaresAccessorName(node)",
    to: "const accessorNamed = false && fieldDeclaresAccessorName(node)",
  },
  "typescript/new-expression-receiver-owner-lost": {
    file: "src/ast/real-typescript-analyzer.ts",
    // Revert C9: the constructor-receiver branch stops firing, so `new Worker().run()`
    // carries no owner and the store falls back to the NAME model — which is exactly the
    // measured defect (the call bound to Other.run in a file the caller never imports).
    from: 'if (object.type === "new_expression") {',
    to: 'if (object.type === "new_expression" && false) {',
  },
  "typescript/receiver-wrapper-not-unwrapped": {
    file: "src/ast/real-typescript-analyzer.ts",
    // Revert C10: the receiver wrapper stops being stripped, so `(new Worker()).run()` and
    // `w!.run()` arrive as parenthesized_expression / non_null_expression, match no branch,
    // carry no owner, and fall to the store's NAME model (measured: bound to a rival class
    // in a file the caller never imports).
    from: "const object = unwrapReceiverWrapper(",
    to: "const object = (n: Node) => (n)(",
  },
  "typescript/cast-receiver-not-stated": {
    file: "src/ast/real-typescript-analyzer.ts",
    // Revert the cast branch: a cast receiver stops stating its type and falls through to the
    // name model, instead of being read as the explicit type the source wrote.
    from: 'if (object.type === "as_expression" || object.type === "type_assertion") {',
    to: 'if ((object.type === "as_expression" || object.type === "type_assertion") && false) {',
  },
  "typescript/nonnull-unwrap-disabled": {
    file: "src/ast/real-typescript-analyzer.ts",
    // The `!` assertion stops being stripped from a receiver, so `w!.run()` arrives as a
    // non_null_expression, matches no branch, and carries no owner — the row then falls to the
    // name model. Observed by typescript/receiver-wrapper-unwrap, which pins owner `Worker`.
    from: '["parenthesized_expression", "non_null_expression"].includes(current.type)',
    to: '["parenthesized_expression"].includes(current.type)',
  },
  "typescript/unproven-receiver-not-withdrawn": {
    file: "src/ast/real-typescript-analyzer.ts",
    // Revert the GENERAL withdrawal contract: an unproven member receiver stops being marked,
    // so the row falls to the store's name model and is bound at 0.9 confidence to whichever
    // same-named member wins the tie-break — measured binding to a file the caller never
    // imports for `b.get().run()`, `JSON.parse("{}").run()` and `arr[0].run()` alike.
    from: '...(!ownerHint && callee.type === "member_expression"',
    to: "...(!ownerHint && false",
  },
  "typescript/type-predicate-position-dropped": {
    file: "src/ast/real-typescript-analyzer.ts",
    from: 'case "type_predicate": {',
    to: 'case "type_predicate_DISABLED": {',
  },
  "typescript/type-parameter-constraint-position-dropped": {
    file: "src/ast/real-typescript-analyzer.ts",
    from: 'case "constraint": {\n          emit(resolveOwner(n), [n], "type_parameter_constraint")',
    to: 'case "constraint_DISABLED": {\n          emit(resolveOwner(n), [n], "type_parameter_constraint")',
  },
};

function runSharedRunner(): { fail: number; firstProblem: string } {
  const r = spawnSync(
    process.execPath,
    [
      path.join(ROOT, "script", "m14", "run-fixtures.ts"),
      "--lang",
      "typescript",
    ],
    { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  const m = out.split("\n").find((l) => l.startsWith("summary: "));
  if (!m)
    return {
      fail: -1,
      firstProblem: `runner produced no summary line: ${out.slice(-400)}`,
    };
  const parsed = JSON.parse(m.slice("summary: ".length));
  const t = parsed.typescript ?? {};
  const detail = out
    .split("\n")
    .find(
      (l) =>
        l.includes("forbidden relationship present") ||
        l.includes("expected relationship") ||
        l.includes("missing symbol"),
    );
  return {
    fail: Number(t.fail ?? 0),
    firstProblem: (detail ?? "").trim().slice(0, 170),
  };
}

function runSourceMutant(m: TsMutant): { caught: boolean; detail: string } {
  const src = SOURCE_MUTANTS[m.id];
  const abs = path.join(ROOT, src.file);
  const original = readFileSync(abs, "utf8");
  if (!original.includes(src.from)) {
    return {
      caught: false,
      detail: `ANCHOR NOT FOUND in ${src.file}: the mutant cannot be injected, which is itself a survivor`,
    };
  }
  writeFileSync(abs, original.replace(src.from, src.to));
  let r: { fail: number; firstProblem: string };
  try {
    r = runSharedRunner();
  } finally {
    writeFileSync(abs, original);
  }
  if (r.fail < 0) return { caught: false, detail: r.firstProblem };
  return r.fail > 0
    ? {
        caught: true,
        detail: `${r.fail} fixture(s) failed in the shared runner; first: ${r.firstProblem}`,
      }
    : { caught: false, detail: `${r.fail} fixture(s) failed — SURVIVOR` };
}

// ---------------------------------------------------------------------------
// RESULT mutants: apply in process, check against the same pins.
// ---------------------------------------------------------------------------
async function runResultMutant(
  m: TsMutant,
): Promise<{ caught: boolean; detail: string }> {
  const { getParser } = await import("../../src/ast/engine");
  const mod: any = await import("../../src/ast/real-typescript-analyzer");
  const Cls = Object.values(mod).find(
    (v: any) => typeof v === "function" && String(v.name).endsWith("Analyzer"),
  ) as any;
  const parser = await getParser("typescript");
  const fixtures = loadFixtures();
  let broken = 0;
  let brokenFixtures = 0;
  let first = "";
  for (const f of fixtures) {
    const abs = path.join(FIXTURE_DIR, `${f.fixture}.ts`);
    let content: string;
    try {
      content = readFileSync(abs, "utf8");
    } catch {
      continue;
    }
    let base: any;
    try {
      const tree = await parser.parse(content);
      if (!tree) throw new Error("parser.parse returned no tree (null result)");
      base = new Cls().analyze(tree.rootNode, content, abs);
    } catch {
      continue;
    }
    const baseProblems = checkPins(base, f.exp);
    if (baseProblems.length > 0) {
      // A pin that does not hold BEFORE the mutation is a broken fixture, and a broken fixture is
      // NOT evidence — it is the "a check that cannot fail" class wearing the other mask. This line
      // used to `broken++` and CONTINUE, so a pin that could never match made the mutant read
      // CAUGHT on every run. Measured 2026-12-04: `meta.importedBindings` (an array compared by
      // `!==`) did exactly that. It is now counted SEPARATELY and REFUSES the mutant, because a
      // mutant scored against a pin that was already false says nothing about the mutant.
      if (!preBroken.length)
        preBroken.push(`${f.fixture}: pin already broken BEFORE mutation (${baseProblems[0]})`);
      brokenFixtures++;
      continue;
    }
    let mutated: any;
    try {
      mutated = m.transform(base, content);
    } catch (e) {
      first ||= `${f.fixture}: transform threw ${String(e).slice(0, 90)}`;
      broken++;
      continue;
    }
    const after = checkPins(mutated, f.exp);
    if (after.length > 0) {
      broken++;
      first ||= `${f.fixture}: ${after[0]}`;
    }
  }
  // A PRE-BROKEN PIN REFUSES: the mutant was never actually tested against it.
  if (brokenFixtures > 0)
    return {
      caught: false,
      detail: `${brokenFixtures} fixture pin(s) were ALREADY broken before this mutation, so the mutant is NOT scored — ${preBroken[0]}`,
    };
  return broken > 0
    ? {
        caught: true,
        detail: `${broken} fixture pin(s) broken by the mutation; first: ${first}`,
      }
    : { caught: false, detail: `no fixture pin broken — SURVIVOR` };
}

const preBroken: string[] = []
const selected: TsMutant[] = TS_MUTANTS.filter(
  (m) => !only || m.id.includes(only),
);
if (only && selected.length === 0) {
  console.error(
    `--only ${only} matched 0 of ${TS_MUTANTS.length} mutants — nothing was verified`,
  );
  process.exit(6);
}

console.log(
  `typescript lane mutants — ${selected.length} of ${TS_MUTANTS.length}`,
);
console.log(`fixtures read: ${loadFixtures().length}\n`);

let survived = 0;
for (const m of selected) {
  const r = SOURCE_MUTANTS[m.id]
    ? runSourceMutant(m)
    : await runResultMutant(m);
  if (!r.caught) survived++;
  console.log(
    `${r.caught ? "CAUGHT  " : "SURVIVED"} ${m.id}\n        ${r.detail}`,
  );
}
console.log(
  `\n${selected.length - survived}/${selected.length} mutants caught - ${survived} survived`,
);
if (survived > 0) process.exit(1);
