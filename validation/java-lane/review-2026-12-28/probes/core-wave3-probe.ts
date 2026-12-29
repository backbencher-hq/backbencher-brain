/**
 * core-wave3-probe.ts — wave-3 core analyzer probes (JAVA-W3-C-001..003 + A-016).
 *
 * Each arm writes a scratch .java file and runs the PRODUCTION `parseFile` on it (the same path
 * `script/m14/java-probe.ts` uses) and prints the relationships that show the wave-3 behaviour.
 * Run: bun run validation/java-lane/review-2026-12-28/probes/core-wave3-probe.ts
 */
import { parseFile } from "../../../../src/ast/pool-worker"
import { mkdtempSync, writeFileSync } from "node:fs"
import * as os from "node:os"
import * as path from "node:path"

const dir = mkdtempSync(path.join(os.tmpdir(), "core-w3-"))
let seq = 0
async function run(name: string, src: string, type?: string) {
  const f = path.join(dir, `P${++seq}.java`)
  writeFileSync(f, src)
  const r: any = await parseFile(f, dir)
  console.log(`\n== ${name}`)
  for (const rel of r.relationships ?? []) {
    if (type && String(rel.type) !== type) continue
    const md = rel.metadata ?? {}
    const owner = md.owner ? ` owner=${md.owner}/${md.ownerEvidence ?? ""}` : ""
    console.log(`  ${rel.type}\t${rel.source}\t-> ${rel.target}\tline=${rel.line_number}${owner}`)
  }
}

// W3-C-001: method-reference operands must not become bare-read `uses`
await run("C-001 method-reference operands (uses)", `package p;
class A {
  int f;
  void childWork() {}
  static void staticWork() {}
  void refs() {
    Runnable a = this::childWork;
    Runnable b = f::hashCode;
    Runnable c = A::staticWork;
  }
}`, "uses")

// W3-C-002: primitive-array receiver has no class owner
await run("C-002 primitive array .length owner", `package p;
class A {
  void m(byte[] param) {
    byte[] local = new byte[1];
    int n = param.length;
    int k = local.length;
  }
}`, "uses")

// W3-C-003: project chains typed through each class's own return; library chains stay owner-less
await run("C-003 project chain + library chain (calls)", `package p;
class A {
  static class P { Q get() { return null; } }
  static class Q { void act() {} }
  static class Base { R baseGet() { return null; } }
  static class Sub extends Base { }
  static class R { void run() {} }
  void m(P p, Sub s, java.util.List<String> xs) {
    p.get().act();
    s.baseGet().run();
    xs.get(0).trim();
  }
}`, "calls")

// C-003 negative control: a foreign receiver must not inherit an unrelated class's return type
await run("C-003 negative control (calls)", `package p;
class A {
  void m(External e) {
    e.make().go();
  }
  static class B { X make() { return null; } }
  static class X { void go() {} }
}
class External { Y make() { return null; } }
class Y { void go() {} }`, "calls")
