<script lang="ts">
export default { name: 'Coexist', inheritAttrs: false }
export const named = 1
</script>
<script setup lang="ts">
import { ref } from 'vue'
const el = ref<HTMLElement>()
const Child = defineAsyncComponent(() => import('./Child.vue'))
const target = ref()
function vFocus(el: any) { el.focus() }
</script>
<template>
  <div ref="el">
    <Child ref="target" v-focus v-my-directive="target" />
    <template v-for="i in 3" :key="i"><span>{{ i }}</span></template>
    <slot-wrapper><template #scoped="{ x }">{{ x }}</template></slot-wrapper>
    <KeepAlive><component :is="Child" /></KeepAlive>
  </div>
</template>
