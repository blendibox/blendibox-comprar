// Frase ao lado do preço, na página do produto. "Coletado", e não "verificado":
// lemos o arquivo de produtos enviado pela loja, não conferimos a página dela.
import { formatCollectedAtBr, formatSimpleDateBr } from './date'
import type { Product } from '../types/product'

// Catálogo preenchido à mão (data/amazon-books.csv): o horário do build não diz nada
// sobre quando o preço foi visto, então não mostramos data nenhuma. Ele já sai sem
// preço (lib/amazon.mjs); isto cobre um rebuild com catálogo antigo em cache.
const MANUAL_PRICE_SOURCES = new Set(['amazon-books-manual'])

export function priceFreshnessText(
  product: Pick<Product, 'dataFeedId' | 'merchantDisplayName' | 'priceHistory'>,
  collectedAt: string | null | undefined,
): string {
  if (MANUAL_PRICE_SOURCES.has(product.dataFeedId)) {
    return `Preço anotado manualmente. Confira o valor atual na ${product.merchantDisplayName}.`
  }
  const when = formatCollectedAtBr(collectedAt)
  if (when) return `Preço coletado em ${when} (horário de Brasília). Confirme na loja.`
  // Sem o horário da coleta (ainda carregando, numa navegação dentro do site): só o dia.
  const lastDay = product.priceHistory?.length ? product.priceHistory[product.priceHistory.length - 1].date : null
  return lastDay ? `Preço coletado em ${formatSimpleDateBr(lastDay)}. Confirme na loja.` : 'Confirme o preço na loja.'
}
