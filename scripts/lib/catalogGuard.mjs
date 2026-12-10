// Trava do catálogo (usada por scripts/fetch-feeds.mjs antes de apagar/regravar
// qualquer coisa). A referência é o data/price-history.json versionado: uma
// chave "<loja>/<slug>" por produto da vitrine do último build bom.
//
// 1. Catálogo inteiro abaixo de 70% da referência: feed pela metade (visto em
//    09/10/2026, 8 de ~50 lojas).
// 2. UMA loja grande quase sumindo, mesmo com o total acima de 70% (visto em
//    10/12/2026 às 18:24: o feed combinado da Awin veio sem a Centauro — 7.025
//    dos ~86 mil produtos, 92% do total, passou pela regra 1 — e o
//    update-price-history.mjs apagou o histórico de preços da loja inteira).
//    Loja que tinha pelo menos MERCHANT_MIN_BASELINE produtos e hoje tem menos
//    de MERCHANT_MIN_RATIO disso conta como feed incompleto.
// Desativar uma loja de propósito: rodar o workflow com "allow_shrink".
export const MIN_CATALOG_RATIO = 0.7
export const MERCHANT_MIN_BASELINE = 300
export const MERCHANT_MIN_RATIO = 0.3

const merchantOf = (key) => key.slice(0, key.indexOf('/'))

function countByMerchant(keys) {
  const counts = new Map()
  for (const key of keys) {
    const merchant = merchantOf(key)
    counts.set(merchant, (counts.get(merchant) || 0) + 1)
  }
  return counts
}

/**
 * @param {string[]} baselineKeys  chaves "<loja>/<slug>" do último build bom
 * @param {string[]} todayKeys     mesmas chaves da vitrine de hoje
 * @returns {{ ok: boolean, summary: string, vanished: { merchant: string, before: number, today: number }[] }}
 */
export function checkCatalog(baselineKeys, todayKeys) {
  const baseline = baselineKeys.length
  const today = todayKeys.length
  const ratio = baseline ? today / baseline : 1
  let summary = `vitrine de hoje: ${today} produtos, referência (último build bom): ${baseline} (${(ratio * 100).toFixed(0)}%)`
  const before = countByMerchant(baselineKeys)
  const now = countByMerchant(todayKeys)
  const vanished = [...before.entries()]
    .filter(([merchant, count]) => count >= MERCHANT_MIN_BASELINE && (now.get(merchant) || 0) < count * MERCHANT_MIN_RATIO)
    .map(([merchant, count]) => ({ merchant, before: count, today: now.get(merchant) || 0 }))
    .sort((a, b) => b.before - a.before)
  if (vanished.length) {
    summary += `; loja(s) quase sumindo: ${vanished.map((v) => `${v.merchant} ${v.before}→${v.today}`).join(', ')}`
  }
  return { ok: baseline === 0 || (ratio >= MIN_CATALOG_RATIO && vanished.length === 0), summary, vanished }
}
