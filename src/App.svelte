<script lang="ts">
  import { parseRoute, routes } from './lib/router'
  import UpdatePrompt from './lib/UpdatePrompt.svelte'

  let current = $state(parseRoute(location.hash))
  const title = $derived(routes.find((route) => route.id === current)!.label)
</script>

<svelte:window onhashchange={() => (current = parseRoute(location.hash))} />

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
  <h1>{title}</h1>
  <p>Coming soon.</p>
</main>

<UpdatePrompt />
