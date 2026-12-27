# Python spawn sites: a direct script literal (cross-language when the target is a
# non-Python script) and `sys.executable -m pkg.tool` (module invocation).
import subprocess
import sys


def run_tool():
    return subprocess.run(["node", "../web/api.ts"])


def run_module():
    return subprocess.run([sys.executable, "-m", "pkg.tool"])
