<script lang="ts">
  import { useRegisterSW } from 'virtual:pwa-register/svelte'

  const { needRefresh, offlineReady, updateServiceWorker } = useRegisterSW()

  function dismiss() {
    needRefresh.set(false)
    offlineReady.set(false)
  }
</script>

{#if $needRefresh || $offlineReady}
  <div class="toast" role="status">
    <span>{$needRefresh ? 'Update available.' : 'Ready to work offline.'}</span>
    {#if $needRefresh}
      <button onclick={() => updateServiceWorker(true)}>Reload</button>
    {/if}
    <button onclick={dismiss}>Dismiss</button>
  </div>
{/if}
