import { defineConfig } from 'vite'
import { resolve } from 'node:path'

// Halaman terpisah: portal klien (index.html), area master (admin.html), dan CRM (crm.html, khusus admin).
// Kode master ada di bundle sendiri; portal klien tidak memuatnya.
export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        admin: resolve(import.meta.dirname, 'admin.html'),
        crm: resolve(import.meta.dirname, 'crm.html'),
      },
    },
  },
})
