import {copyFileSync, readFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {defineConfig} from 'vite'
import react from '@vitejs/plugin-react'

const root = fileURLToPath(new URL('.', import.meta.url))
const manifest = join(root, 'plugin.json')

export default defineConfig({
    root,
    base: './',
    plugins: [react(), {
        name: 'copy-plugin-manifest',
        apply: 'build',
        closeBundle: () => copyFileSync(manifest, join(root, 'dist', 'plugin.json'))
    }, {
        name: 'serve-plugin-manifest',
        apply: 'serve',
        configureServer(server) {
            server.middlewares.use((request, response, next) => {
                if (request.url?.split('?')[0] !== '/plugin.json') return next()
                response.setHeader('Content-Type', 'application/json; charset=utf-8')
                response.end(readFileSync(manifest))
            })
        }
    }],
    build: {outDir: 'dist', emptyOutDir: true}
})
