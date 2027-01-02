<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import type { Item } from './db'
  import { EditorSession } from './editorSession'
  import type { Library } from './library'
  import MarkdownEditor from './MarkdownEditor.svelte'
  import { headingSlug, renderMarkdown } from './renderMarkdown'
  import { reclaim, retire } from './retained'

  // The parent keys this component by item id.
  let {
    item,
    library,
    deleted = false,
  }: { item: Item; library: Library; deleted?: boolean } = $props()

  const session = untrack(
    () => reclaim(item.id) ?? new EditorSession(library, item),
  )
  session.onChange = () => {
    draft = session.draft
    status = session.state
    backup = session.backup
  }
  let draft = $state.raw(session.draft)
  let status = $state.raw(session.state)
  let backup = $state.raw(session.backup)
  const backupText = {
    pending: 'Backing up your edits…',
    saved: 'Your edits are kept as a conflicted copy.',
    partial:
      'Text is copied, but some titles or aliases are not. Change them to keep them.',
    failed: 'Your edits are NOT saved. Keep this page open.',
  }
  let mode: 'edit' | 'split' | 'preview' = $state('split')

  $effect(() => {
    const latest = item
    untrack(() => session.sync(latest))
  })

  const statusText = $derived(
    status.kind === 'name'
      ? `Text saved, title and aliases not: ${status.message}`
      : status.kind === 'error'
        ? `Not saved: ${status.message}`
        : {
            saved: 'Saved',
            dirty: 'Unsaved',
            saving: 'Saving…',
            conflict: 'Changed in another tab',
          }[status.kind],
  )

  let deleteError = $state('')
  let preview: HTMLElement | undefined = $state()

  async function remove() {
    if (!confirm(`Delete "${item.title}"? This cannot be undone.`)) return
    deleteError = ''
    try {
      await session.remove()
      location.hash = '#/library'
    } catch (error) {
      deleteError = `Could not delete: ${error}`
    }
  }

  // `#section` links scroll the preview; `#/...` links are app routes.
  function followFragment(event: MouseEvent) {
    const link = (event.target as Element).closest('a')
    const href = link?.getAttribute('href')
    if (!href?.startsWith('#') || href.startsWith('#/')) return
    event.preventDefault()
    const target = headingSlug(decodeURIComponent(href.slice(1)))
    const headings = preview!.querySelectorAll('h1, h2, h3, h4, h5, h6')
    Array.from(headings)
      .find((heading) => headingSlug(heading.textContent) === target)
      ?.scrollIntoView({ block: 'nearest' })
  }

  onMount(() => {
    // Retry anything a reclaimed session failed to save.
    void session.flush()
    return () => void retire(session)
  })
</script>

<svelte:window
  onbeforeunload={(event) => {
    if (!session.unsaved) return
    void session.flush()
    event.preventDefault()
  }}
  onpagehide={() => void session.flush()}
/>
<svelte:document
  onvisibilitychange={() => {
    if (document.visibilityState === 'hidden') void session.flush()
  }}
/>

<section class="item" aria-label="Document">
  <label>
    Title
    <input
      value={draft.title}
      oninput={(e) => session.update({ title: e.currentTarget.value })}
    />
  </label>
  <div class="fields">
    <label>
      Tags (comma separated)
      <input
        value={draft.tags}
        oninput={(e) => session.update({ tags: e.currentTarget.value })}
      />
    </label>
    <label>
      Aliases (comma separated)
      <input
        value={draft.aliases}
        oninput={(e) => session.update({ aliases: e.currentTarget.value })}
      />
    </label>
  </div>

  <div class="toolbar">
    <div role="group" aria-label="View">
      {#each ['edit', 'split', 'preview'] as const as option (option)}
        <button aria-pressed={mode === option} onclick={() => (mode = option)}>
          {option}
        </button>
      {/each}
    </div>
    <span role="status">{statusText}</span>
    <button onclick={remove}>Delete</button>
  </div>

  {#if deleteError}
    <div class="banner" role="alert">{deleteError}</div>
  {/if}

  {#if status.kind === 'conflict'}
    <div class="banner" role="alert">
      {deleted
        ? 'This document was deleted.'
        : 'This document changed elsewhere.'}
      {backupText[backup]}
      {#if backup === 'failed' || backup === 'partial'}
        <button onclick={() => session.flush()}>Retry backup</button>
      {/if}
      {#if !deleted}
        <button onclick={() => session.reload(item)}>Discard my edits</button>
        <button onclick={() => session.overwrite()}>Keep mine</button>
      {/if}
    </div>
  {/if}

  <div class="panes {mode}">
    {#if mode !== 'preview'}
      <MarkdownEditor
        value={draft.body}
        onchange={(body) => session.update({ body })}
      />
    {/if}
    {#if mode !== 'edit'}
      <!-- Keyboard activation of a link also fires click. -->
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
      <article
        class="preview"
        aria-label="Preview"
        bind:this={preview}
        onclick={followFragment}
      >
        <!-- Sanitized in renderMarkdown. -->
        {@html renderMarkdown(draft.body)}
      </article>
    {/if}
  </div>
</section>
