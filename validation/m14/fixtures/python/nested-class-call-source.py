# fixture: python/nested-class-call-source
# A nested class's calls are attributed to the nested class's own method, and the nested
# class's own symbol carries no ownerName (a class inside a method/function is a local of
# it — `Outer.Local` does not resolve), so no `contains` is published for it.
def make():
    return 1


class Outer:
    def method(self):
        class Local:
            def run(self):
                return make()
        return Local()


def factory():
    class Helper:
        def build(self):
            return make()
    return Helper()
