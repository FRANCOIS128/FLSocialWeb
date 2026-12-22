import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'

const target = 'http://127.0.0.1:9090'
const proxy = {
  '/api': { target },
  '/socket.io': { target, ws: true },
}

export default defineConfig({
  plugins: [react(), tailwind()],
  // Only accept an explicit build setting. Legacy .env files can target a live API.
  envDir: false,
  define: {
    'import.meta.env.VITE_SPLIT_DEMO': JSON.stringify(process.env.VITE_SPLIT_DEMO ?? ''),
    'import.meta.env.VITE_API_URL': JSON.stringify(process.env.VITE_API_URL ?? ''),
    'import.meta.env.VITE_DEMO_IMAGES': JSON.stringify(process.env.VITE_DEMO_IMAGES ?? ''),
  },
  server: { proxy, watch: { ignored: ['**/output/**'] } },
  preview: { proxy },
})
