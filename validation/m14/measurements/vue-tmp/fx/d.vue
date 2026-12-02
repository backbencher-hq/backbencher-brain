<script setup lang="ts">
const model = defineModel<string>()
const count = defineModel<number>('count', { default: 0 })
const slots = defineSlots<{ default(): any; header(props: { x: number }): any }>()
defineExpose({ model, count })
defineOptions({ name: 'ModelComp', inheritAttrs: false })
const m2 = defineModel<string[]>({ default: () => [] })
</script>
<template><slot name="header" :x="1" /><slot /><div>{{ model }}</div></template>
