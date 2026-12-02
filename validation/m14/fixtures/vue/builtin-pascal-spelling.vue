<script setup lang="ts">
// NO import and NO components: registration — every tag below is a VUE BUILTIN.
// A component named `RealChild` is the one legitimate render and the positive control.
import RealChild from './RealChild.vue'
</script>

<template>
  <Transition name="fade"><div /></Transition>
  <TransitionGroup tag="ul"><li /></TransitionGroup>
  <KeepAlive><RealChild /></KeepAlive>
  <Teleport to="body"><div /></Teleport>
  <Suspense><RealChild /></Suspense>
  <KeepAlive><Component :is="RealChild" /></KeepAlive>
</template>
