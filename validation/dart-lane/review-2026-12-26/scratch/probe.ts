// Scratch probe for lane-A review: run RealDartAnalyzer on Dart snippets or files.
import * as fs from "fs"
import * as path from "path"

const ROOT = path.resolve((import.meta as any).dirname ?? path.dirname(Bun?.main ?? process.argv[1] ?? "."), "../../../..")
const { ASTEngine } = await import(path.join(ROOT, "src/ast/engine.ts"))
const mod: any = await import(path.join(ROOT, "src/ast/real-dart-analyzer.ts"))
const parser: any = await ASTEngine.getParser("dart")

function dump(label: string, res: any, showAll = true) {
  console.log(`\n===== ${label} =====`)
  const syms = (res.symbols ?? []).map((s: any) => ({
    name: s.name,
    kind: s.kind,
    scope: s.scope,
    owner: s.ownerName,
    range: s.range ? `${s.range.startLine}:${s.range.startColumn}-${s.range.endLine}:${s.range.endColumn}` : undefined,
    params: s.parameters,
    returnType: s.returnType,
    decorators: s.decorators,
    metadata: s.metadata,
  }))
  if (showAll) console.log("SYMBOLS:", JSON.stringify(syms, null, 1))
  const rels = (res.relationships ?? []).map((r: any) => ({
    type: r.type,
    source: r.source,
    target: r.target,
    conf: r.confidence,
    line: r.line_number,
    meta: r.metadata,
  }))
  if (showAll) console.log("RELS:", JSON.stringify(rels, null, 1))
}

export async function run(label: string, code: string, filePath = "/tmp/probe-x/lib/x.dart") {
  const tree = parser.parse(code)
  const analyzer = new mod.RealDartAnalyzer()
  const res = await analyzer.analyze(tree.rootNode, code, filePath)
  dump(label, res)
  return res
}

const files = process.argv.slice(2)
if (files.length > 0) {
  for (const f of files) {
    const abs = path.resolve(f)
    await run(f, fs.readFileSync(abs, "utf8"), abs)
  }
} else {
  const cases: Array<[string, string, string?]> = [
    // ---- named parameter / named record / getter / setter detection ----
    ["named-record-param", `class C {
  int f({(int, int) p = (1, 2)}) => p.$1;
}
`],
    // ---- local function declaration at top-level body ----
    ["local-function", `void outer() {
  int inner(int a) => a + 1;
  print(inner(1));
}
`],
    // ---- untyped getter / setter ----
    ["untyped-getter", `class C {
  get name => 'x';
  set name(v) {}
}
`],
    // ---- library level directives flavours ----
    ["library-directed", `library my.lib;
import 'a.dart';
import 'a.dart' as al;
export 'a.dart' show A;
part 'p.dart';
`],
    // ---- extension unnamed member owner ----
    ["unnamed-extension", `extension on String {
  int get len => length;
  int twice() => len * 2;
}
`],
    // ---- typedef with scoped name ----
    ["typedef-scoped", `typedef Callback = void Function(int a);
typedef int Num = int;
class C {}
`],
    // ---- top level late / var / const ----
    ["top-level-vars", `late int x = 0;
final y = 1;
const z = 2;
var w = 3;
`],
    // ---- deprecated inherited member with @override ----
    ["override-getter", `class A {
  int get value => 1;
}
class B extends A {
  @override
  int get value => 2;
}
`],
    // ---- class member inferred type with declared field ----
    ["class-field-generic", `class C {
  List<Int> items = [];
  final Map<String, int> m = {};
}
`],
    // ---- scope prefix for member method ----
    ["method-scope", `class A {
  void m() {}
}
`],
    // ---- top level function generic ----
    ["generic-func", `T f<T>(T a) => a;
`],
  ]
  for (const [label, code, filePath] of cases) {
    await run(label, code, filePath ?? "/tmp/probe-x/lib/x.dart")
  }
}
