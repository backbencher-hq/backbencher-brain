<script lang="ts">
import { defineComponent } from 'vue'
import Base from './Base.vue'
export default defineComponent({
  name: 'MyComp',
  extends: Base,
  props: { label: String, n: { type: Number, default: 1 } },
  emits: ['save'],
  data() { return { local: 1 } },
  computed: { twice() { return this.local * 2 } },
  methods: { go() { this.$emit('save') } },
  mounted() {},
  components: { Inner },
})
</script>
<template><Inner /></template>
