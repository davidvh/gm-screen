<script lang="ts">
  import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
  import { markdown } from '@codemirror/lang-markdown'
  import { EditorView } from '@codemirror/view'
  import { tags } from '@lezer/highlight'
  import { minimalSetup } from 'codemirror'
  import { onMount } from 'svelte'

  let { value, onchange }: { value: string; onchange: (v: string) => void } =
    $props()

  const highlight = HighlightStyle.define([
    { tag: tags.heading, fontWeight: 'bold', color: 'var(--accent)' },
    { tag: tags.strong, fontWeight: 'bold' },
    { tag: tags.emphasis, fontStyle: 'italic' },
    { tag: [tags.link, tags.url], color: 'var(--accent)' },
    { tag: [tags.processingInstruction, tags.meta], opacity: '0.6' },
  ])

  let host: HTMLDivElement
  let view: EditorView | undefined = $state.raw()
  let replacing = false

  onMount(() => {
    const editor = new EditorView({
      parent: host,
      doc: value,
      extensions: [
        syntaxHighlighting(highlight),
        minimalSetup,
        markdown(),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ 'aria-label': 'Document text' }),
        EditorView.theme({
          '&': { height: '100%' },
          '.cm-content': { caretColor: 'currentColor' },
          '.cm-cursor': { borderLeftColor: 'currentColor' },
        }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !replacing) {
            onchange(update.state.doc.toString())
          }
        }),
      ],
    })
    view = editor
    return () => editor.destroy()
  })

  $effect(() => {
    const next = value
    if (!view || next === view.state.doc.toString()) return
    replacing = true
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: next },
    })
    replacing = false
  })
</script>

<div class="editor" bind:this={host}></div>
