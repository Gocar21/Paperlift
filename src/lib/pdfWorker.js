// PDF.js parses files in this background worker, which needs the same polyfills as the page.
import './polyfills.js'
import 'pdfjs-dist/legacy/build/pdf.worker.min.mjs'
