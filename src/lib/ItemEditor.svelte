<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import type { Item } from './db'
  import { EditorSession } from './editorSession'
  import type { Library } from './library'
  import MarkdownEditor from './MarkdownEditor.svelte'
  import { renderMarkdown } from './renderMarkdown'

  // The parent keys this component by item id.
  let { item, library }: { item: Item; library: Library } = $props()

  const session = untrack(
    () =>
      new EditorSession(library, item, () => {
        draft = session.draft
        status = session.state
      }),
  )
  let draft = $state.raw(session.draft)
  let status = $state.raw(session.state)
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

  async function remove() {
    if (!confirm(`Delete "${item.title}"? This cannot be undone.`)) return
    session.discard()
    await library.remove(item.id)
    location.hash = '#/library'
  }

  onMount(() => () => void session.close())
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

  {#if status.kind === 'conflict'}
    <div class="banner" role="alert">
      This document changed elsewhere.
      <button onclick={() => session.reload(item)}>Discard my edits</button>
      <button onclick={() => session.overwrite()}>Keep mine</button>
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
      <article class="preview" aria-label="Preview">
        <!-- Sanitized in renderMarkdown. -->
        {@html renderMarkdown(draft.body)}
      </article>
    {/if}
  </div>
</section>
