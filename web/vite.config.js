import { defineConfig } from 'vite'
import { resolve } from 'node:path'

// Dua halaman terpisah: portal klien (index.html) dan area master (admin.html).
// Kode master ada di bundle sendiri; portal klien tidak memuatnya.
export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        admin: resolve(import.meta.dirname, 'admin.html'),
      },
    },
  },
})
