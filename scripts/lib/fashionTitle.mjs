// Ajustes de feed de moda que manda uma linha por tamanho (ligados por loja em
// merchants.config.json). Primeiro caso: Lalibela, com títulos em caixa alta,
// a cor repetida e o tamanho no fim:
//   "SAIA LONGA EMILIANA EM SEDA PRETA PRETO 34/XPP" -> "Saia Longa Emiliana em Seda Preta"

// "P", "GG", "38", "38/P", "34/XPP", "U" no fim do título
const SIZE_TOKEN = /^(\d{2}\/)?(x{0,2}pp|x{0,2}p|m|x{0,2}g|gg|xg|xgg|u|unico|\d{2})$/i

const SMALL_WORDS = new Set(['a', 'o', 'as', 'os', 'e', 'em', 'com', 'de', 'da', 'do', 'das', 'dos', 'para', 'por', 'no', 'na', 'nos', 'nas', 'ao', 'aos', 'à', 'às', 'sem'])

// "Preta"/"Preto", "Off White"/"Off White": mesma palavra sem acento, caixa e
// final de gênero/plural
const stem = (word) =>
  word
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/(as|os|a|o)$/, '')

function sameWords(a, b) {
  return a.length === b.length && a.every((word, i) => stem(word) === stem(b[i]))
}

export function tidyFashionTitle(name) {
  const words = String(name ?? '').trim().split(/\s+/).filter(Boolean)
  if (words.length > 1 && SIZE_TOKEN.test(words.at(-1))) words.pop()
  // cor repetida no fim (o feed cola o atributo de cor depois do nome)
  let removed = false
  for (let size = 3; size >= 1; size--) {
    if (words.length >= size * 2 + 1 && sameWords(words.slice(-size), words.slice(-size * 2, -size))) {
      words.splice(-size)
      removed = true
      break
    }
  }
  // ...ou repetida mais atrás: "Off White Lavinia Off White",
  // "Narcissus Estampado Estampa Narcissus" (estampa ~ estampado)
  if (!removed) {
    for (let size = 2; size >= 1; size--) {
      const tail = words.slice(-size)
      const before = words.slice(0, -size)
      const seen = (word) => before.some((other) => {
        const a = stem(word)
        const b = stem(other)
        return a.length >= 3 && b.length >= 3 && (a.startsWith(b) || b.startsWith(a))
      })
      if (before.length >= 2 && tail.every(seen)) {
        words.splice(-size)
        break
      }
    }
  }
  return words
    .map((word, i) => {
      // número, medida ou código ("100%", "3/4") fica como veio
      if (/\d/.test(word)) return word
      const lower = word.toLocaleLowerCase('pt-BR')
      if (i > 0 && SMALL_WORDS.has(lower)) return lower
      return lower.charAt(0).toLocaleUpperCase('pt-BR') + lower.slice(1)
    })
    .join(' ')
}

// Grupo de variações = página do produto na loja, sem o ?idsku do tamanho
export function productPageGroup(link) {
  try {
    const url = new URL(link)
    return `${url.host}${url.pathname}`.toLowerCase()
  } catch {
    return null
  }
}
