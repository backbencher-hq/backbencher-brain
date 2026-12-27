# fixture: python/decorator-argument-call-is-a-call
# A decorator application is not a call, but an expression INSIDE its argument is ordinary
# code evaluated at declaration time: `@app.route(helper())` calls `helper()`. Before this
# rule the whole decorator subtree was refused, so the real call was dropped.
def helper():
    return 1


def deco(x):
    def wrap(fn):
        return fn
    return wrap


@deco(helper())
def f():
    return 0


class C:
    @deco(helper())
    def m(self):
        return 1
