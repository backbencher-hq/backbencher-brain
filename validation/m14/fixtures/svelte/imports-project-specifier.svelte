<script>
	// THE JSD53 SPELLING, on all three relative shapes the delegate distinguishes.
	// A RELATIVE specifier publishes the DECLARED name BARE — that is the only spelling a name
	// resolver can bind — and a PACKAGE specifier keeps `<module>:<item>` because the item is
	// external and the module half is what the claim is about. The controls are in the same file
	// so a mutant cannot be "caught" by re-spelling everything.
	import { declared } from './local.js';
	import { named as aliased } from './other.js';
	import Widget from './Widget.svelte';
	import { mapState } from 'vuex';
	import { writable } from 'svelte/store';
</script>

<p>{declared}{aliased}</p>
<Widget />
