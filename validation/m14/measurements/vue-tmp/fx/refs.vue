<script setup lang="ts">
import { ref } from 'vue'
const el = ref<HTMLElement>()
const comp = ref()
</script>
<template><div ref="el" /><Child ref="comp" /></template>