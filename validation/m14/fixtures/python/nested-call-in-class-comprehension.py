"""R6-A04: a NESTED call inside a class-body comprehension is a real call — both the outer
call and the call in its argument list run while the class body executes. The analyzer
emits both; the oracle's class-body comprehension walk returned after the outer callee, so
the inner call was invisible to the differential (cython Optimize.py: 6 rows, calls 103 vs
97)."""


class A:
    TABLE = {k: outer(inner(k)) for k in range(3)}

    ITEMS = [build(make(x)) for x in (1, 2)]


def outer(v):
    return v


def inner(v):
    return v


def build(v):
    return v


def make(v):
    return v
