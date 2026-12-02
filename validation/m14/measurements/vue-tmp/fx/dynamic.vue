<script setup lang="ts">
import { shallowRef } from 'vue'
const cur = shallowRef('A')
</script>
<template><component :is="cur" /><component is="B" /></template>