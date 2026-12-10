// Gera as 4 capturas de tela pedidas pela Samsung (JPEG 1920x1080, < 500 kB)
// rodando o app num Chromium com os dados reais do site.
//
//   npm install
//   npx playwright install chromium
//   npm run screenshots
//
// Saída: store/1-inicio.jpg, 2-produto.jpg, 3-busca.jpg, 4-favoritos.jpg
// (e 0-boas-vindas.jpg, se quiser usar no lugar de alguma).
import { chromium } from 'playwright'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(here, 'tizen')
const OUT = path.join(here, 'store')
fs.mkdirSync(OUT, { recursive: true })

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' }
const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  const file = path.join(ROOT, rel === '/' ? 'index.html' : rel)
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404)
    return res.end()
  }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' })
  fs.createReadStream(file).pipe(res)
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const base = 'http://127.0.0.1:' + server.address().port + '/'

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
page.on('pageerror', (e) => console.log('erro na página:', e.message))
const wait = (ms) => page.waitForTimeout(ms)
const focusedClass = () => page.evaluate(() => (document.querySelector('.focused') || {}).className || '')
const key = async (k, n = 1) => {
  for (let i = 0; i < n; i++) {
    await page.keyboard.press(k)
    await wait(250)
  }
}
const tvKey = (code) => page.evaluate((c) => document.dispatchEvent(new KeyboardEvent('keydown', { keyCode: c, bubbles: true })), code)

// JPEG abaixo de 500 kB: baixa a qualidade até caber
async function shot(name) {
  await wait(1500) // imagens terminarem de carregar
  for (let q = 90; q >= 50; q -= 5) {
    const buf = await page.screenshot({ type: 'jpeg', quality: q })
    if (buf.length < 500 * 1024 || q === 50) {
      fs.writeFileSync(path.join(OUT, name + '.jpg'), buf)
      console.log(name + '.jpg', Math.round(buf.length / 1024) + ' kB (qualidade ' + q + ')')
      return
    }
  }
}

// 0. boas-vindas (primeira abertura)
await page.goto(base)
await wait(3000)
await shot('0-boas-vindas')
await key('ArrowRight')
await key('Enter') // "Só nesta TV": nada é enviado ao servidor durante as capturas
await wait(4000)

// 2. abre alguns produtos (viram favoritos e alimentam as recomendações)
for (let i = 0; i < 10 && !(await focusedClass()).includes('card'); i++) await key('ArrowDown')
await key('Enter')
await wait(4000)
await shot('2-produto')
await key('Escape')
for (let i = 1; i <= 2; i++) {
  await key('ArrowRight')
  await key('Enter')
  await wait(2500)
  await key('Escape')
}

// 3. busca pela primeira sugestão
await tvKey(404) // verde
await wait(800)
await key('ArrowDown')
await key('Enter')
await wait(3000)
await shot('3-busca')

// 4. favoritos
await tvKey(405) // amarelo
await wait(2500)
await shot('4-favoritos')

// 1. início (já com favoritos e recomendações)
await tvKey(403) // vermelho
await wait(1500)
for (let i = 0; i < 12 && !(await focusedClass()).includes('search'); i++) await key('ArrowUp')
await key('ArrowDown')
await wait(1500)
await shot('1-inicio')

await browser.close()
server.close()
console.log('Pronto: ' + OUT)
