import type { BlogContentBlock, BlogPaletteColor, BlogPost } from '../../types/blog'

// Fontes: páginas da Pantone Brasil lidas em 04/12/2026 (hosts em
// EDITORIAL_HOSTS, no BlogPostPage). Texto com as nossas palavras. Os produtos
// da lista 'aqua-splash' ficam em src/lib/blogOffers.ts (escolhidos olhando as
// fotos; preço e disponibilidade vêm do catálogo de cada build).
const PANTONE_COR_DO_ANO = 'https://www.pantone.com.br/cor-do-ano-2027/'
const PANTONE_COMUNICADO = 'https://www.pantone.com.br/artigos/press-release/press-release-cor-do-ano-2027/'
const PANTONE_PALETAS = 'https://www.pantone.com.br/artigos/cor-do-ano/harmonias-da-pantone-cor-do-ano-2027/'
const GUIA_2027 = '/blog/cores-tendencia-verao-2027-e-cor-do-ano/'

// As seis paletas: nomes e códigos como aparecem nas imagens da página de
// paletas; hex e degradês medidos nelas em 04/12/2026 (aproximação de tela).
const cor = (name: string, code: string, hex: string): BlogPaletteColor => ({ name, code, hex })
const metalico = (name: string, code: string, stops: string): BlogPaletteColor => ({ name, code, gradient: `linear-gradient(90deg, ${stops})` })
const AQUA: BlogPaletteColor = { ...cor('Aqua Splash', '14-4812 TCX', '#85CED1'), highlight: true }

function paleta(name: string, idea: string, colors: BlogPaletteColor[]): BlogContentBlock[] {
  return [
    { type: 'h3', text: name },
    { type: 'p', text: idea },
    { type: 'palette', label: `Cores da paleta ${name}`, colors },
  ]
}

const PALETAS: BlogContentBlock[] = [
  ...paleta('Surf & Turf (Surfe e Areia)', 'O frescor do oceano ao lado do calor seco das dunas.', [
    cor('Foam Green', '14-0115 TCX', '#B3C69B'),
    cor('Surf Spray', '14-4807 TCX', '#B3C9C1'),
    AQUA,
    cor('Niagara', '17-4123 TCX', '#5587A6'),
    cor('Seed Pearl', '12-0703 TCX', '#E6DAC5'),
    cor('Sun Kiss', '12-0807 TCX', '#EBD1BC'),
    cor('Cuban Sand', '15-1314 TCX', '#C2A68D'),
    cor('Dolphin', '16-2901 TCX', '#9C979B'),
  ]),
  ...paleta('A Place in Space (Um Lugar no Espaço)', 'Tons misteriosos do cosmos, com o aqua surgindo como estrela cadente.', [
    cor('Cosmic Sky', '15-3909 TCX', '#ABABC5'),
    cor('Troposphere', '17-3926 TCX', '#75849B'),
    cor('Galaxy Blue', '19-4055 TCX', '#2A4C7A'),
    cor('Striking Purple', '18-3025 TCX', '#954E88'),
    AQUA,
    cor('Virtual Pink', '18-1856 TCX', '#C6174E'),
    cor('Moonlite Mauve', '16-2614 TCX', '#D28FB0'),
    cor('Moonscape', '17-1708 TCX', '#746069'),
  ]),
  ...paleta('A Treasured Medley (Uma Composição Preciosa)', 'Cores de minerais, resinas fósseis e pedras preciosas.', [
    AQUA,
    cor('Macaw Green', '16-0230 TCX', '#9DB540'),
    cor('Sulphur Spring', '13-0650 TCX', '#D5D617'),
    cor('Amber Green', '17-0840 TCX', '#9B803B'),
    cor('Rhapsody', '16-3817 TCX', '#A086AA'),
    cor('Coral Reef', '15-1331 TCX', '#F9A181'),
    cor('Mineral Yellow', '15-1046 TCX', '#D39B41'),
    cor('Bronze Brown', '18-0937 TCX', '#815E2D'),
  ]),
  ...paleta('Destinations (Destinos)', 'Viagens, do deserto ao mar, com especiarias e templos.', [
    cor("Tiger's Eye", '17-1038 TCX', '#987C61'),
    cor('Sudan Brown', '18-1160 TCX', '#AD6C29'),
    cor('Spice Route', '17-1345 TCX', '#BB5B40'),
    cor('Tibetan Red', '19-1934 TCX', '#782B39'),
    cor('Temple Gray', '13-0005 TCX', '#C8C4C1'),
    AQUA,
    cor('Sea of Belize', '18-4037 TCX', '#2A6C98'),
    cor('Palm', '15-0535 TCX', '#B0AF60'),
  ]),
  ...paleta('Birds of a Feather (Aves da Mesma Plumagem)', 'Contrastes dramáticos inspirados em penas de pavão e de pato. Quatro tons são metálicos (códigos TPM); o degradê imita o brilho.', [
    cor('Feather Gray', '15-1305 TCX', '#B8AD9F'),
    AQUA,
    metalico('Polished Turquoise', '20-0148 TPM', '#0B799D 3%, #2E88A8 12%, #65A3B8 22%, #AEC6CA 32%, #ECE6DA 40%, #CDD8CF 46%, #8BB6BD 55%, #3C93A9 65%, #06789B 75%, #348BAB 86%, #599DB6 97%'),
    metalico('Diode Blue', '20-0147 TPM', '#0C4CAB 3%, #3F62B4 12%, #6D7DC0 22%, #A9ACCA 32%, #EBE5DA 40%, #B4BECE 46%, #547CB5 55%, #1253AA 65%, #094AA9 75%, #3F62B1 86%, #6476BE 97%'),
    cor('Gold Flake', '16-0748 TCX', '#BA9212'),
    metalico('Celtic Glow', '20-0181 TPM', '#359368 3%, #52A17B 12%, #7AB594 22%, #B7D0BA 32%, #EDE8DA 40%, #D3DBC7 46%, #9EC2A8 55%, #5FA882 65%, #35956A 75%, #57A57F 86%, #71B291 97%'),
    metalico('Amphibious', '20-0178 TPM', '#588476 3%, #6B9285 12%, #769A8E 22%, #7B9D92 32%, #D4DAC9 40%, #CFD3C4 46%, #9AAEA0 55%, #5D8877 65%, #527F70 75%, #638B7E 86%, #80A397 97%'),
    cor('Willow', '16-0632 TCX', '#9B8B51'),
  ]),
  ...paleta('Pool Party (Festa na Piscina)', 'Cores alegres de brincadeira na água, com ar de bala de goma.', [
    cor('Summer Sun', '12-0650 TCX', '#EDE236'),
    cor('Vibrant Orange', '16-1364 TCX', '#FF741F'),
    cor('Fruit Dove', '17-1926 TCX', '#CE5C79'),
    cor('Racing Red', '19-1763 TCX', '#BC152B'),
    cor('Jasmine Green', '15-0545 TCX', '#7EC942'),
    AQUA,
    cor('Baja Blue', '18-3946 TCX', '#606BB0'),
    cor('Sparkling Grape', '19-3336 TCX', '#7A3477'),
  ]),
]

