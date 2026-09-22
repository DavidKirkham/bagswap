import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'

const csp = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https: wss:",
  "frame-src https://dexscreener.com https://www.geckoterminal.com https://verify.walletconnect.com https://verify.walletconnect.org https://secure.walletconnect.com https://secure.walletconnect.org",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'"
].join('; ')

export default defineConfig({
  base: process.env.ELECTRON_BUILD ? './' : '/',
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src')
    }
  },
  server: {
    port: 5173,
    strictPort: true,
    host: '127.0.0.1',
    headers: { 'Content-Security-Policy': csp },
    proxy: {
      '/switch-api': {
        target: 'https://quote.switch.win',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/switch-api/, '')
      }
    }
  },
  preview: {
    port: 4173,
    host: '127.0.0.1',
    headers: { 'Content-Security-Policy': csp },
    proxy: {
      '/switch-api': {
        target: 'https://quote.switch.win',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/switch-api/, '')
      }
    }
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
    emptyOutDir: true
  }
})
