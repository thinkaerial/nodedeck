import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const host = process.env.TAURI_DEV_HOST

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rolldownOptions: {
      // Keeps libraries in their own chunk, under the bundle-size warning.
      output: { codeSplitting: { groups: [
            { name: 'xterm', test: /node_modules[\\/]@xterm/, priority: 1 },
            { name: 'vendor', test: /node_modules/ },
          ] } },
    },
  },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    watch: {
      ignored: ['**/src-tauri/**'],
    },
  },
})
