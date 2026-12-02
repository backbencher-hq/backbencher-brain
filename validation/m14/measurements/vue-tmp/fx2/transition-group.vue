<script setup lang="ts">
import RealChild from './RealChild.vue'
</script>
<template>
  <transition-group><RealChild /></transition-group>
  <TransitionGroup><RealChild /></TransitionGroup>
</template>
