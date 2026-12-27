import { ASTEngine } from "../../../../src/ast/engine"
const tsx = await ASTEngine.parseFile("probe.tsx", "export function A(){ return <div/> }\nexport const x = <a/>\n")
const ts = await ASTEngine.parseFile("probe.ts", "export function B(){}\n")
console.log("tsx language:", tsx.language, "| ts language:", ts.language)
const tsx2 = await ASTEngine.parseFile("probe.mts", "export const a = 1\n")
const tsx3 = await ASTEngine.parseFile("probe.cts", "export const a = 1\n")
console.log("mts:", tsx2.language, "cts:", tsx3.language)
