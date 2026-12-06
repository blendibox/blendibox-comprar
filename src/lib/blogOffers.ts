// Bloco de ofertas dentro de artigo do blog: lista montada no build a partir do
// catálogo (scripts/generate-blog-offers.mjs), nunca preço escrito no texto. As
// regras abaixo são a fonte única do que entra em cada lista.

export type OfferKind = 'caixa' | 'digital' | null

export interface OfferDetails {
  platform: string
  edition: string
  // o que o comprador recebe, quando a loja diz (senão null: "confira na loja")
  kind: OfferKind
}

export interface BlogOffer {
  slug: string
  merchantSlug: string
  merchantName: string
  name: string
  price: number
  // foto do produto que a própria loja manda no feed
  imageUrl: string
  // título do grupo na lista (a plataforma, nos jogos; a família de tom, nas cores)
  platform: string
  // listas de jogos (OfferListRule)
  edition?: string
  kind?: OfferKind
  // listas escolhidas à mão (OfferPick): o que se vê na foto
  note?: string
}

export interface BlogOffersData {
  // data do catálogo usado (meta.json), não a hora em que o HTML foi gerado
  generatedAt: string
  lists: Record<string, BlogOffer[]>
}

export interface OfferListRule {
  // filtro estrito pelo NOME: null = o produto não entra na lista
  matchName: (name: string) => Omit<OfferDetails, 'kind'> | null
  // o tipo da oferta, lido do nome + descrição da loja
  kindOf: (name: string, description: string) => OfferKind
}

const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()

// Acessório, console (mesmo com o jogo junto) e brinde não são "o jogo".
const NOT_THE_GAME =
  /\bconsole\b|^(controle|headset|fone|capa|skin|poster|camiseta|boneco|funko|mouse|mousepad|teclado|cadeira|suporte|caneca|livro|guia|tampa)\b/

const gtaVi: OfferListRule = {
  matchName(name) {
    const text = normalize(name)
    // "vi" ou "6" como palavra inteira: GTA V não entra
    if (!/\b(gta|grand theft auto)\b/.test(text) || !/\b(vi|6)\b/.test(text) || NOT_THE_GAME.test(text)) return null
    const platform = /\b(ps5|playstation ?5)\b/.test(text) ? 'PlayStation 5' : /\bxbox\b/.test(text) ? 'Xbox Series X|S' : null
    if (!platform) return null
    return { platform, edition: /\bultimate\b/.test(text) ? 'Ultimate' : 'Padrão' }
  },
  kindOf(name, description) {
    const text = normalize(`${name} ${description.replace(/<[^>]+>/g, ' ')}`)
    // "caixa com código" primeiro: a descrição dela também fala em código digital
    if (/code in box|nao acompanha (o )?disco|sem disco|caixa[^.]{0,80}codigo/.test(text)) return 'caixa'
    if (/codigo digital|formato digital|versao digital|produto digital/.test(text)) return 'digital'
    return null
  },
}

export const OFFER_LISTS: Record<string, OfferListRule> = { 'gta-vi': gtaVi }

// Listas escolhidas à mão, quando o nome do produto não basta (cor se escolhe
// olhando a foto). Preço, nome e foto continuam vindo do catálogo do dia: se o
// produto sair do catálogo, sai da lista e o build avisa no log.
export interface OfferPick {
  merchantSlug: string
  slug: string
  group: string
  note: string
}

const VIVO = 'Turquesa: mais intenso que a Aqua Splash'
const DISCRETO = 'Claros e discretos'

const pick = (group: string, merchantSlug: string, slug: string, note: string): OfferPick => ({ merchantSlug, slug, group, note })

export const OFFER_PICKS: Record<string, OfferPick[]> = {
  // fotos conferidas em 04/12/2026
  'aqua-splash': [
    pick(VIVO, 'zeenow', 'comedouro-alto-pet-games-cat-eat-verde-agua-para-gatos-u-10302', 'ciano bem vivo'),
    pick(VIVO, 'mobly', 'cabideiro-prisma-turquesa-pla-va979ac56nuhmob', 'turquesa puxado pro verde'),
    pick(VIVO, 'mobly', 'puff-redondo-copenhage-veludo-verde-agua-pla-mo895up70alxmob', 'veludo turquesa, mais fechado'),
    pick(VIVO, 'motorola', 'smartphone-motorola-moto-g37-5g-128gb-4gb-ram-8gb-ram-boost-camera-50-mp-tela-6-1966', 'traseira turquesa, um pouco mais escura'),
    pick(VIVO, 'gigantec', 'console-nintendo-switch-lite-32gb-turquesa-hbh-s-baza1-32026', 'turquesa brilhante'),
    pick(DISCRETO, 'vivara', 'porta-cartoes-life-em-couro-verde-agua-bebe-e-azul-bebe-di00005311', 'azul e verde bem clarinhos'),
    pick(DISCRETO, 'vivara', 'anel-life-my-stone-em-prata-925-com-calcedonia-aquamarine-al00098800', 'pedra azul-água, mais azulada'),
    pick(DISCRETO, 'kabum', 'kindle-amazon-12-geracao-16gb-wi-fi-tela-6-papel-eletronico-antirreflexo-verde-a-1084214', 'verde-água acinzentado'),
  ],
}

export const OFFER_KIND_LABEL: Record<'caixa' | 'digital', string> = {
  caixa: 'Caixa com código, sem disco',
  digital: 'Código digital',
}
