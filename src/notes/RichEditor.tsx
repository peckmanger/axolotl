import { createContext, useContext, useEffect, useRef, type DragEvent } from 'react'
import { EditorContent, Node, NodeViewWrapper, ReactNodeViewRenderer, mergeAttributes, textblockTypeInputRule, useEditor, type Editor as TipTap, type NodeViewProps } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Highlight from '@tiptap/extension-highlight'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { TableKit } from '@tiptap/extension-table'
import { Placeholder } from '@tiptap/extensions'
import { docToMd, mdToDoc, type PMNode } from './markdownDoc'
import { safeHref } from './RichText'
import { gelBlockText, newGel, parseGelBlock, type GelKind } from '../domain/gels'
import { GelEditor } from '../gels/GelEditor'
import { shortcut } from '../lib/platform'

// The rich-text editor for notes and experiment results. It formats as you
// type (## for a heading, - for a list, [ ] for a checkbox, **bold**, ==mark==,
// > for a callout) and stores exactly the Markdown the old editor did; see
// markdownDoc.ts.
//
// Gels and blots are blocks of their own: the Gel and Blot buttons add one,
// or drag either button into the text to drop it where you want it.

/** What a gel block can offer: samples to drag onto lanes, photos to link. */
export interface GelSources {
  samples: string[]
  attachments: { id: string; name: string }[]
}
const GelContext = createContext<GelSources>({ samples: [], attachments: [] })
export const GelSourcesProvider = GelContext.Provider

function GelBlock({ node, updateAttributes, deleteNode, editor }: NodeViewProps) {
  const sources = useContext(GelContext)
  const gel = parseGelBlock(String(node.attrs.data ?? '{}'))
  const label = gel.kind === 'western' ? 'Western blot' : 'Agarose gel'
  return (
    <NodeViewWrapper className="gel-block" data-gel-block="">
      <div className="gel-block-head" contentEditable={false}>
        <span className="handle" data-drag-handle="" title="Drag to move" aria-hidden="true">
          ⋮⋮
        </span>
        <span className="eyebrow">{label}</span>
        <input className="input sm grow" aria-label="Gel name" placeholder={`${label} name`} value={gel.title ?? ''} onChange={(e) => updateAttributes({ data: gelBlockText({ ...gel, title: e.target.value || undefined }) })} disabled={!editor.isEditable} />
        {editor.isEditable && (
          <button type="button" className="iconbtn" aria-label={`Remove ${label}`} onClick={() => confirm(`Remove this ${label.toLowerCase()} from the results?`) && deleteNode()}>
            ×
          </button>
        )}
      </div>
      <div contentEditable={false}>
        <GelEditor gel={gel} onChange={(g) => updateAttributes({ data: gelBlockText(g) })} samples={sources.samples} attachments={sources.attachments} idPrefix={`gel-${String(node.attrs.data ?? '').length}-${gel.lanes[0]?.id ?? 'x'}`} />
      </div>
    </NodeViewWrapper>
  )
}

