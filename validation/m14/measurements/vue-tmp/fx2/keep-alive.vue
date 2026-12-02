<script setup lang="ts">
import RealChild from './RealChild.vue'
</script>
<template>
  <keep-alive><RealChild /></keep-alive>
  <KeepAlive><RealChild /></KeepAlive>
</template>
