// cpp/type-position-references-1016 — a type NAMED IN A DECLARATION is a `references` row.
//
// `references` is "a mention of a name that is not a call, a use or a containment". Until the deep
// review this lane emitted it ONLY for `using`-dependencies (1,882 rows whole-population), so a
// field's type, a parameter's type, a local's type and a return type were mentions the graph did not
// carry — while the C lane emits exactly these (its #1003 class).
//
// THE POSITIVES, one per type position the rule reads:
//   field      Holder::p    -> Point
//   parameter  distance()   -> Point (both parameters)
//   return     make()       -> Point
//   local      use_local()  -> Point
//   alias      PointAlias   -> Point
//
// THE NEGATIVES, one per way the emission could over-reach:
//   * a BUILTIN type (`int`, `char`) names no declaration — no row;
//   * a NON-CLASS standard typedef (`size_t`) is the same case — no row;
//   * a MACRO INVOCATION's arguments are parsed as bare `type_identifier`s in parameter slots
//     (`TEST(my_case, keeps_its_locals)`), and they are not mentions of types — no row (the guard
//     that produced this fixture's third negative);
//   * a BASE CLASS is already `extends`, so it is not re-emitted as a reference: one construct, one
//     label.

struct Point {
    int x;
    int y;
};

struct Holder {
    Point *p;          // field position -> references Holder -> Point
    int count;         // builtin      -> NO row
};

class Derived : public Point {   // base position -> `extends` only, NOT a reference
public:
    Point *q;
};

typedef Point PointAlias;        // alias position -> references PointAlias -> Point

int distance(Point a, Point b);  // parameter positions -> references distance -> Point (twice, one line each)

Point make();                    // return position -> references make -> Point

void use_local() {
    Point local;                 // local position -> references use_local -> Point
    (void)local;
}

TEST(my_case, keeps_its_locals) {  // macro arguments -> NO reference rows
    Point inside;                  // ...but a REAL local inside the body still is one
    (void)inside;
}
