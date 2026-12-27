# fixture: python/default-argument-call-source
# A default argument is evaluated when the `def` statement executes, in the scope that
# ENCLOSES the definition — not in the function's own body. `def outer(x=make())` calls
# `make` before `outer` exists, and a method's default runs while the class body runs.
def make():
    return 1


def outer(x=make()):
    return x


class C:
    def m(self, y=make()):
        return y

    def nested_default(self):
        def inner(z=make()):
            return z
        return inner
