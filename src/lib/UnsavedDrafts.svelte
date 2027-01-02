<script lang="ts">
  import { retained, retry } from './retained'

  const retryAll = () => $retained.forEach(({ session }) => void retry(session))
</script>

<svelte:window
  onbeforeunload={(event) => {
    if (!$retained.length) return
    retryAll()
    event.preventDefault()
  }}
  onpagehide={retryAll}
/>
<svelte:document
  onvisibilitychange={() => {
    if (document.visibilityState === 'hidden') retryAll()
  }}
/>

{#each $retained.filter((entry) => entry.failed) as { session } (session.id)}
  <div class="banner" role="alert">
    Unsaved changes in <a href="#/library/{session.id}">{session.item.title}</a>.
    Keep this page open.
    <button onclick={() => retry(session)}>Retry</button>
  </div>
{/each}
