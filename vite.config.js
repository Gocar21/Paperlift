import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // PDF.js starts its worker as a module
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 2500 },
})
