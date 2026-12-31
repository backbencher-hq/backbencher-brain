/**
 * core-wave4-probe.ts — wave-4 core analyzer probes: JAVA-W4-C-001 (receiver-position import
 * claim), JAVA-W4-C-002 (nested Outer.Inner receiver leaf), JAVA-W4-C-006 (implicit java.lang
 * receiver-import claim, JLS 7.3).
 *
 * Each arm builds a COMPLETE project index over a temp directory (the fail-closed claims need
 * projectIndex.complete === true) and runs the production `parseFile`, printing the claim
 * metadata on the calls/uses rows.
 * Run: bun run validation/java-lane/review-2026-12-29/probes/core-wave4-probe.ts
 */
import { buildProjectIndexFromDisk, JAVA_DECLARATION_SPEC } from "../../../../src/ast/project-index"
import { parseFile } from "../../../../src/ast/pool-worker"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import * as os from "node:os"
import * as path from "node:path"

const dir = mkdtempSync(path.join(os.tmpdir(), "core-w4-"))
mkdirSync(path.join(dir, "p"), { recursive: true })
writeFileSync(path.join(dir, "p", "Other.java"), `package p;\nclass Other { void helper() {} }\n`)
writeFileSync(path.join(dir, "p", "Use.java"), `package p;
import org.eclipse.swt.widgets.Text;
class Use {
  private Text outputFolderText;
  private StringBuilder sb;
  private Other other;
  void m() {
    outputFolderText.getText();
    sb.append("x");
    other.helper();
  }
}
`)

async function run(label: string, src: string) {
  writeFileSync(path.join(dir, "p", "Use.java"), src)
  const files = [path.join(dir, "p", "Other.java"), path.join(dir, "p", "Use.java")]
  const built: any = await buildProjectIndexFromDisk(
    path.join(process.cwd(), "wasm", "tree-sitter-java.wasm"), files, JAVA_DECLARATION_SPEC)
  built.complete = true
  const r: any = await parseFile(files[1]!, dir, { projectIndex: built } as any)
  console.log(`\n== ${label}`)
  for (const rel of r.relationships ?? []) {
    if (rel.type !== "calls" && rel.type !== "uses") continue
    const md = rel.metadata ?? {}
    if (!md.owner) continue
    console.log(`  ${rel.type}\t${rel.target}\towner=${md.owner}\treceiverImport=${JSON.stringify(md.receiverImport ?? null)}`)
  }
}

// C-001: single-type-imported external owner -> receiverImport claim
await run("C-001 imported external owner", `package p;
import org.eclipse.swt.widgets.Text;
class Use { private Text outputFolderText; void m() { outputFolderText.getText(); } }
`)

// C-006: implicit java.lang owner (JLS 7.3, no import edge) -> synthesised java.lang.<Owner>
await run("C-006 implicit java.lang owner", `package p;
class Use { private StringBuilder sb; private String s; void m() { sb.append("x"); s.length(); } }
`)

// C-006 negative: a file-local class of the same name shadows java.lang -> no claim
await run("C-006 negative: file-local StringBuilder shadows java.lang", `package p;
class Use {
  private StringBuilder sb;
  void m() { sb.append("x"); }
  static class StringBuilder { void append(String s) {} }
}
`)

// C-002: in-file nested receiver leaf
await run("C-002 nested Outer.Inner owner", `package p;
class Outer { static class Inner { void go() {} } }
class Use { void m(Outer.Inner i) { i.go(); new Outer.Inner().go(); } }
`)
