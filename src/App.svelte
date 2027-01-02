<script lang="ts">
  import LibraryPage from './lib/LibraryPage.svelte'
  import { parseItemId, parseRoute, routes } from './lib/router'
  import UnsavedDrafts from './lib/UnsavedDrafts.svelte'
  import UpdatePrompt from './lib/UpdatePrompt.svelte'

  let hash = $state(location.hash)
  const current = $derived(parseRoute(hash))
  const title = $derived(routes.find((route) => route.id === current)!.label)
</script>

<svelte:window onhashchange={() => (hash = location.hash)} />

<header>
  <strong>GM Screen</strong>
  <nav aria-label="Main">
    {#each routes as route (route.id)}
      <a href="#/{route.id}" aria-current={current === route.id ? 'page' : undefined}>
        {route.label}
      </a>
    {/each}
  </nav>
</header>

<main>
  <UnsavedDrafts />
  <h1 class="visually-hidden">{title}</h1>
  {#if current === 'library'}
    <LibraryPage itemId={parseItemId(hash)} />
  {:else}
    <p>Coming soon.</p>
  {/if}
</main>

<UpdatePrompt />
