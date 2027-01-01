import * as path from "path"
import { RealTypeScriptAnalyzer } from "../../../../src/ast/real-typescript-analyzer"
const R = process.env.HOME + "/bb_tests/repositories/element-plus"
const Proto: any = (RealTypeScriptAnalyzer as any).prototype
const root = Proto.findProjectRoot.call({}, path.join(R, "packages/components/form/src/form.ts"))
const pkgs: Set<string> = Proto.projectPackageNames.call({}, root)
console.log("root:", root)
console.log("has @element-plus/hooks:", pkgs.has("@element-plus/hooks"), "| has @element-plus/utils:", pkgs.has("@element-plus/utils"), "| size:", pkgs.size)
console.log("sample:", [...pkgs].filter((n: string) => n.startsWith("@element-plus")).slice(0, 6).join(", "))
