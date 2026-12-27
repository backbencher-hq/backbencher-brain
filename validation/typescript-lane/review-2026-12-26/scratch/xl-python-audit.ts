import { extractBridgeFacts } from "../../../../src/ast/bridge-extract"
import { ASTEngine } from "../../../../src/ast/engine"
async function facts(name: string, src: string, filePath = "app.py") {
  const t: any = await ASTEngine.parseTree(filePath, src)
  const f = extractBridgeFacts({ language: "python", filePath, content: src, tree: t.tree.rootNode })
  console.log("==", name, JSON.stringify(f.map((x: any) => ({ m: x.mechanism, r: x.role, k: x.contractKey, from: x.from?.name, to: x.to?.name }))))
}
await facts("subprocess.run", `import subprocess\nsubprocess.run(["python3", "tool.py"])`)
await facts("subprocess -m", `import subprocess, sys\nsubprocess.run([sys.executable, "-m", "pkg.tool"])`)
await facts("ctypes", `import ctypes\nlib = ctypes.CDLL("native.so")\nadd_numbers = lib.add_numbers`)
await facts("url_prefix", `from flask import Blueprint\nbp = Blueprint("x", __name__, url_prefix="/api")\n@bp.route("/orders", methods=["POST"])\ndef create(): pass`)
await facts("apirouter prefix", `from fastapi import APIRouter\nrouter = APIRouter(prefix="/v1")\n@router.get("/items")\ndef items(): pass`)
await facts("relative import", `from .util import helper\ndef f(): return helper()`)
await facts("absolute import", `from pkg.util import helper\ndef f(): return helper()`)
