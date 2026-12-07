import type { BlogPost } from '../../types/blog'

// Link de afiliado (Awin, advertiser 131695 = Relaxmedic). Dois clickref pra o
// relatório da Awin separar o clique do topo do clique do fim do artigo.
// A Relaxmedic não forneceu catálogo (27/11/2026): por isso o artigo não tem
// preços nem bloco "offers".
const AFFILIATE_LINK = 'https://www.awin1.com/cread.php?awinmid=131695&awinaffid=2104315&clickref=blog-relaxmedic'
const AFFILIATE_LINK_TOPO = 'https://www.awin1.com/cread.php?awinmid=131695&awinaffid=2104315&clickref=blog-relaxmedic-topo'

// Fontes (links diretos, sem afiliado; hosts em EDITORIAL_HOSTS, no BlogPostPage).
// Loja oficial, operada pela MNL Distribuidora.
const STORE_ABOUT = 'https://relaxmedic.com.br/pages/quem-somos'
const STORE_RETURNS = 'https://relaxmedic.com.br/pages/politica-de-troca-e-devolucao'
const STORE_SHIPPING = 'https://relaxmedic.com.br/pages/politica-de-entrega'
const STORE_PAYMENT = 'https://relaxmedic.com.br/pages/politica-de-pagamento'
const STORE_POINTS = 'https://relaxmedic.com.br/pages/relax-points'
// Fabricante (Grupo Relaxmedic).
const GROUP_ABOUT = 'https://www.gruporelaxmedic.com.br/sobre-nos/'
const GROUP_WARRANTY = 'https://www.gruporelaxmedic.com.br/politica-de-garantia/'
// O Reclame Aqui tem uma página pra marca e outra pra loja oficial.
const RA_BRAND = 'https://www.reclameaqui.com.br/empresa/relax-medic/'
const RA_STORE = 'https://www.reclameaqui.com.br/empresa/mnl-distribuidora/'

// Reputação, políticas e programa de pontos foram conferidos nesta data. Ao
// reconferir, atualizar a data, a tabela e o updatedAt.
const CHECKED = '7 de dezembro de 2026'