export const aquaSplashCorDoAno2027Pantone: BlogPost = {
  slug: 'aqua-splash-cor-do-ano-2027-pantone',
  title: 'Aqua Splash é a cor do ano 2027 da Pantone: o que significa e como usar',
  metaTitle: 'Aqua Splash: Cor do Ano 2027 da Pantone (14-4812) | Compare Ofertas',
  metaDescription:
    'A Pantone escolheu o Aqua Splash (14-4812) como cor do ano 2027. Veja o significado, as 6 paletas oficiais, como combinar e produtos em tons parecidos.',
  keyword: 'cor do ano 2027',
  secondaryKeywords: [
    'aqua splash',
    'pantone 14-4812',
    'cor do ano pantone 2027',
    'como combinar aqua splash',
    'verde água 2027',
    'turquesa 2027',
  ],
  publishedAt: '2026-12-06',
  excerpt:
    'A cor do ano 2027 da Pantone é um azul-esverdeado que lembra água de piscina. Veja o que ela representa, com o que combina e produtos em tons parecidos.',
  blocks: [
    {
      type: 'p',
      text: `A Pantone anunciou em 1º de dezembro de 2026 a cor do ano 2027: **PANTONE 14-4812 Aqua Splash**, um azul-esverdeado claro, de água. Neste guia você vê o que a cor representa, as seis paletas oficiais, com o que ela combina e produtos do nosso catálogo em tons parecidos.`,
    },
    {
      type: 'swatch',
      hex: '#85CED1',
      name: 'Aqua Splash',
      code: 'PANTONE 14-4812',
      note: 'Aproximação para tela (#85CED1), medida no chip publicado pela Pantone Brasil. Cada monitor mostra um pouco diferente; para tecido, tinta ou impressão, use o guia físico.',
    },

    { type: 'h2', text: 'O que é o Aqua Splash' },
    {
      type: 'p',
      text: 'É uma mistura de azul e verde que a Pantone liga ao movimento da água, que muda de profundidade e de tom. Na leitura da empresa, a cor fica no encontro entre tecnologia, natureza e bem-estar emocional: um contraponto fresco e calmo às distrações de uma rotina muito digital.',
    },
    {
      type: 'ul',
      items: [
        '**Clareza e renovação:** um convite a pausar, respirar e recomeçar.',
        '**Adaptação:** a fluidez da água como imagem de quem se ajusta a mudanças constantes.',
        '**Meio ambiente:** a Pantone associa a cor à proteção dos oceanos e, neste lançamento, anunciou uma parceria com a Water.org, organização que trabalha por água potável e saneamento.',
      ],
    },
    {
      type: 'p',
      text: 'Depois do Cloud Dancer, o branco suave escolhido para 2026, a cor do ano volta a ter presença: chama atenção sem pesar.',
    },

    { type: 'h2', text: 'As 6 paletas oficiais com Aqua Splash' },
    {
      type: 'p',
      text: `A Pantone montou seis combinações em torno da cor, com oito tons cada; a Aqua Splash aparece contornada. Os quadrados são aproximações para tela, medidas nas imagens da [página de paletas da Pantone Brasil](${PANTONE_PALETAS}): para uso profissional, confira o código no guia físico.`,
    },
    ...PALETAS,

    { type: 'h2', text: 'Como usar o Aqua Splash na roupa, na beleza e em casa' },
    {
      type: 'p',
      text: `Estas são as principais sugestões do [comunicado oficial da Pantone](${PANTONE_COMUNICADO}), resumidas:`,
    },
    {
      type: 'table',
      headers: ['Onde', 'Sugestão da Pantone'],
      rows: [
        ['Roupas', 'Tecidos leves e fluidos, como o chiffon, e acabamentos que refletem a luz'],
        ['Bolsas, acessórios e calçados', 'Um toque divertido e fora do convencional'],
        ['Maquiagem e unhas', 'Nos lábios, rosa, pêssego e coral suavizam; frutas vermelhas contrastam. Nas unhas, acabamento perolado'],
        ['Decoração', 'Com branco puro ou azul-marinho, clima de litoral; com terracota, madeira natural e verdes de planta, ar mais orgânico'],
        ['Cozinha e banheiro', 'Em armários, eletrodomésticos e superfícies de vidro'],
      ],
    },
    {
      type: 'p',
      text: 'Nossa dica para testar sem arriscar: comece por uma peça só e pequena (um acessório, uma almofada, um objeto na mesa) e deixe o resto neutro. Se a cor agradar no dia a dia, aí vale pensar em algo maior.',
    },

    { type: 'h2', text: 'Produtos em tons parecidos no nosso catálogo' },
    {
      type: 'quote',
      text: 'Importante: nenhum destes produtos é oficial da Pantone nem foi anunciado no código 14-4812. Escolhemos olhando as fotos das lojas, e nenhum é idêntico. O nome da cor ("turquesa", "verde água") muda muito de uma marca para outra e a tela também altera o tom: veja as fotos na loja antes de comprar.',
    },
    {
      type: 'offers',
      listId: 'aqua-splash',
      searchHref: '/?busca=turquesa',
      searchLabel: 'Ver mais produtos turquesa na busca',
    },

    { type: 'h2', text: 'Aqua Splash e as outras cores de 2027' },
    {
      type: 'p',
      text: `Antes da Pantone, consultorias e marcas de tinta já tinham escolhido as suas cores do ano 2027, entre azuis vivos, verdes calmos e marrons. Veja o comparativo, junto com a paleta Pantone do verão 2027, no nosso [guia de cores tendência para 2027](${GUIA_2027}).`,
    },
    {
      type: 'p',
      text: `No lançamento, a Pantone também apresentou parcerias com marcas como Bulova (relógio), Bath & Body Works (fragrância) e TWOPAGES (cortinas). A lista completa está na [página oficial da cor do ano](${PANTONE_COR_DO_ANO}); alguns produtos oficiais não são vendidos no Brasil.`,
    },

    { type: 'h2', text: 'Fontes' },
    {
      type: 'ul',
      items: [
        `[Pantone Brasil: Cor do Ano 2027](${PANTONE_COR_DO_ANO})`,
        `[Pantone Brasil: comunicado de imprensa da Cor do Ano 2027](${PANTONE_COMUNICADO}) (1º de dezembro de 2026)`,
        `[Pantone Brasil: as seis paletas com Aqua Splash](${PANTONE_PALETAS})`,
      ],
    },
  ],
  faq: [
    {
      q: 'Qual é a cor do ano 2027 da Pantone?',
      a: 'É a PANTONE 14-4812 Aqua Splash, um azul-esverdeado claro e aquático, anunciada em 1º de dezembro de 2026.',
    },
    {
      q: 'Qual é o código hexadecimal do Aqua Splash?',
      a: 'No chip publicado pela Pantone Brasil, a cor aparece na tela como #85CED1. É uma aproximação: o código oficial é o 14-4812, e a reprodução fiel depende do guia físico da Pantone.',
    },
    {
      q: 'Aqua Splash é o mesmo que verde-água ou turquesa?',
      a: 'É da mesma família, entre o azul e o verde, mas não é sinônimo. Nas fotos que olhamos no nosso catálogo, o mesmo nome muda muito: há "verde água" que é um ciano vivo, outro acinzentado e outro verde bem pálido, e vários "turquesa" são mais intensos ou escuros que o Aqua Splash. O jeito é comparar pela foto.',
    },
    {
      q: 'Com que cores o Aqua Splash combina?',
      a: 'Entre as sugestões da Pantone estão branco puro e azul-marinho, para um clima litorâneo, e terracota, madeira natural e verdes de planta, para um ar orgânico. Na maquiagem, rosa, pêssego, coral e tons de frutas vermelhas.',
    },
    {
      q: 'Qual foi a cor do ano 2026?',
      a: 'Foi o Cloud Dancer, um branco suave.',
    },
  ],
  relatedSlugs: ['cores-tendencia-verao-2027-e-cor-do-ano', 'ideias-de-presente-de-natal'],
}
