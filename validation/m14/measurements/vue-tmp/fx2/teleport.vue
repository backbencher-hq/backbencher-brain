<script setup lang="ts">
import RealChild from './RealChild.vue'
</script>
<template>
  <teleport><RealChild /></teleport>
  <Teleport><RealChild /></Teleport>
</template>
