// Converte o feed no formato "Google Novo" da Awin (CSV separado por ";", colunas
// da especificação do Google Shopping + advertiser_id / aw_deep_link) pras MESMAS
// colunas do feed Awin padrão, pra seguir o pipeline normal do fetch-feeds.mjs.
// Usado por entradas de feeds.config.json com "format": "google".
//
// Levantado com o feed real da Cama inBox (F4884, 26/11/2026):
// - `id` é o id da variação na loja (igual ao ?variant= do link): estável, então
//   serve de merchant_product_id (e de chave do histórico de preços);
// - preço vem como "2190.43 BRL"; sale_price pode vir vazio;
// - não há item_group_id: as variações (cor/tamanho) são agrupadas pelo
//   endereço do produto (/products/<handle>), ver `variantGroup`;
// - categoria vem em inglês (google_product_category) e às vezes vazia.

// Nome em português da categoria, a partir do último nível da categoria do Google.
// Categoria que não estiver aqui fica vazia (o pipeline tenta categoryByTitle e,
// sem isso, "geral") — melhor que publicar um slug em inglês.
const CATEGORY_PT = {
  Sofas: 'Sofás',
  Mattresses: 'Colchões',
  'Beds & Bed Frames': 'Camas',
  'Foot Rests': 'Puffs',
  'Throw Pillows': 'Almofadas',
  'Armchairs, Recliners & Sleeper Chairs': 'Poltronas',
}

// Quando o feed não manda categoria, o começo do título resolve (nas 356 linhas
// sem categoria da Cama inBox, todos eram sofás).
// (?=\s|$) e não \b: o \b do JavaScript não trata "á" como letra, então
// /^sofá\b/ nunca casa com "Sofá " (pego no teste ponta a ponta: 355 sofás em "geral").
const CATEGORY_BY_TITLE_START = [[/^sof[aá](?=\s|$)/i, 'Sofás']]

// Carraro (advertiser 81383, F4785): a categoria do Google erra com frequência
// (sapateira como "Cupboards & Wardrobes", banqueta como "Chairs", 42 linhas
// vazias), mas o título é regular — então ele manda. Regras por anunciante, pra não
// mexer nas outras lojas. Texto normalizado (minúsculo, sem acento); a primeira
// que bater vence, por isso as mais específicas vêm antes.
const TITLE_RULES = {
  81383: [
    [/\b(ilha|paneleiros?|tampo|gourmet)\b/, 'Armários de cozinha'],
    [/\b(kit|conjunto) \d+ (cadeiras?|banquetas?)\b/, 'Cadeiras e banquetas'],
    [/\bconjunto\b.*\b(sala de jantar|mesa)\b/, 'Conjuntos de jantar'],
    // antes de mesas: "guarda roupa infantil com escrivaninha" é guarda-roupa
    [/\b(guarda roupas?|closets?|roupeiro)\b/, 'Guarda-roupas e closets'],
    [/\b(cadeiras?|banquetas?)\b/, 'Cadeiras e banquetas'],
    [/\b(mesas?|escrivaninha)\b/, 'Mesas'],
    [/\b(comodas?|penteadeira)\b/, 'Cômodas e penteadeiras'],
    [/\b(racks?|painel)\b/, 'Racks e painéis'],
    // "prateleiras" só no começo: "armário aéreo de cozinha com 2 prateleiras" é armário
    [/^prateleiras?\b|\b(estantes?|livreiro|cristaleiras?|aparador|buffet|bufe)\b/, 'Estantes e aparadores'],
    [/\b(cozinha|aereo|torre quente|balcao|nicho)\b/, 'Armários de cozinha'],
    [/\b(armario|sapateira|organizador|multiuso|utilitario|banheiro)\b/, 'Armários e sapateiras'],
    [/./, 'Outros móveis'],
  ],
  // PACCO: a categoria do Google vem errada (tampa como "acessório de fliperama").
  130751: [
    [/^(mini )?garrafa termica\b/, 'Garrafas térmicas'],
    [/^garrafa\b/, 'Garrafas'],
    [/^(copo|caneca)\b/, 'Copos e canecas'],
    [/^(bolsa|mochila)\b/, 'Bolsas e mochilas'],
    [/^(pote|fresh|super lunch box|lunch box|go sandwich)\b/, 'Potes e marmitas'],
    [/./, 'Acessórios para garrafas'],
  ],
  // Garmin: cada cor é um produto próprio na loja (endereço próprio), então não há
  // grupo de variações. Pelo começo do título; "Outlet" na frente não conta.
  132110: [
    [/^(outlet )?(relogio|smartwatch|computador de mergulho)\b/, 'Relógios'],
    [/^(outlet )?(pulseira|bracelete|kit pulseiras?|kit quick|cirqa|faixa|keeper)\b/, 'Pulseiras e cintas'],
    [/^(outlet )?(monitor|cinta elastica|balanca)\b/, 'Monitores e saúde'],
    [/^(outlet )?fone\b/, 'Fones de ouvido'],
    [/^(outlet )?(gps|sonar|mapa|sd card)\b/, 'GPS e navegação'],
    [/\b(bicicleta|bike|ciclo\w*|pedal|edge|varia|mountain)\b/, 'Ciclismo'],
    [/./, 'Acessórios Garmin'],
  ],
}

