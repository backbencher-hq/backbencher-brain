import { extractBridgeFacts } from "../../../../src/ast/bridge-extract"
import { ASTEngine } from "../../../../src/ast/engine"
async function facts(name: string, src: string, filePath: string, lang: string) {
  const t: any = await ASTEngine.parseTree(filePath, src)
  const f = extractBridgeFacts({ language: lang, filePath, content: src, tree: t.tree.rootNode })
  console.log("==", name, JSON.stringify(f.map((x: any) => ({ m: x.mechanism, r: x.role, k: x.contractKey, to: x.to?.name }))))
}
await facts("py subprocess", `import subprocess\nsubprocess.run(["python3", "tool.py"])`, "app.py", "python")
await facts("py ctypes", `import ctypes\nlib = ctypes.CDLL("native.so")`, "app.py", "python")
await facts("py url_prefix", `from flask import Blueprint\nbp = Blueprint("x", __name__, url_prefix="/api")\n@bp.route("/orders", methods=["POST"])\ndef c(): pass`, "app.py", "python")
await facts("py relative import", `from .util import helper`, "app.py", "python")
await facts("py absolute import", `import pkg.util`, "app.py", "python")
await facts("py methods AST", `from flask import Flask\napp=Flask(__name__)\n@app.route("/x", methods=["POST"])\ndef c(): pass`, "app.py", "python")
