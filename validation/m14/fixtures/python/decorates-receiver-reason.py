"""R6-A01: a DOTTED decorator whose root is a module-level VALUE (`register = template.Library()`,
`app = Flask(...)`) is a member of a runtime object, not a dangling name. The decorates row
now carries `reasonCode: dispatch-on-receiver` (the same classification the call emitter gives a
member call), so the verdict axis places it on declared-dynamic instead of UNEXPLAINED.
An IMPORTED module root (`@functools.wraps`), an in-file class root (`@Cls.deco`), and a bare
decorator are NOT coded: the import-evidence claim / qualified route classifies those."""

import functools

from django import template


class Registry:
    def route(self, path):
        return lambda fn: fn


app = Registry()
register = template.Library()


@app.route("/x")
def app_view():
    return 1


@register.simple_tag
def my_tag():
    return 2


@functools.wraps(print)
def wrapped():
    return 3


class Cls:
    @staticmethod
    def deco(fn):
        return fn


@Cls.deco
def class_decorated():
    return 4
