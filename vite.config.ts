import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: process.env.GITHUB_PAGES === 'true' ? '/harmony-director-web/' : '/',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['pwa-192.svg'],
      manifest: {
        name: 'Harmony Practice',
        short_name: 'Harmony',
        description: '合奏練習を支援する音程・鍵盤・メトロノーム',
        theme_color: '#101827',
        background_color: '#101827',
        display: 'standalone',
        orientation: 'landscape',
        start_url: './',
        icons: [
          {
            src: './pwa-192.svg',
            sizes: '192x192',
            type: 'image/svg+xml',
            purpose: 'any'
          },
          {
            src: './pwa-512.svg',
            sizes: '512x512',
            type: 'image/svg+xml',
            purpose: 'any'
          }
        ]
      },
      workbox: {
        navigateFallback: 'index.html',
        globPatterns: ['**/*.{js,css,html,svg,woff2}']
      }
    })
  ]
})
