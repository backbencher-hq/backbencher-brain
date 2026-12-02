<script setup lang="ts">
import RealChild from './RealChild.vue'
</script>
<template>
  <suspense><RealChild /></suspense>
  <Suspense><RealChild /></Suspense>
</template>
