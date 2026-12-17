import StarterKit from '@tiptap/starter-kit'
import TextAlign from '@tiptap/extension-text-align'
import Highlight from '@tiptap/extension-highlight'
import Image from '@tiptap/extension-image'
import { TableKit } from '@tiptap/extension-table'
import { TextStyleKit } from '@tiptap/extension-text-style'
import { Placeholder, CharacterCount } from '@tiptap/extensions'

export function buildExtensions({ placeholder } = {}) {
  return [
    StarterKit.configure({
      link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
    }),
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    Highlight.configure({ multicolor: true }),
    Image.configure({ allowBase64: true }),
    TableKit.configure({ table: { resizable: false } }),
    TextStyleKit,
    Placeholder.configure({ placeholder: placeholder || 'Start typing, or open a file to make it editable…' }),
    CharacterCount,
  ]
}
