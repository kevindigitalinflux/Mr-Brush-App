import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const buildId = new Date().toISOString()

function appVersion(): Plugin {
  return {
    name: 'app-version',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset', fileName: 'version.json', source: JSON.stringify({ id: buildId, critical: false }),
      })
    },
  }
}

function offlineShell(): Plugin {
  return {
    name: 'cleaner-offline-shell',
    apply: 'build',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { name: 'mr-brush-offline', content: 'enabled' } }],
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const worker = readFileSync(new URL('./scripts/offline-worker.js', import.meta.url), 'utf8')
        const html = bundle['index.html']
        if (html?.type !== 'asset') this.error('The offline worker needs the generated app shell')
        const assets = Object.keys(bundle).filter((file) => file.startsWith('assets/')).sort().map((file) => `/${file}`)
        assets.push('/favicon-32.png', '/favicon-48.png', '/favicon.ico')
        const version = createHash('sha256').update(worker).update(html.source).update(JSON.stringify(assets)).digest('hex').slice(0, 16)
        this.emitFile({
          type: 'asset', fileName: 'offline-worker.js',
          source: `const SHELL_CACHE = "mr-brush-shell-${version}";\nconst BUILD_ASSETS = ${JSON.stringify(assets)};\n${worker}`,
        })
      },
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), appVersion(), offlineShell()],
  define: { __APP_BUILD_ID__: JSON.stringify(buildId) },
  server: {
    host: true,
  },
  build: {
    sourcemap: false,
  },
})
