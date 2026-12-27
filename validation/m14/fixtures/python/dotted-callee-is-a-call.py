"""REVIEW 2026-12-26 (PY-R-008/PY-R-009): two wrong-edge families fixed together.

A dotted callee is a CALL, not a construction of the in-file class that shares its
leaf: `obj.Widget()` names a member of `obj`, never `class Widget`. A constructor is
bare (`Widget(...)`). And a member WRITE target is not a member READ: the tuple
assignment, `del`, and `for`-target shapes were leaking `uses` rows.
"""


class Widget:
    def __init__(self):
        self.value = 1


def build(obj, items):
    obj.Widget()
    obj.value, self_missing = 1, 2
    for obj.value in items:
        pass
    del obj.value
    widget = Widget()
    print(obj.value)
    return widget
