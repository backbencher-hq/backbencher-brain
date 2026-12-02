<script setup lang="ts">
defineSlots<{ default(): any; named(p: { a: number }): any }>()
</script>
<template><slot /><slot name="named" :a="1" /></template>