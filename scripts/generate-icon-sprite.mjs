// Gera public/icons-sprite.svg: um arquivo único com a definição real (path
// completo) de cada ícone lucide-react usado no site, uma vez só. Cada uso
// no app referencia essa definição via <use href="/icons-sprite.svg#nome">
// em vez de reimprimir o SVG inteiro — antes, uma página de produto sozinha
// chegava a 41 ícones inline, ~15,5KB (33% do peso da página), repetidos de
// forma IDÊNTICA nas 145 mil páginas do catálogo. Um sprite injetado dentro
// de cada página teria o mesmo problema (a definição se repetiria a cada
// arquivo); um arquivo externo existe uma vez só no dist/ inteiro.
//
// Roda ANTES do vite build (ver npm script "predev"/"build") — o resultado
// cai em public/, que o vite copia verbatim pro dist/ na build normal; em
// dev, o próprio Vite serve estático de public/ direto.
//
// Lista de ícones mantida em sincronia manualmente com
// src/components/Icon.tsx (mesmo padrão de scripts/lib/images.mjs vs.
// src/lib/images.ts) — rodar "npm run generate-icon-sprite" depois de
// adicionar um ícone novo em qualquer lugar do site.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import * as lucide from 'lucide-react'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ICON_NAMES } from './lib/iconNames.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')

// Mesmo nome que o lucide usa e que src/components/Icon.tsx referencia:
// "Link2" → "link-2" (hífen antes do número). Sem a segunda troca saía
// "link2" e os ícones com número (link-2, share-2, trash-2, check-circle-2)
// não apareciam no site — o <use> apontava pra um símbolo que não existia.
function toKebab(name) {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([a-zA-Z])([0-9])/g, '$1-$2')
    .toLowerCase()
}

async function main() {
  const symbols = ICON_NAMES.map((name) => {
    const IconComponent = lucide[name]
    if (!IconComponent) {
      throw new Error(`Ícone "${name}" não existe em lucide-react (ver scripts/lib/iconNames.mjs)`)
    }
    const svg = renderToStaticMarkup(createElement(IconComponent, { size: 24 }))
    const inner = svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '')
    return `<symbol id="lucide-${toKebab(name)}" viewBox="0 0 24 24">${inner}</symbol>`
  })

  const sprite = `<svg xmlns="http://www.w3.org/2000/svg" style="display:none" aria-hidden="true">${symbols.join('')}</svg>\n`

  const outPath = path.join(ROOT, 'public', 'icons-sprite.svg')
  await writeFile(outPath, sprite)
  console.log(`Sprite de ícones gerado: ${ICON_NAMES.length} ícones, ${(sprite.length / 1024).toFixed(1)}KB (public/icons-sprite.svg).`)

  // Todo ícone que o site usa (makeIcon('...') em src/components/Icon.tsx) tem
  // que existir no sprite com o mesmo nome — senão o <use> aponta pro nada e o
  // ícone some sem erro nenhum (foi o que aconteceu com link-2/share-2/trash-2/
  // check-circle-2 até 10/12/2026). Falha o build em vez de publicar sem ícone.
  const iconSource = await readFile(path.join(ROOT, 'src', 'components', 'Icon.tsx'), 'utf-8')
  const ids = new Set(ICON_NAMES.map(toKebab))
  const missing = [...iconSource.matchAll(/makeIcon\('([a-z0-9-]+)'\)/g)].map((m) => m[1]).filter((n) => !ids.has(n))
  if (missing.length) {
    throw new Error(
      `Ícone usado em src/components/Icon.tsx sem símbolo no sprite: ${missing.join(', ')}. ` +
        'Adicione o nome em scripts/lib/iconNames.mjs (ou corrija o nome em makeIcon).'
    )
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
