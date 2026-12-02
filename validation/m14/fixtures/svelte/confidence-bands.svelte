<script lang="ts">
  import { derived, writable } from 'svelte/store'

  export let label = 'x'

  const source = writable(0)
  const doubled = derived(source, ($n) => $n * 2)

  class Box { value = 1 }

  const box = new Box()
  let count = 0

  function bump() {
    count += 1
    box.value = count
    return doubled
  }
</script>

<p on:click={bump}>{label}: {count} {$doubled}</p>