export const relaxmedicEConfiavel: BlogPost = {
  slug: 'relaxmedic-e-confiavel',
  title: 'Relaxmedic é confiável? Conheça a marca, os produtos e a garantia',
  metaTitle: 'Relaxmedic é Confiável? Garantia, Reclame Aqui e Loja Oficial',
  metaDescription:
    'Relaxmedic é confiável? Conheça a marca de massageadores e bem-estar desde 1993: reputação no Reclame Aqui, garantia, troca, entrega e cuidados.',
  keyword: 'relaxmedic é confiável',
  secondaryKeywords: [
    'relaxmedic reclame aqui',
    'relaxmedic garantia',
    'relaxmedic assistência técnica',
    'relaxmedic loja oficial',
    'relaxmedic massageador',
  ],
  publishedAt: '2026-12-07',
  excerpt:
    'Marca brasileira de massageadores e produtos de bem-estar desde 1993. Veja a reputação no Reclame Aqui, a garantia e o que conferir antes de comprar.',
  blocks: [
    {
      type: 'p',
      text: `[Visite a loja oficial da Relaxmedic](${AFFILIATE_LINK_TOPO}) (link de afiliado).`,
    },
    {
      type: 'p',
      text: `Os massageadores são a linha tradicional da Relaxmedic, que hoje vende bem mais do que isso. No site da loja, [a empresa se apresenta](${STORE_ABOUT}) como uma marca fundada há mais de 30 anos, líder no mercado e referência em bem-estar e saúde.`,
    },
    {
      type: 'p',
      text: 'Neste guia, mostramos o que ela vende, como está a reputação, como funciona a garantia e o que conferir antes de comprar.',
    },

    { type: 'h2', text: 'Quem é a Relaxmedic?' },
    {
      type: 'p',
      text: `Segundo o [Grupo Relaxmedic](${GROUP_ABOUT}), a marca atua desde 1993 e trabalha com equipes no Brasil e na China. A empresa afirma seguir as normas da Anvisa e do Inmetro.`,
    },
    {
      type: 'p',
      text: 'O grupo também informa que Márcio Atalla, professor de Educação Física conhecido pelo programa “Medida Certa”, da TV Globo, é embaixador da marca.',
    },

    { type: 'h2', text: 'O que a Relaxmedic vende?' },
    { type: 'p', text: 'Estas eram as principais linhas na loja oficial quando consultamos:' },
    {
      type: 'ul',
      items: [
        '**Massageadores:** portáteis, pistolas massageadoras, modelos para pés e pernas, almofadas, assentos, esteiras e poltronas.',
        '**Recuperação:** botas de compressão, eletroestimuladores e itens de terapia fria, de luz e de calor.',
        '**Balanças:** de bioimpedância, digitais e de cozinha.',
        '**Dr. Coluna:** travesseiros, almofadas, assentos e palmilhas da linha ortopédica.',
        '**Saúde e bem-estar:** itens de saúde respiratória, monitoramento, higiene bucal e bolsas térmicas.',
        '**Casa:** desumidificadores e umidificadores.',
        '**Outras categorias:** beleza e suplementos, como creatina, colágeno e vitaminas.',
      ],
    },

    { type: 'h2', text: 'Relaxmedic no Reclame Aqui' },
    {
      type: 'p',
      text: `Há duas páginas diferentes, e vale olhar as duas: a da [marca Relaxmedic](${RA_BRAND}) e a da [loja oficial](${RA_STORE}), operada pela MNL Distribuidora. Estes eram os dados de 1º de junho a 30 de novembro de 2026, consultados em ${CHECKED}:`,
    },
    {
      type: 'table',
      headers: ['Indicador', 'Marca', 'Loja oficial'],
      rows: [
        ['Selo', 'RA1000', 'RA1000'],
        ['Nota no período', '9,3 de 10', '8,5 de 10'],
        ['Reclamações recebidas', '112', '71'],
        ['Respondidas', '100%', '100%'],
        ['Resolvidas', '93,9%', '90,6%'],
        ['Voltariam a fazer negócio', '90,9%', '75,5%'],
      ],
    },
    {
      type: 'p',
      text: 'RA1000 é a classificação máxima do site. Na aba geral, que reúne reclamações de até três anos, o problema mais citado na página da marca era **produto com defeito** (54%). Na loja oficial, era **atraso na entrega** (20%).',
    },
    {
      type: 'p',
      text: '**Nossa leitura:** no período, as duas páginas responderam todas as reclamações e registravam a maior parte como resolvida. Isso não garante que o seu pedido não terá problema, então vale conhecer a garantia e as regras da loja antes de comprar.',
    },

    { type: 'h2', text: 'Garantia e assistência técnica Relaxmedic' },
    {
      type: 'p',
      text: `Segundo a [política de garantia do fabricante](${GROUP_WARRANTY}), os produtos Relaxmedic têm **12 meses de garantia**: 3 meses da garantia legal e 9 meses oferecidos pela marca. O prazo conta da data da nota fiscal ou da entrega, o que ocorrer por último.`,
    },
    {
      type: 'ul',
      items: [
        '**Guarde a nota fiscal:** a política exige o documento.',
        '**Envio:** o produto passa por análise técnica. Se o defeito de fabricação for confirmado dentro da garantia, a Relaxmedic informa que paga o envio, por logística reversa ou reembolso.',
        '**Poltronas:** estofados e espumas têm só 3 meses de garantia. A parte elétrica e a estrutura têm 12.',
        '**O que invalida:** uso fora do manual, sinais de violação ou mau uso, conserto em assistência não autorizada e danos por queda, acidente, agentes da natureza ou transporte inadequado.',
      ],
    },
    {
      type: 'p',
      text: 'Para acionar a garantia, use os canais de atendimento indicados na página da política.',
    },

    { type: 'h2', text: 'Comprando na loja oficial: troca e entrega' },
    {
      type: 'ul',
      items: [
        `**Arrependimento:** em compras pela internet, são 7 dias a partir do recebimento. A [política de troca](${STORE_RETURNS}) pede que você fale primeiro com o atendimento; devoluções enviadas sem autorização podem não ser aceitas.`,
        '**Itens de uso pessoal:** em caso de arrependimento, a loja informa que não aceita produtos com sinais de uso ou manipulação, ou com o lacre violado. Leia essa parte antes de abrir um item que encosta no corpo. Defeitos são analisados mesmo com o produto aberto.',
        `**Entrega:** a [política de entrega](${STORE_SHIPPING}) informa envios para todo o Brasil e até 48 horas para despachar depois da confirmação do pagamento. O prazo da transportadora começa a contar no envio.`,
        '**Presente de Natal:** como o atraso é a reclamação mais citada na página da loja, compre com folga e confira o prazo para o seu CEP.',
      ],
    },
    {
      type: 'p',
      text: 'Se comprar em outra loja ou em um marketplace, entrega e devolução passam por quem vendeu. Guarde a nota fiscal para a garantia.',
    },

    { type: 'h2', text: 'Pagamento, cupons e programa de pontos' },
    {
      type: 'p',
      text: `Na [política de pagamento](${STORE_PAYMENT}) consultada, havia 3% de desconto no Pix, e os cupons não se acumulavam com os descontos da forma de pagamento. Se for parcelar, confira no carrinho o total e se há juros: a página cita parcelamento sem juros em até 10 vezes e também juros após a 5ª parcela. Na mesma data, o site anunciava o cupom RELAX10, com 10% de desconto na primeira compra.`,
    },
    {
      type: 'p',
      text: `A loja tem o [programa Relax Points](${STORE_POINTS}), com 10% da compra de volta em pontos (15% em suplementos). Antes de contar com esse valor, veja as condições:`,
    },
    {
      type: 'ul',
      items: [
        'Os pontos são liberados 7 dias depois do envio do pedido.',
        'Eles vencem 45 dias depois da liberação.',
        'Valem em compras a partir de R$ 50.',
        'O desconto cobre no máximo 20% do valor dos produtos, sem contar o frete.',
      ],
    },
    {
      type: 'p',
      text: 'Em qualquer oferta, olhe o preço final e compare com outras lojas, sem se guiar só pelo percentual de desconto anunciado.',
    },

    { type: 'h2', text: 'Cuidados antes de comprar um aparelho de saúde ou bem-estar' },
    {
      type: 'ul',
      items: [
        '**Contraindicações:** leia o manual de massageadores, botas de compressão e eletroestimuladores. Quem usa marca-passo, está grávida, já teve trombose, tem alguma lesão ou condição de saúde deve falar com um médico antes de usar.',
        '**Balança de bioimpedância:** modelos domésticos fazem estimativas, que mudam com a hidratação e o horário da medição. Use para acompanhar a evolução, não como diagnóstico.',
        '**Medição e tratamento:** em aparelhos como medidor de pressão e inalador, procure o registro na Anvisa na embalagem ou no anúncio e confira o número nos canais da agência.',
        '**Expectativa:** produtos de bem-estar não substituem diagnóstico nem tratamento indicado por um profissional.',
      ],
    },

    { type: 'h2', text: 'Afinal, a Relaxmedic é confiável?' },
    {
      type: 'p',
      text: `Pelo que consultamos em ${CHECKED}, é uma marca estabelecida, com atuação desde 1993, garantia de 12 meses publicada e selo RA1000 nas páginas da marca e da loja oficial. Os pontos de atenção são as reclamações sobre defeito e, na loja, sobre atraso na entrega.`,
    },
    {
      type: 'p',
      text: 'Antes de fechar o pedido, confira a ficha do modelo (voltagem, medidas e funções), o prazo para o seu CEP, as regras de troca e o preço final.',
    },
    {
      type: 'p',
      text: `[Ver os produtos na loja oficial da Relaxmedic](${AFFILIATE_LINK}) (link de afiliado).`,
    },
    {
      type: 'p',
      text: 'Transparência: o Compare Ofertas pode receber comissão por compras realizadas por meio de links de afiliados, sem custo adicional para o consumidor. Isso não altera nossa análise nem nossas recomendações.',
    },
  ],
  faq: [
    {
      q: 'A Relaxmedic é confiável?',
      a: `É uma marca que atua desde 1993. Na consulta de ${CHECKED}, a página da marca e a da loja oficial tinham selo RA1000 no Reclame Aqui. Há reclamações, principalmente sobre defeito e, na loja, sobre atraso na entrega.`,
    },
    {
      q: 'Quanto tempo de garantia tem um produto Relaxmedic?',
      a: 'Segundo a política do fabricante, 12 meses, com nota fiscal. Em poltronas, estofados e espumas têm 3 meses.',
    },
    {
      q: 'Quem paga o envio para a assistência técnica da Relaxmedic?',
      a: 'A política informa que, quando o defeito de fabricação é confirmado dentro da garantia, a Relaxmedic arca com o envio, por logística reversa ou reembolso.',
    },
    {
      q: 'Quem vende na loja oficial da Relaxmedic?',
      a: 'A loja oficial é operada pela MNL Distribuidora, que tem uma página própria no Reclame Aqui, separada da página da marca.',
    },
    {
      q: 'A loja oficial da Relaxmedic entrega em todo o Brasil?',
      a: 'Sim, segundo a política de entrega. O prazo depende do frete escolhido e do endereço.',
    },
    {
      q: 'A Relaxmedic dá desconto no Pix?',
      a: `Na consulta de ${CHECKED}, a loja informava 3% de desconto no Pix. Os cupons não se acumulavam com os descontos da forma de pagamento.`,
    },
  ],
}
