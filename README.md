# Paperlift

**Live site: [paperlift-theta.vercel.app](https://paperlift-theta.vercel.app)**

Turn PDFs, scans and photos into documents you can edit, download them as Word, or fill out and sign a form. Everything runs in the browser: no file is ever uploaded.

## Features

- **Convert to Word.** Rebuilds headings, paragraphs, lists, bold and italic from a PDF and saves a real `.docx`. Scanned pages and photos are read with OCR in 13 languages, and words it isn't sure about are highlighted so you can check them.
- **Edit.** A rich text editor with styles, fonts, colours, lists, links, images and tables. It autosaves in your browser and exports to Word, PDF, HTML, Markdown or plain text.
- **Scan.** Use the camera or upload photos. Paperlift finds the page, straightens it and evens out the lighting. Corners can be adjusted by hand, and several pages can be combined.
- **Fill out forms.** Finds blank lines, checkboxes and table cells even on PDFs that have no form fields, and labels them from the text nearby. Type, tick, date and sign, then download the filled PDF. PDFs with real form fields stay fillable.
- **Auto-fill** common fields (name, email, address and so on) from details saved only in your browser.

### What it opens

| Format | What is kept |
| --- | --- |
| PDF, photos, scans | Text, headings, lists, alignment, columns (in reading order), ruled tables, form blanks and checkboxes |
| Word (`.docx`), OpenDocument (`.odt`) | Text, headings, bold and italic, lists, tables |
| Excel (`.xlsx`), CSV | Values as displayed (dates, percentages, currency), one table per sheet |
| PowerPoint (`.pptx`) | The text of each slide |
| RTF | Text and tables, without character formatting |
| HTML, Markdown, plain text | Everything the editor supports |

### Known limits

- OCR needs an internet connection the first time, to download its language data.
- Text set in columns is read one column after the other, as a single column.
- Tables without any ruled lines in a PDF or scan come out as lines of text.
- The editor opens up to 30,000 cells of a spreadsheet, and converting straight to Word keeps up to 60,000, both with at most 63 columns. If anything is cut, a message says what.
- Old Office formats (`.doc`, `.xls`, `.ppt`) need to be saved as `.docx` or PDF first.

## Run locally

Needs Node.js 22 or later.

```sh
npm install
npm run dev
```

`npm run build` writes the production site to `dist/`. Both commands first copy the fonts and character maps PDF.js needs into `public/pdfjs/`.

## How it works

| File | Job |
| --- | --- |
| `src/lib/convert.js` | Opens every supported format and turns it into editable HTML |
| `src/lib/layout.js` | Rebuilds paragraphs, headings and lists from positioned text |
| `src/lib/columns.js` | Finds text columns and puts them in reading order |
| `src/lib/fields.js` | Finds blanks, checkboxes and ruled tables in the page image, and labels form fields |
| `src/lib/scan.js` | Page detection, perspective correction and clean-up |
| `src/lib/exportDoc.js` | Writes the `.docx`, Markdown and HTML files |
| `src/lib/fillExport.js` | Writes answers and signatures into the original PDF |

## Stack

React and Vite · [Tiptap](https://tiptap.dev) editor · [PDF.js](https://mozilla.github.io/pdf.js/) for reading PDFs · [pdf-lib](https://pdf-lib.js.org/) for writing them · [Tesseract.js](https://github.com/naptha/tesseract.js) for OCR · [docx](https://docx.js.org) and [Mammoth](https://github.com/mwilliamson/mammoth.js) for Word · deployed on Vercel.
