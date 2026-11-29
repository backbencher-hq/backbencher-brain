/**
 * SCALA — does a TYPE PARAMETER ever become a symbol, and is it then referenceable?
 *
 * The question the references cause analysis turns on. `references` is the lane's largest
 * non-resolved block (322,518 edges / 70,275 resolved on the committed instrument), and the
 * largest single class inside it is a target shaped like a Scala TYPE PARAMETER (`F` 1,271,
 * `A` 1,229, `B` 454 … : 4,019 of 14,600 non-resolved rows on the cats-effect population).
 *
 * A Scala type parameter is a BINDING, not a declaration a graph can point at — unless the
 * analyzer publishes it as one. Java solved exactly this problem and the remedy is shipped:
 * `emitJavaTypeParameterSymbols` (real-java-analyzer.ts:6885) publishes each `type_parameter`
 * as a `SymbolKind.Type` symbol with the name KEPT BARE, because the edges already name `V`
 * and `Box.V` would leave them unresolved again. Its own comment records the measurement:
 * 1,588 `references` rows naming a declaration that existed nowhere (V 815, K 773).
 *
 * So this probe asks the scala side of the same question, and prints the counts a decision
 * needs: how many type parameters exist, whether any is published, and whether the
 * `references` rows name them.
 *
 * USAGE (light — parses ONE synthetic file, no corpus walk, no arm token):
 *   npx tsx script/m14/tmp/scala-typeparam-probe.ts
 */
import { writeFileSync } from "node:fs"
import { resolve } from "node:path"

const ROOT = resolve(import.meta.dirname ?? ".", "../../..")
const { ASTEngine } = await import(resolve(ROOT, "src/ast/engine"))
const { RealScalaAnalyzer } = await import(resolve(ROOT, "src/ast/real-scala-analyzer"))

const SRC = `package p

class Box[A](val v: A) {
  def map[B](f: A => B): Box[B] = new Box(f(v))
  def widen[CC >: A]: List[CC] = List(v)
}

object Free {
  def identity[C](x: C): C = x
}

trait Service[F[_]] {
  def run[T](t: T): F[T]
}
`
const file = resolve(ROOT, "validation/m14/tmp/scala-typeparam-probe.scala")
writeFileSync(file, SRC)
const { tree } = await ASTEngine.parseTree(file, SRC)
const a: any = new RealScalaAnalyzer()
const out = a.analyze(tree.rootNode, SRC, file)

const symbols: any[] = out.symbols ?? []
const rels: any[] = out.relationships ?? []
const refs = rels.filter((r) => r.type === "references")

// Every type parameter the probe source declares, by name.
const DECLARED = ["A", "B", "CC", "C", "F", "T"]
const publishedTypeParams = symbols.filter((s) => DECLARED.includes(String(s.name)))

console.log("scala type-parameter probe")
console.log(`  declared type parameters in the probe source: ${DECLARED.length} (${DECLARED.join(", ")})`)
console.log(`  symbols the analyzer publishes  : ${symbols.length}`)
console.log(`  of those, a TYPE PARAMETER      : ${publishedTypeParams.length}`)
console.log(`  references edges                : ${refs.length}`)
const namingTp = refs.filter((r) => DECLARED.includes(String(r.target)))
console.log(`  of those, naming a type param   : ${namingTp.length}`)
console.log("")
console.log("  published symbols:", symbols.map((s) => `${s.name}:${s.kind}`).join(" "))
console.log("  references rows  :", refs.map((r) => `${r.source}->${r.target}`).join(" "))
console.log("")
if (publishedTypeParams.length === 0) {
  console.log("  => NO type parameter is published as a symbol, so every `references -> A|B|F|T` row names")
  console.log("     a declaration the store does not hold and CANNOT resolve. This is the same defect")
  console.log("     java fixed with emitJavaTypeParameterSymbols (real-java-analyzer.ts:6885).")
} else {
  console.log("  => type parameters ARE published; the residual is then a key-space question, not this one.")
}
