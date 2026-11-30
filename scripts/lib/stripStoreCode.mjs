// Tira código da loja que vem misturado na descrição do feed. Visto em 30/11:
// o CSS da página do produto (Gigantec e Decor Colors — o feed remove a tag
// <style> e deixa o conteúdo) e comandos "{{widget ...}}" da plataforma da loja.
// Só sai o que tem cara de código — no CSS, um seletor seguido de
// "{ propriedade: valor }"; texto normal em volta fica como está.

const ELEMENTS =
  'html|body|div|span|p|a|b|i|u|em|strong|small|sup|sub|br|hr|img|picture|source|video|iframe|svg|path|ul|ol|li|dl|dt|dd|table|thead|tbody|tfoot|tr|td|th|h[1-6]|blockquote|pre|code|figure|figcaption|section|article|header|footer|nav|main|aside|details|summary|form|label|input|select|textarea|button'

// Uma "palavra" (sem espaços) de um seletor: .classe, #id, elemento, :pseudo,
// [atributo], 0%/from/to de @keyframes e a pontuação que liga as partes.
const SELECTOR_WORD = new RegExp(
  `^(?:(?:${ELEMENTS}|from|to)(?![\\w-])|[.#][A-Za-z_-][\\w-]*|::?-?[A-Za-z][\\w-]*|\\[[^\\[\\]]*\\]|\\d{1,3}%|[*>+~,()])+$`
)

const AT_RULE = /@(?:-[a-z]+-)?(?:media|supports|keyframes|font-face|container|layer|page)\b[^{};@]{0,200}$/i

// O miolo de um bloco CSS começa com "propriedade:" (ou está vazio, como um
// @media depois que as regras de dentro saíram).
const DECLARATIONS = /^\s*(?:-{0,2}[A-Za-z][\w-]*\s*:|$)/

const LOOKBACK = 1000

const PLATFORM_TAG = /\{\{\s*(?:widget|block|config|media|store|view|layout)\b[^{}]*\}\}/g

// Onde começa o seletor que termina na posição `end`; -1 se o que vem antes não
// é um seletor.
function selectorStart(text, end) {
  const offset = Math.max(0, end - LOOKBACK)
  const before = text.slice(offset, end)
  const atRule = before.match(AT_RULE)
  if (atRule) return offset + atRule.index

  const words = [...before.matchAll(/[^\s{};]+|[{};]/g)]
  let start = -1
  let hasName = false
  for (let i = words.length - 1; i >= 0; i--) {
    const word = words[i][0]
    if (!SELECTOR_WORD.test(word)) break
    start = words[i].index
    if (/[A-Za-z0-9*]/.test(word)) hasName = true
  }
  return start === -1 || !hasName ? -1 : offset + start
}

// Remove os blocos completos, dos mais internos pros de fora (@media).
function removeBlocks(text) {
  let out = text
  let removed = 0
  for (;;) {
    const blocks = [...out.matchAll(/\{([^{}]*)\}/g)]
    let changed = false
    // de trás pra frente, pra posição dos anteriores continuar valendo
    for (let i = blocks.length - 1; i >= 0; i--) {
      const block = blocks[i]
      if (!DECLARATIONS.test(block[1])) continue
      const start = selectorStart(out, block.index)
      if (start === -1) continue
      out = `${out.slice(0, start)} ${out.slice(block.index + block[0].length)}`
      removed++
      changed = true
    }
    if (!changed) return { out, removed }
  }
}

// O feed corta a descrição por tamanho, muitas vezes no meio do CSS.
function removeCutTail(text) {
  let out = text.replace(/\/\*(?:(?!\*\/)[\s\S])*$/, '')
  for (const open of out.matchAll(/\{/g)) {
    const inside = out.slice(open.index + 1)
    const start = selectorStart(out, open.index)
    if (start === -1 || inside.includes('}')) continue
    // declaração, outra regra (dentro de @media) ou corte no nome da propriedade
    if (!DECLARATIONS.test(inside) && !/^\s*(?:[.#@]|[a-z-]*$)/.test(inside)) continue
    out = out.slice(0, start)
    break
  }
  out = out.trimEnd()
  const orphan = selectorStart(out, out.length)
  if (orphan !== -1 && /(?:^|\s)(?:@|#html-body\b|\.[a-z]\w*-)/.test(out.slice(orphan))) {
    out = out.slice(0, orphan)
  }
  return out
}

function stripCss(text) {
  if (!text.includes('{')) return text
  const { out, removed } = removeBlocks(text.replace(/\/\*[\s\S]*?\*\//g, ' '))
  // nenhum bloco CSS inteiro: pode ser um corte logo no primeiro bloco
  const cleaned = removeCutTail(removed ? out : text)
  if (!removed && cleaned === text.trimEnd()) return text
  const result = cleaned.replace(/\s+/g, ' ').trim()
  // sobrou só pontuação: não é descrição
  return /[\p{L}\p{N}]{3}/u.test(result) ? result : ''
}

export function stripStoreCode(text) {
  if (typeof text !== 'string' || !text.includes('{')) return text
  const untagged = text.replace(PLATFORM_TAG, ' ')
  return stripCss(untagged === text ? text : untagged.replace(/\s+/g, ' ').trim())
}
