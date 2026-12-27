# fixture: python/decorator-payload-is-the-written-name
# The symbol's `decorators` payload carries the SAME written name the `decorates` edge
# targets: `@functools.wraps` is `functools.wraps` in both, `@app.route("/x")` is
# `app.route` in both, `@property` stays bare. The payload used to be the LEAF (`wraps`,
# `route`), which disagreed with the edge and lost the route a consumer needs.
import functools as ft
from dataclasses import dataclass


@app.route("/x")
def view():
    return 0


@ft.wraps(print)
def wrapped():
    return 1


@dataclass
class Model:
    value: int = 0


@staticmethod
def marker():
    return 2
