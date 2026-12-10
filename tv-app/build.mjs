// Gera tizen/js/app.js a partir de src/ — convertido pro Chromium 56 (TVs Samsung 2018).
import { build } from 'esbuild'
await build({
  entryPoints: ['src/main.js'],
  bundle: true,
  outfile: 'tizen/js/app.js',
  format: 'iife',
  target: 'chrome56',
  minify: true,
  legalComments: 'inline',
})
console.log('ok: tizen/js/app.js')
