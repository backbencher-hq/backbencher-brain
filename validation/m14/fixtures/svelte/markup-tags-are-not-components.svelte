<!-- fixture: svelte/markup-tags-are-not-components

     THE NAME RULE, PINNED. Svelte's compiler decides component vs markup by the tag's NAME
     (`regex_valid_component_name`, phases/1-parse/state/element.js:39 in the corpus checkout): a
     tag is a `Component` node iff it starts with an UPPERCASE letter or contains a DOT. Everything
     else is a `RegularElement`.

     The analyzer filtered with a hardcoded builtin VOCABULARY instead, so every valid element that
     vocabulary omitted was published as a component. Measured on the svelte corpus before this fix:
     119 such edges across 54 targets — `marquee` 8, `custom-element` 9, `x` 10, `y` 6,
     `menuitem` 2, `f:table` 2 …

     Each tag below is a REAL element the analyzer did NOT list: `marquee` and `menuitem` were
     dropped from HTML but browsers and Svelte still parse them, `custom-element` and `my-thing`
     are the custom-element shape (`is_custom_element_node`), and `f:table` is an XML-namespaced
     SVG descendant. `x`/`y`/`z` are the CSS-test alphabet.

     `Widget` is the over-suppression guard: the NAME RULE must still publish a real component, so
     a fix that widened the reserve until nothing was a component fails here rather than passing. -->
<script>
  import Widget from "./Widget.svelte"
</script>

<marquee>old web</marquee>
<menuitem>menu</menuitem>
<custom-element>x</custom-element>
<my-thing y="1" />
<x><y><z /></y></x>

<svg>
  <defs>
    <filter id="f1">
      <f:table />
    </filter>
  </defs>
</svg>

<Widget />
