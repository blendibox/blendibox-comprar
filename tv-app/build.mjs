// Gera tizen/js/app.js a partir de src/ — convertido pro Chromium 56 (TVs Samsung 2018).
//   npm run build          → certificado comum (Public): sem vitrine do Smart Hub
//   npm run build:partner  → certificado de parceiro Samsung: com o serviço em
//                            segundo plano (vitrine e avisos com o app fechado)
// Também copia config/public.xml ou config/partner.xml para tizen/config.xml.
import { build } from 'esbuild'
import { copyFileSync } from 'node:fs'

const partner = process.argv.includes('--partner')
await build({
  entryPoints: ['src/main.js'],
  bundle: true,
  outfile: 'tizen/js/app.js',
  format: 'iife',
  target: 'chrome56',
  minify: true,
  legalComments: 'inline',
  define: { __PARTNER__: partner ? 'true' : 'false' },
})
copyFileSync(partner ? 'config/partner.xml' : 'config/public.xml', 'tizen/config.xml')
console.log('ok: tizen/js/app.js + tizen/config.xml (' + (partner ? 'parceiro' : 'público') + ')')
