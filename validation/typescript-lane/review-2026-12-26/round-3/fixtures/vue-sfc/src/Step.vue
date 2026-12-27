<template><div>{{ title }}</div></template>
<script lang="ts" setup>
defineOptions({ name: 'ElStepCard' })
defineProps<{ title: string }>()
</script>
