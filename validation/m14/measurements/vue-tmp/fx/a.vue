<script setup lang="ts">
import { ref, reactive, computed, watch, provide, inject, onMounted } from 'vue'
const props = defineProps<{ title: string; count?: number }>()
const defaults = withDefaults(defineProps<{ size?: string }>(), { size: 'md' })
const emit = defineEmits<{ (e: 'change', v: number): void; (e: 'close'): void }>()
const slots = defineSlots<{ default(): any; header(p: { x: number }): any }>()
defineExpose({ focus })
const count = ref(0)
const state = reactive({ a: 1, b: 2 })
const doubled = computed(() => count.value * 2)
watch(count, (n) => { console.log(n) })
provide('myKey', count)
const injected = inject('myKey')
onMounted(() => { focus() })
function focus() { count.value++ }
const useCounter = () => { const n = ref(0); return { n } }
const { n } = useCounter()
</script>
<template>
  <div><slot name="header" :x="count" /><slot /></div>
  <Child v-if="count" :title="props.title" @change="(v) => emit('change', v)" v-model="count" />
  <component :is="count ? 'Child' : 'Other'" />
  <AsyncComp />
</template>
