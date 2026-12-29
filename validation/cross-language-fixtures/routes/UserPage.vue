<script setup lang="ts">
async function loadVueUser(id: string) {
  return fetch(`/api/users/${id}`)
}
</script>

<template>
  <div>{{ loadVueUser('7') }}</div>
</template>
