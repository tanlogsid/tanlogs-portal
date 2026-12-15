import { defineConfig } from 'vite'
import { resolve } from 'node:path'

// Halaman terpisah: portal klien (index.html), area master (admin.html), Dashboard Finance (finance.html), dan CRM (crm.html), keduanya khusus admin.
// Kode master ada di bundle sendiri; portal klien tidak memuatnya.
export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        admin: resolve(import.meta.dirname, 'admin.html'),
        finance: resolve(import.meta.dirname, 'finance.html'),
        crm: resolve(import.meta.dirname, 'crm.html'),
        // Halaman lacak publik bermerek untuk pembeli klien (tanpa login).
        lacak: resolve(import.meta.dirname, 'lacak.html'),
      },
    },
  },
})
