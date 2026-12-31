// Builds the two pages into ../site, which status.py serves as plain files. Nothing is loaded from other websites.
import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  build: { outDir: process.env.OUT || '../site', emptyOutDir: true, assetsInlineLimit: 0, rollupOptions: { input: ['index.html', 'door.html'] } },
})
