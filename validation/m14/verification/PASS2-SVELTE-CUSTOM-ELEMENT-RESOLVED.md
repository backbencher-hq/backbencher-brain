# svelte's `my-custom-element` — SETTLED from the corpus source. The analyzer is wrong, and pass 1's rule needs narrowing.

The differential reported one MISSING row, and I flagged it as the highest-stakes item of the pass because
pass 1's 119-row fabrication fix is built on the rule it questions:

```
renders (expr) -> my-custom-element
  packages/svelte/tests/runtime-legacy/samples/attribute-casing-custom-element/main.svelte
```

## The question was: is a hyphenated lowercase tag markup or a component?

**Pass 1's rule (taken from the compiler):** uppercase-first **or** dotted ⇒ `Component`; anything else ⇒
`RegularElement`. `my-custom-element` is lowercase and dot-free, so **under that rule it is markup**, and the
analyzer correctly publishes nothing.

**The corpus says otherwise, and the corpus wins.** From the fixture file itself:

```svelte
22:  window.customElements.define('my-custom-element', MyCustomElement);
25:  <my-custom-element camelCase={{ text: 'World' }} />
```

## The verdict: this is a REAL INSTANTIATION, not markup

**`customElements.define('my-custom-element', MyCustomElement)`** registers a custom element class, and
`<my-custom-element>` on line 25 **instantiates it**. That is a genuine component render — a user-authored
class is being constructed — and the whole point of the fixture is to prove svelte passes `camelCase` through
to a web component's property setter (`set camelCase(obj) { … this.render(); }`).

**So the correct classification is three-way, not two-way:**

| tag shape | classification | authority |
| --- | --- | --- |
| uppercase-first (`<Child/>`, `<KeepAlive/>`) | **component** | compiler regex `\p{Lu}` branch |
| contains a dot (`<object.property/>`) | **dynamic component** | compiler regex dotted branch |
| **hyphenated lowercase, REGISTERED via `customElements.define`** | **component — a web component** | **this fixture** |
| other lowercase (`<div>`, `<marquee>`, `<x>`) | **markup** | compiler regex + pass 1's 119-row census |

**`my-custom-element` is lowercase and dot-free, which is exactly what a custom element must be** — the
`customElements.define` spec requires a hyphen. **So the hyphen is not a coincidence of this tag; it is the
spec's own marker for "this is a custom element, not an unknown HTML tag."**

## What pass 1 got right AND what it got wrong

**Right, and it must not be reverted:** the 119 markup rows pass 1 removed (`marquee` 8, `custom-element` 9,
`x` 10, `y` 6, `menuitem`, `f:table`) were genuinely markup. **None of them is registered via
`customElements.define`.** Pass 1's fix stands in full.

**Wrong by omission:** the rule has a **third** branch that pass 1's compiler-regex reading did not reach —
a hyphenated tag that the file **defines** as a custom element is a component. The compiler regex alone cannot
see this because **registration is a runtime call in the `<script>`, not a property of the tag's spelling.**

## The fix, and the proof it cannot regress pass 1

The analyzer must publish a `renders` edge for a hyphenated lowercase tag **when the same file (or the project
index) registers that name via `customElements.define`.** This is a **narrow, evidence-gated** extension:

- **`marquee`, `x`, `y`, `custom-element`, `menuitem`, `f:table` have no `customElements.define`**, so the 119
  rows stay removed. **The fix cannot re-open pass 1's fabrication.**
- **`my-custom-element` has one**, so the real instantiation is published.

**Required proof before this counts:**
1. A fixture with `<my-custom-element>` **plus** `customElements.define('my-custom-element', …)` → expects a
   `renders` edge.
2. A **negative control** in the same fixture: `<unregistered-element>` with **no** `define` → must **not**
   emit, proving the gate is evidence-based and not "any hyphenated tag is a component."
3. A mutant that reverts to the two-way rule → the fixture must fail.
4. **Re-measure pass 1's 119-row closure** to prove it is still 0 fabricated.

**Until that lands, the honest status is: the analyzer drops one real component render, the differential caught
it, and the rule needs a third branch.**

## The transferable finding

**"Is this name a component?" cannot be answered from the tag's SPELLING alone when the language also allows
runtime registration.** Svelte, Vue (via `app.component`), and React (via JSX shadowing) all let a
lowercase-looking thing become a component through a **statement elsewhere in the file**. **A syntactic rule is
necessary and not sufficient; the missing half is a registration census.** Pass 1's mistake was not the regex —
it was believing a regex could be the whole answer.
