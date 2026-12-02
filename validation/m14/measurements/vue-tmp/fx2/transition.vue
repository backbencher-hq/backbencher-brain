<script setup lang="ts">
import RealChild from './RealChild.vue'
</script>
<template>
  <transition><RealChild /></transition>
  <Transition><RealChild /></Transition>
</template>
