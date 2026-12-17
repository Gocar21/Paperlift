import StarterKit from '@tiptap/starter-kit'
import TextAlign from '@tiptap/extension-text-align'
import Highlight from '@tiptap/extension-highlight'
import Image from '@tiptap/extension-image'
import { TableKit, TableCell, TableHeader } from '@tiptap/extension-table'
import { TextStyleKit } from '@tiptap/extension-text-style'
import { Placeholder, CharacterCount } from '@tiptap/extensions'

// By default every cell searches the whole table for its column width, which takes minutes on
// big spreadsheets. Columns here are not resizable, so only a width set on the cell itself counts.
const ownWidthOnly = {
  addAttributes() {
    return {
      ...this.parent?.(),
      colwidth: {
        default: null,
        parseHTML: (el) => el.getAttribute('colwidth')?.split(',').map((w) => parseInt(w, 10)) ?? null,
      },
    }
  },
}

export function buildExtensions({ placeholder } = {}) {
  return [
    StarterKit.configure({
      link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
    }),
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    Highlight.configure({ multicolor: true }),
    Image.configure({ allowBase64: true }),
    TableKit.configure({ table: { resizable: false, cellMinWidth: 76 }, tableCell: false, tableHeader: false }),
    TableCell.extend(ownWidthOnly),
    TableHeader.extend(ownWidthOnly),
    TextStyleKit,
    Placeholder.configure({ placeholder: placeholder || 'Start typing, or open a file to make it editable…' }),
    CharacterCount,
  ]
}
