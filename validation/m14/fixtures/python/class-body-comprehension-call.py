"""A call INSIDE a comprehension in a CLASS BODY still runs while the class body is evaluated.

Lifted from wagtail's `images/forms.py`, where `format = forms.ChoiceField(choices=[... for f in
get_image_formats()])` is the shape: the outer call is attributed to the class and so is the one in the
comprehension's iterable, because both execute at class-definition time. Found by a 1,316-file accuracy
run as the ONE disagreement between the analyzer and the independent oracle — and the ORACLE was blind,
because its class-body walk returned on every comprehension. That is why this file exists: the fixture
corpus had no such shape, so nothing could catch the mirror going stale.
"""


def helper():
    return 1


class Holder:
    values = [helper() for _ in range(3)]

    def run(self):
        return helper()