const GelNode = Node.create({
  name: 'gel',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return { data: { default: '{}', parseHTML: (el) => el.getAttribute('data-gel') ?? '{}', renderHTML: (a) => ({ 'data-gel': a.data }) } }
  },
  parseHTML() {
    return [{ tag: 'div[data-gel]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes)]
  },
  addNodeView() {
    return ReactNodeViewRenderer(GelBlock, {
      // Everything inside the block (typing, lane drag-and-drop) is the
      // block's own business; only the handle moves the block itself.
      stopEvent: ({ event }) => !(event.target instanceof HTMLElement && event.target.closest('[data-drag-handle]')),
    })
  },
})

const TONES = ['warning', 'note', 'tip'] as const

const Callout = Node.create({
  name: 'callout',
  group: 'block',
  content: 'inline*',
  defining: true,
  addAttributes() {
    return { tone: { default: 'note', parseHTML: (el) => el.getAttribute('data-callout') ?? 'note', renderHTML: (a) => ({ 'data-callout': a.tone, class: `callout callout-${a.tone}` }) } }
  },
  parseHTML() {
    return [{ tag: 'aside[data-callout]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['aside', mergeAttributes(HTMLAttributes), 0]
  },
  addInputRules() {
    // "!! " or "> " at the start of a line makes a callout.
    return [
      textblockTypeInputRule({ find: /^!!\s$/, type: this.type, getAttributes: { tone: 'warning' } }),
      textblockTypeInputRule({ find: /^>\s$/, type: this.type, getAttributes: { tone: 'note' } }),
    ]
  },
})

const extensions = (placeholder?: string) => [
  StarterKit.configure({
    blockquote: false,
    strike: false,
    underline: false,
    heading: { levels: [1, 2, 3] },
    link: { openOnClick: false, autolink: true, isAllowedUri: (url) => !!safeHref(url) },
  }),
  Highlight,
  TaskList,
  TaskItem.configure({ nested: false }),
  TableKit.configure({ table: { resizable: false } }),
  Placeholder.configure({ placeholder: placeholder ?? '' }),
  Callout,
  GelNode,
]

interface Tool {
  label: string
  title: string
  key?: string
  run: (e: TipTap) => void
  on?: (e: TipTap) => boolean
}

const gelData = (kind: GelKind) => gelBlockText(newGel(kind))

const TOOLS: Tool[] = [
  { label: 'H', title: 'Heading', run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run(), on: (e) => e.isActive('heading') },
  { label: 'B', title: 'Bold', key: 'B', run: (e) => e.chain().focus().toggleBold().run(), on: (e) => e.isActive('bold') },
  { label: 'I', title: 'Italic', key: 'I', run: (e) => e.chain().focus().toggleItalic().run(), on: (e) => e.isActive('italic') },
  { label: '◼', title: 'Highlight', run: (e) => e.chain().focus().toggleHighlight().run(), on: (e) => e.isActive('highlight') },
  { label: '•', title: 'List', run: (e) => e.chain().focus().toggleBulletList().run(), on: (e) => e.isActive('bulletList') },
  { label: '1.', title: 'Numbered list', run: (e) => e.chain().focus().toggleOrderedList().run(), on: (e) => e.isActive('orderedList') },
  { label: '☐', title: 'Checklist', run: (e) => e.chain().focus().toggleTaskList().run(), on: (e) => e.isActive('taskList') },
  {
    label: '!',
    title: 'Callout (press again to change warning / note / tip)',
    run: (e) => {
      if (e.isActive('callout')) {
        const tone = String(e.getAttributes('callout').tone ?? 'note')
        const next = TONES[(TONES.indexOf(tone as (typeof TONES)[number]) + 1) % TONES.length]
        if (next === 'warning') e.chain().focus().setNode('paragraph').run()
        else e.chain().focus().updateAttributes('callout', { tone: next }).run()
      } else e.chain().focus().setNode('callout', { tone: 'warning' }).run()
    },
    on: (e) => e.isActive('callout'),
  },
  { label: '⊞', title: 'Table', run: (e) => e.chain().focus().insertTable({ rows: 3, cols: 2, withHeaderRow: true }).run(), on: (e) => e.isActive('table') },
  { label: '—', title: 'Divider', run: (e) => e.chain().focus().setHorizontalRule().run() },
  {
    label: '🔗',
    title: 'Link',
    key: 'K',
    run: (e) => {
      const was = String(e.getAttributes('link').href ?? '')
      const href = prompt('Link to (https://… or an app address like /experiments/…)', was || 'https://')
      if (href === null) return
      if (!href.trim()) return void e.chain().focus().unsetLink().run()
      if (!safeHref(href)) return alert('That address can’t be a link. Use https://, mailto: or an address in the app.')
      e.chain().focus().extendMarkRange('link').setLink({ href: href.trim() }).run()
    },
    on: (e) => e.isActive('link'),
  },
]

/** The editor. `value` is Markdown in, `onChange` Markdown out. */
export function RichEditor({
  value,
  onChange,
  label,
  placeholder,
  id,
  gels = false,
  onFocusChange,
  toolbarStyle,
  toolbarClass,
}: {
  value: string
  onChange: (md: string) => void
  label: string
  placeholder?: string
  id: string
  /** Offer the gel and blot blocks. */
  gels?: boolean
  onFocusChange?: (focused: boolean) => void
  toolbarStyle?: React.CSSProperties
  toolbarClass?: string
}) {
  const last = useRef(value)
  const change = useRef(onChange)
  change.current = onChange
  const editor = useEditor({
    extensions: extensions(placeholder),
    content: mdToDoc(value) as never,
    editorProps: { attributes: { id, 'aria-label': label, role: 'textbox', 'aria-multiline': 'true', class: 'md rich rich-edit' } },
    onUpdate: ({ editor: e }) => {
      const md = docToMd(e.getJSON() as PMNode)
      if (md === last.current) return
      last.current = md
      change.current(md)
    },
    onFocus: () => onFocusChange?.(true),
    onBlur: () => onFocusChange?.(false),
  })

  // Text arriving from elsewhere (another device, the Markdown view) replaces
  // what is shown, unless it is what this editor just wrote.
  useEffect(() => {
    if (!editor || value === last.current) return
    last.current = value
    editor.commands.setContent(mdToDoc(value) as never, { emitUpdate: false })
  }, [editor, value])

  const addGel = (kind: GelKind) => editor?.chain().focus().insertContent({ type: 'gel', attrs: { data: gelData(kind) } }).run()
  const dragGel = (e: DragEvent, kind: GelKind) => {
    // ProseMirror reads the HTML on drop and makes a gel block where it lands.
    const html = `<div data-gel="${gelData(kind).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"></div>`
    e.dataTransfer.setData('text/html', html)
    e.dataTransfer.setData('text/plain', kind === 'western' ? 'Western blot' : 'Gel')
    e.dataTransfer.effectAllowed = 'copy'
  }

  return (
    <>
      <div className={`toolbar${toolbarClass ? ` ${toolbarClass}` : ''}`} style={toolbarStyle} role="toolbar" aria-label="Formatting">
        {TOOLS.map((t) => (
          <button
            key={t.title}
            type="button"
            title={t.key ? `${t.title} (${shortcut(t.key)})` : t.title}
            aria-label={t.title.replace(/ \(.*\)$/, '')}
            aria-pressed={editor && t.on ? t.on(editor) : undefined}
            className={editor && t.on?.(editor) ? 'on' : undefined}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor && t.run(editor)}
          >
            {t.label}
          </button>
        ))}
        {gels && (
          <>
            <button type="button" className="wide" title="Add an agarose gel: lanes, samples and a ladder. Drag into the text to place it." draggable onDragStart={(e) => dragGel(e, 'agarose')} onMouseDown={(e) => e.preventDefault()} onClick={() => addGel('agarose')}>
              Gel
            </button>
            <button type="button" className="wide" title="Add a Western blot: lanes, samples, ladder and antibodies. Drag into the text to place it." draggable onDragStart={(e) => dragGel(e, 'western')} onMouseDown={(e) => e.preventDefault()} onClick={() => addGel('western')}>
              Blot
            </button>
          </>
        )}
      </div>
      <EditorContent editor={editor} className="rich-shell" />
    </>
  )
}
