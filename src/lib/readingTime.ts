import type { BlogContentBlock, BlogPost } from '../types/blog'

// Tempo de leitura do artigo, calculado do próprio texto (mesmo resultado no
// build e no navegador, então não quebra a hidratação). 200 palavras por
// minuto é um ritmo de leitura confortável em português. Blocos interativos
// (quiz, ofertas, banner) e as paletas de cor não entram na conta.
const WORDS_PER_MINUTE = 200

// [rótulo](url) conta só o rótulo; **negrito** conta só o texto
function plain(text: string): string {
  return text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\*\*/g, '')
}

function blockText(block: BlogContentBlock): string[] {
  switch (block.type) {
    case 'p':
    case 'h2':
    case 'h3':
    case 'quote':
      return [block.text]
    case 'ul':
    case 'ol':
      return block.items
    case 'table':
      return [...block.headers, ...block.rows.flat()]
    case 'product-showcase':
      return block.items.map((item) => `${item.name} ${item.color}`)
    case 'swatch':
      return [block.name, block.note]
    default:
      return []
  }
}

export function readingMinutes(post: BlogPost): number {
  const texts = [
    post.title,
    ...post.blocks.flatMap(blockText),
    ...(post.faq ?? []).flatMap((item) => [item.q, item.a]),
  ]
  const words = texts.reduce((total, text) => total + (plain(text).match(/[\p{L}\p{N}]+/gu)?.length ?? 0), 0)
  return Math.max(1, Math.round(words / WORDS_PER_MINUTE))
}
