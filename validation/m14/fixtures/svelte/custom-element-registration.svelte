<script>
	// THE NEGATIVE CONTROL LIVES IN THE SAME FILE. `<registered-element>` is declared here by
	// `customElements.define`, so the third branch publishes a `renders` edge for it. The tag
	// `<unregistered-element>` is hyphenated and lowercase in exactly the same way and is NEVER
	// registered, so it must stay markup — that pair is what proves the gate is REGISTRATION
	// rather than "any hyphenated tag is a component", which is the form of this rule that would
	// re-open pass 1's 119-row fabrication.
	class RegisteredElement extends HTMLElement {
		set camelCase(value) {
			this._value = value;
		}
	}
	window.customElements.define('registered-element', RegisteredElement);
</script>

<registered-element camelCase={{ text: 'World' }} />
<unregistered-element camelCase={{ text: 'World' }} />
<div class="plain-markup">not a component</div>
<marquee>still markup — pass 1 removed this</marquee>
