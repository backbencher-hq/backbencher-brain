import { getParser } from "../src/ast/engine"
import { RealJavaScriptAnalyzer } from "../src/ast/real-javascript-analyzer"
const src = `class Base { queueTask() { return 1 } }
class Derived extends Base { run() { return this.queueTask() } }`
const parser = await getParser("javascript"); const a = new RealJavaScriptAnalyzer()
const res:any = a.analyze(parser.parse(src).rootNode, src, "src/x.js", undefined)
console.log(JSON.stringify(res.symbols, null, 1))
