<script setup lang="ts">
const emit = defineEmits(['click'])
function bump() { emit('click') }
</script>
<template><button @click="bump">go</button></template>