// PACCO (130751): o feed traz junto a peça de reposição (tampa, borracha, canudo
// avulso) e a embalagem de presente, que não são o que alguém vem comparar.
const SKIP_TITLES = {
  130751: /^(tampa|borracha|kit borracha|kit slider|canudo avulso|colher avulsa|extrator|anel de silicone|gift box)\b/,
}

// Carraro: o feed tira as quebras de linha da ficha técnica e cola os itens
// ("52 cmAltura até o assento", "lugares.Especificações"): 1.579 das 1.585 descrições.
// Separa quando uma letra, número ou pontuação encosta numa palavra com inicial
// maiúscula. Só pra esse anunciante: em outro feed, "iPhone"/"WiFi" seriam cortados.
const GLUED_TEXT_ADVERTISERS = new Set(['81383'])

function unglueText(text) {
  return String(text ?? '').replace(/([a-zà-ú\d)%.:;])(?=[A-ZÀ-Ú][a-zà-ú])/g, '$1 ')
}

function normalizeTitle(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

export function parseGooglePrice(raw) {
  const match = String(raw ?? '')
    .trim()
    .match(/^(\d+(?:\.\d+)?)\s+([A-Z]{3})$/)
  if (!match) return null
  const value = Number(match[1])
  return value > 0 ? { value, currency: match[2] } : null
}

// sale_price_effective_date é "inicio/fim" em ISO 8601. Vazio = vale sempre.
export function isSaleActive(effectiveDate, now = new Date()) {
  const text = String(effectiveDate ?? '').trim()
  if (!text) return true
  const [start, end] = text.split('/').map((part) => new Date(part.trim()))
  if (!start || !end || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return false
  return now >= start && now <= end
}

// Preço que o comprador paga hoje: o promocional só vale se for menor que o cheio,
// na mesma moeda e dentro do período (quando informado).
export function currentPrice(row, now = new Date()) {
  const full = parseGooglePrice(row.price)
  if (!full) return null
  const sale = parseGooglePrice(row.sale_price)
  if (sale && sale.currency === full.currency && sale.value < full.value && isSaleActive(row.sale_price_effective_date, now)) {
    return sale
  }
  return full
}

function productHandle(link) {
  try {
    return new URL(link).pathname.split('/').filter(Boolean).pop() || ''
  } catch {
    return ''
  }
}

function categoryName(row) {
  const rules = TITLE_RULES[row.advertiser_id]
  if (rules) {
    const title = normalizeTitle(row.title)
    const hit = rules.find(([pattern]) => pattern.test(title))
    if (hit) return hit[1]
  }
  const leaf = String(row.google_product_category ?? '')
    .split('>')
    .pop()
    .trim()
  if (CATEGORY_PT[leaf]) return CATEGORY_PT[leaf]
  return CATEGORY_BY_TITLE_START.find(([pattern]) => pattern.test(row.title || ''))?.[1] ?? ''
}

export function googleRowToAwinRow(row, now = new Date()) {
  if (row.availability !== 'in_stock') return null
  const price = currentPrice(row, now)
  if (!price) return null
  if (!row.id || !row.title || !row.aw_deep_link || !row.advertiser_id) return null
  if (SKIP_TITLES[row.advertiser_id]?.test(normalizeTitle(row.title))) return null
  return {
    aw_deep_link: row.aw_deep_link,
    product_name: row.title,
    aw_product_id: row.id,
    merchant_product_id: row.id,
    merchant_image_url: row.image_link,
    description: GLUED_TEXT_ADVERTISERS.has(String(row.advertiser_id)) ? unglueText(row.description) : row.description,
    merchant_category: categoryName(row),
    search_price: String(price.value),
    currency: price.currency,
    merchant_name: row.advertiser_name,
    merchant_id: row.advertiser_id,
    merchant_deep_link: row.link,
    brand_name: row.brand || '',
    product_GTIN: row.gtin || '',
    colour: row.color || '',
    size: row.size || '',
    material: row.material || '',
    in_stock: '1',
    language: 'pt',
    variantGroup: row.item_group_id || productHandle(row.link),
  }
}

export function convertGoogleRows(records, now = new Date()) {
  return records.map((row) => googleRowToAwinRow(row, now)).filter(Boolean)
}
