# Paperlift

**Open the app: [paperlift-theta.vercel.app](https://paperlift-theta.vercel.app)**

Turn PDFs, scans and photos into documents you can edit, download them as Word, or fill out and sign a form. It's free, needs no account, and runs entirely in your browser: your files are never uploaded.

![Paperlift's home page, with a button to choose a file and shortcuts to convert, edit or fill](docs/home.png)

## What you need

- A recent version of Chrome, Edge, Firefox or Safari, on a computer, tablet or phone. If something doesn't work, update the browser first.
- An internet connection to open the app. Reading scans and photos also downloads language data the first time, which the browser then keeps.
- A camera only if you want to scan paper with it. You can upload photos instead.

There is nothing to install and nothing to sign up for.

## How to use it

### Convert a PDF or photo to Word

1. Choose **Convert to Word** on the home page and pick your file.
2. The `.docx` is saved to your downloads. Open it in Word, Google Docs or LibreOffice.

### Edit a document

1. Choose **Edit a PDF or photo**, or drop any supported file on the page and pick **Edit as a document**.
2. Change whatever you like. Your work is saved in the browser as you type.
3. Press **Download .docx**, or the arrow beside it for PDF, web page, Markdown or plain text.

If the text came from a scan, the words Paperlift wasn't sure about are highlighted. Check those, then remove the highlights.

![A PDF report opened in the editor, with headings and lists ready to edit](docs/editor.png)

### Fill out a form

1. Choose **Fill out a form** and open a PDF or a photo of the form.
2. Click a highlighted blank and type, or click a checkbox to tick it.
3. To reuse your details, choose **Edit my info** once, then **Auto-fill from My info** on any form. Always check the answers before you send the form.
4. Click a signature line to draw or type your signature.
5. Press **Download PDF**.

If a blank wasn't found, use **Add text**, **Add checkmark** or **Add signature** in the toolbar and click where it should go.

![A membership form with the name, email, phone and address filled in](docs/fill.png)

### Scan paper

1. Open **Scan**, then **Use camera** or **Upload photos**. Lay the page flat on a darker surface in good light.
2. Drag the corners if the page wasn't found exactly. Add more pages if you need them.
3. Choose **Save as PDF**, **Fill it out** or **Make editable**.

## What it opens

| Format | What is kept |
| --- | --- |
| PDF, photos, scans | Text, headings, lists, alignment, columns (in reading order), ruled tables, form blanks and checkboxes |
| Word (`.docx`), OpenDocument (`.odt`) | Text, headings, bold and italic, lists, tables |
| Excel (`.xlsx`), CSV | Values as displayed (dates, percentages, currency), one table per sheet |
| PowerPoint (`.pptx`) | The text of each slide |
| RTF | Text, tables, bold, italic and underline |
| HTML, Markdown, plain text | Everything the editor supports |

Scans can be read in English, Filipino, Spanish, French, German, Portuguese, Italian, Dutch, Indonesian, Vietnamese, Simplified Chinese, Japanese and Korean. Pick the language when you open the file.

## If something goes wrong

| Problem | What to do |
| --- | --- |
| The text from a scan is wrong | Check that the right language is selected. Use a sharper, brighter photo, and **Clean up as a scan first**. |
| A PDF opens with missing or strange text | Open it again and tick **Read every page as a scan (OCR)**. |
| "This PDF needs a password" | Type the password to open it. Nothing is sent anywhere. |
| A filled copy-protected PDF can't be edited or searched | Protected PDFs are saved as page images with your answers on top. |
| The camera doesn't start | Allow the camera for this site in your browser's settings, or use **Upload photos**. |
| A `.doc`, `.xls` or `.ppt` file won't open | Save it as `.docx`, `.xlsx`, `.pptx` or PDF first. |
| An iPhone photo (HEIC) won't open | Save or share it as JPEG first. |

### Known limits

- Text set in columns is read one column after the other, as a single column.
- Tables without any ruled lines in a PDF or scan come out as lines of text.
- The editor opens up to 30,000 cells of a spreadsheet, and converting straight to Word keeps up to 60,000, both with at most 63 columns. If anything is cut, a message says what.

## Privacy

Files are opened, read and converted on your own device. The document you are editing, your auto-fill details and your saved signature are kept in this browser only. On a shared computer, untick **Remember in this browser** when you sign, and clear the site's data in the browser settings when you are done.

## For developers

Needs Node.js 22.13 or later.

```sh
git clone https://github.com/Gocar21/Paperlift.git
cd Paperlift
npm install
npm run dev
```

`npm run build` writes the production site to `dist/`. Both commands first copy the fonts and character maps PDF.js needs into `public/pdfjs/`. There are no environment variables or keys to set.

| File | Job |
| --- | --- |
| `src/lib/convert.js` | Opens every supported format and turns it into editable HTML |
| `src/lib/layout.js` | Rebuilds paragraphs, headings and lists from positioned text |
| `src/lib/columns.js` | Finds text columns and puts them in reading order |
| `src/lib/fields.js` | Finds blanks, checkboxes and ruled tables in the page image, and labels form fields |
| `src/lib/scan.js` | Page detection, perspective correction and clean-up |
| `src/lib/exportDoc.js` | Writes the `.docx`, Markdown and HTML files |
| `src/lib/fillExport.js` | Writes answers and signatures into the original PDF |

Built with React and Vite · [Tiptap](https://tiptap.dev) editor · [PDF.js](https://mozilla.github.io/pdf.js/) for reading PDFs · [pdf-lib](https://pdf-lib.js.org/) for writing them · [Tesseract.js](https://github.com/naptha/tesseract.js) for OCR · [docx](https://docx.js.org) and [Mammoth](https://github.com/mwilliamson/mammoth.js) for Word · deployed on Vercel.
