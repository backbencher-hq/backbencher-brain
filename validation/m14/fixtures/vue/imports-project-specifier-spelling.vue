<script setup lang="ts">
// THE PROJECT-SPECIFIER SPELLING RULE (JSD53), REACHED THROUGH THE SFC SEAM.
//
// A relative/absolute specifier names a file THIS PROJECT owns, so the import's
// target is the DECLARED name, written BARE — the only spelling a name resolver
// can bind. A package specifier is external and keeps `module:item`, because a
// module-qualified claim is about a module this project does not declare.
//
// The SFC seam re-spelled BOTH halves as `module:item` (real-vue-analyzer.ts,
// the `<specifier>:<item>` completion written before JSD53), which contradicted
// the TypeScript delegate it is completing. Measured on vue-core's
// Header.vue: the delegate emitted `downloadProject`, the seam rewrote it to
// `./download/download:downloadProject`, and the differential reported one
// MISSING and one UNEXPLAINED row for the SAME edge.
//
// This fixture pins all four shapes side by side, so a regression in any one of
// them is visible rather than collapsing into "some imports are wrong":
//   named relative    -> bare        (helper)
//   default relative  -> bare        (Widget)   <- the branch the oracle missed
//   named package     -> module:item (ref)
//   default package   -> module:item (Vue)
import { helper, localOnly } from './helper';
import Widget from './widget.vue';
import { ref } from 'vue';
import Vue from 'vue';

function main() {
  helper();
  localOnly();
  return ref(Widget) && Vue;
}
</script>

<template>
  <div>{{ main() }}</div>
</template>
