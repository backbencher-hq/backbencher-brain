import subprocess
import sys


def test_web_app():
    return subprocess.run([sys.executable, "-m", "web.app"])
