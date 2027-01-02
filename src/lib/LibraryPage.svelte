<script module lang="ts">
  import { openDatabase } from './db'
  import { createLibrary } from './library'

  const library = createLibrary(openDatabase())
</script>

<script lang="ts">
  import { liveQuery } from 'dexie'
  import { untrack } from 'svelte'
  import type { Item } from './db'
  import { parseMarkdownFile } from './importMarkdown'
  import ItemEditor from './ItemEditor.svelte'
  import { nameKey } from './names'
  import { retained } from './retained'
  import { filterItems, listTags } from './search'

  let { itemId }: { itemId: string | undefined } = $props()

  const items = liveQuery(() => library.list())

  let query = $state('')
  let tag = $state('')
  let message = $state('')
  let fileInput: HTMLInputElement

  const tags = $derived(listTags($items ?? []))
  // Drop the filter when its last tagged document goes away.
  const activeTag = $derived(
    tags.find((name) => nameKey(name) === nameKey(tag)) ?? '',
  )
  const visible = $derived(filterItems($items ?? [], query, activeTag))
  const stored = $derived($items?.find((item) => item.id === itemId))
  // A draft that could not be saved stays reachable if its document is deleted.
  let recovered = $state.raw<Item>()
  $effect(() => {
    const draft = $retained.find(
      (entry) => entry.failed && entry.session.id === itemId,
    )
    if (draft) recovered = draft.session.item
    else if (untrack(() => recovered?.id) !== itemId) recovered = undefined
  })
  const selected = $derived(
    stored ?? (recovered?.id === itemId ? recovered : undefined),
  )

  // Ask the browser not to evict the library under storage pressure.
  const keepStorage = () => void navigator.storage?.persist?.()

  async function run(action: () => Promise<void>) {
    message = ''
    try {
      await action()
      keepStorage()
    } catch (error) {
      message = `Something went wrong: ${error}`
    }
  }

  const create = () =>
    run(async () => {
      const item = await library.add({})
      location.hash = `#/library/${item.id}`
    })

  const importFiles = () =>
    run(async () => {
      const files = [...(fileInput.files ?? [])]
      const contents = await Promise.all(
        files.map(async (file) =>
          parseMarkdownFile(file.name, await file.text()),
        ),
      )
      const added = await library.addAll(contents)
      fileInput.value = ''
      message = `Imported ${added.length} document(s).`
      if (added.length === 1) location.hash = `#/library/${added[0].id}`
    })
</script>

<div class="library">
  <aside aria-label="Documents">
    <div class="toolbar">
      <button onclick={create}>New document</button>
      <button onclick={() => fileInput.click()}>Import .md</button>
      <input
        type="file"
        accept=".md,.markdown,.txt"
        multiple
        hidden
        bind:this={fileInput}
        onchange={importFiles}
      />
    </div>
    {#if message}<p role="status">{message}</p>{/if}
    <input type="search" aria-label="Search library" placeholder="Search" bind:value={query} />
    {#if tags.length}
      <div class="tags" role="group" aria-label="Filter by tag">
        {#each tags as name (name)}
          <button
            aria-pressed={activeTag === name}
            onclick={() => (tag = activeTag === name ? '' : name)}
          >
            {name}
          </button>
        {/each}
      </div>
    {/if}
    <ul>
      {#each visible as item (item.id)}
        <li>
          <a
            href="#/library/{item.id}"
            aria-current={item.id === itemId ? 'page' : undefined}
          >
            {item.title}
          </a>
        </li>
      {/each}
    </ul>
    {#if $items && !visible.length}
      <p>{$items.length ? 'No matches.' : 'Your library is empty.'}</p>
    {/if}
  </aside>

  {#if selected}
    {#key selected.id}
      <ItemEditor item={selected} {library} deleted={!stored} />
    {/key}
  {:else}
    <p class="empty">
      {itemId && $items ? 'Document not found.' : 'Select or create a document.'}
    </p>
  {/if}
</div>
