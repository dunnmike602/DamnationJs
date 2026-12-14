import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'

const rootDir = path.dirname(fileURLToPath(import.meta.url))
const LANDING_DIR = path.resolve(rootDir, 'public/images/landing')
const IMAGE_RE = /\.(jpe?g|png|webp|gif|avif)$/i
const VIRTUAL_ID = 'virtual:landing-images'
const RESOLVED_VIRTUAL_ID = `\0${VIRTUAL_ID}`

function listLandingFiles(): string[] {
  if (!fs.existsSync(LANDING_DIR)) return []
  return fs
    .readdirSync(LANDING_DIR)
    .filter((name) => IMAGE_RE.test(name))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
}

function landingImagesPlugin(): Plugin {
  return {
    name: 'landing-images',
    resolveId(id) {
      if (id === VIRTUAL_ID) return RESOLVED_VIRTUAL_ID
    },
    load(id) {
      if (id !== RESOLVED_VIRTUAL_ID) return null
      for (const name of listLandingFiles()) {
        this.addWatchFile(path.join(LANDING_DIR, name))
      }
      return `export const LANDING_IMAGE_FILES = ${JSON.stringify(listLandingFiles())};\n`
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [landingImagesPlugin()],
  devtools: {
    // Remove this `apply` property to enable devtools for build as well
    apply: 'serve',
  },
  base: '/DamnationJs/',
})
