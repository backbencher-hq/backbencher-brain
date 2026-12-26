# fixture: python/function-local-import-source
# The import author is the scope that writes it: a module-level import is the module's
# dependency, while an import inside `def f()` binds a local name and belongs to `f`. Before
# this rule `import os` inside a function was published with the MODULE as source, saying the
# file imports `os` at module scope.
import sys


def local_imports():
    import os
    from collections import OrderedDict
    return os, OrderedDict


class Loader:
    def load(self):
        import json
        return json
