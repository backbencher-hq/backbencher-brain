# fixture: python/nested-def-self-is-a-local
# A `self` PARAMETER of a def nested inside a method is that function's own local, not the
# enclosing class's implicit receiver. `outer_fn.other()` must carry NO owner — the enclosing
# class `C` is not the type of the object `inner`'s caller passes — while a nested def that
# closes over the outer method's `self` keeps the class owner.
class C:
    def other(self):
        return 1

    def m(self):
        def inner(self):
            return self.other()

        def closure():
            return self.other()

        return inner, closure
