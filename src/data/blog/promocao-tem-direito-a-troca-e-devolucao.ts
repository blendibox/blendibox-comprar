import type { BlogPost } from '../../types/blog'

// Fontes oficiais (sem afiliado; hosts em EDITORIAL_HOSTS, no BlogPostPage). Os
// artigos do CDC e do Decreto citados foram conferidos no texto do Planalto na data
// de CHECKED. Ao revisar, reconferir e atualizar a data e o updatedAt.
const CDC = 'https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm'
const DECREE = 'https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2013/decreto/d7962.htm'
const CONSUMIDOR = 'https://www.consumidor.gov.br/pages/conteudo/publico/1'
const CHECKED = '3 de dezembro de 2026'

export const promocaoTemDireitoATrocaEDevolucao: BlogPost = {
  slug: 'promocao-tem-direito-a-troca-e-devolucao',
  title: 'Produto em promoção tem troca ou devolução? O que o CDC garante',
  metaTitle: 'Promoção Tem Troca ou Devolução? Seus Direitos pelo CDC',
  metaDescription:
    'Produto em promoção pode trocar ou devolver? Veja o que o CDC garante: 7 dias na compra on-line, defeito, preço anunciado e desconto falso.',
  keyword: 'produto em promoção pode trocar',
  secondaryKeywords: [
    'direito de arrependimento 7 dias',
    'loja não aceita devolução em promoção',
    'desconto falso o que fazer',
    'código de defesa do consumidor compras online',
    'preço diferente do anunciado',
  ],
  publishedAt: '2026-12-07',
  excerpt:
    'Desconto de 70% não tira direitos. Veja o que vale para arrependimento, defeito, “não aceitamos trocas” e preço anunciado, e como conferir o desconto.',
  blocks: [
    {
      type: 'p',
      text: 'Desconto grande não diminui seus direitos. Um produto com 70% de desconto tem a mesma garantia legal de um vendido pelo preço cheio, e a compra pela internet continua podendo ser desfeita no prazo da lei.',
    },
    {
      type: 'p',
      text: `Este guia explica o que vale em promoções, com base no [Código de Defesa do Consumidor](${CDC}) (CDC) e no [decreto do comércio eletrônico](${DECREE}), consultados em ${CHECKED}.`,
    },

    { type: 'h2', text: 'Resumo: o que vale em uma promoção' },
    {
      type: 'table',
      headers: ['Situação', 'O que a lei prevê', 'Artigo'],
      rows: [
        ['Desistir de compra on-line', '7 dias a partir do recebimento, com devolução do que foi pago', '49'],
        ['Defeito aparente em produto durável, como celular, móvel ou roupa', '90 dias para reclamar, a partir da entrega', '26'],
        ['Defeito aparente em produto não durável, como alimento ou cosmético', '30 dias para reclamar, a partir da entrega', '26'],
        ['Defeito oculto', 'O prazo começa quando o defeito aparece', '26'],
        ['A loja não cumpre o preço anunciado', 'Exigir a oferta, aceitar produto equivalente ou cancelar com reembolso', '35'],
        ['Troca por gosto ou tamanho em loja física', 'A lei não obriga; vale o que a loja prometer', '30'],
      ],
    },

    { type: 'h2', text: 'Arrependimento: 7 dias, com ou sem promoção' },
    {
      type: 'p',
      text: 'Quando a compra é feita fora da loja, como pela internet ou por telefone, o artigo 49 permite desistir em 7 dias, contados da assinatura do contrato ou do recebimento do produto. A lei não pede justificativa nem abre exceção para liquidação.',
    },
    {
      type: 'ul',
      items: [
        '**Reembolso:** o que foi pago durante o prazo, a qualquer título, inclusive o frete, deve ser devolvido de imediato e com atualização.',
        '**Frete da devolução:** o Superior Tribunal de Justiça já decidiu que o custo da postagem é do fornecedor (REsp 1.340.604).',
        `**Como pedir:** a loja tem de informar com clareza como exercer o direito. Você pode usar o mesmo canal da compra, e ela deve confirmar na hora que recebeu o pedido ([Decreto 7.962/2013](${DECREE}), artigo 5º).`,
        '**Cartão de crédito:** cabe à loja avisar a administradora, para a compra não ser lançada ou para o valor ser estornado.',
        '**Estado do produto:** o artigo 49 não exige embalagem lacrada. Mesmo assim, devolva o item completo e conservado, para evitar discussão.',
      ],
    },
    {
      type: 'p',
      text: 'Há debate em situações específicas, como produtos feitos sob encomenda, perecíveis e conteúdo digital já acessado. E atenção: compra feita pessoalmente na loja não tem o prazo de arrependimento.',
    },

    { type: 'h2', text: 'A loja pode dizer “não aceitamos trocas ou devoluções”?' },
    {
      type: 'p',
      text: 'Não para tirar o que a lei garante. A garantia legal vale sem precisar de termo escrito, e o contrato não pode excluí-la (artigos 24 e 25). Também são nulas as cláusulas que afastam a responsabilidade por defeitos ou retiram a opção de reembolso nos casos previstos no Código (artigo 51, incisos I e II).',
    },
    {
      type: 'p',
      text: 'A regra da loja pode tratar do que a lei não obriga, como trocar por gosto uma peça comprada na loja física. Essa condição precisa estar clara antes da compra.',
    },
    { type: 'h3', text: 'E quando o desconto vem de uma avaria avisada?' },
    {
      type: 'p',
      text: 'Peça de mostruário, estoque antigo e produto com pequeno dano podem ser vendidos mais baratos, desde que a informação seja clara e precisa (artigos 6º, III, e 31). Em geral, quem comprou sabendo de um arranhão ou de uma capa amassada não consegue reclamar exatamente disso depois.',
    },
    {
      type: 'p',
      text: 'Isso não cobre um problema diferente do avisado, como peça faltando, produto que não funciona ou dano muito maior que o descrito. E, na compra on-line, o prazo de arrependimento continua valendo. Se o aviso for vago, peça fotos ou detalhes antes de pagar.',
    },

    { type: 'h2', text: 'Defeito em produto comprado na promoção' },
    {
      type: 'ul',
      items: [
        '**Prazo para reclamar:** 90 dias para produto durável e 30 para não durável, contados da entrega (artigo 26). No defeito oculto, contam de quando ele aparece.',
        '**Reclame por escrito:** a reclamação comprovada ao fornecedor segura o prazo até a resposta negativa dele (artigo 26, § 2º, I).',
        '**Prazo para resolver:** em regra, o fornecedor tem até 30 dias para sanar o problema (artigo 18, § 1º).',
        '**Se não resolver:** você escolhe entre outro produto da mesma espécie em perfeitas condições, o dinheiro de volta com atualização ou o abatimento proporcional do preço.',
        '**Sem esperar:** em produto essencial, ou quando trocar a parte defeituosa comprometer a qualidade ou o valor do item, dá para exigir uma dessas opções de imediato (artigo 18, § 3º).',
        '**Quem responde:** os fornecedores respondem solidariamente, ou seja, você pode cobrar, por exemplo, a loja ou o fabricante (artigo 18).',
      ],
    },

    { type: 'h2', text: 'O desconto de 70% é de verdade?' },
    {
      type: 'p',
      text: 'O percentual só significa alguma coisa se o preço “de” for real. A publicidade enganosa é proibida, inclusive sobre preço (artigo 37), e quem anuncia é que precisa provar que a informação é verdadeira (artigo 38). Aumentar o preço antes da campanha para exibir um desconto maior é o exemplo clássico.',
    },
    {
      type: 'p',
      text: '**Exemplo hipotético:** um produto anunciado “de R$ 1.000 por R$ 300” mostra 70% de desconto. Se nos meses anteriores ele era vendido por R$ 350, a economia real fica em cerca de 14%.',
    },
    {
      type: 'ul',
      items: [
        '**Veja o histórico:** as páginas de produto do Compare Ofertas mostram o gráfico de preço quando já há registros. Na página de [quedas de preço](/quedas-de-preco/), comparamos o valor atual com o habitual dos últimos meses de monitoramento (até 90 dias), e não só com o preço anterior.',
        '**Conheça o limite:** nosso histórico começa quando passamos a acompanhar o produto e não cobre todo o mercado.',
        '**Compare outras lojas:** o mesmo item pode estar mais barato fora da campanha.',
        '**Em kits e combos:** some quanto custam os itens avulsos no momento. Um desconto alto sobre o preço cheio pode representar pouca vantagem se os avulsos também estiverem em promoção.',
        `**Olhe o preço final:** frete e outras despesas devem aparecer discriminados ([Decreto 7.962](${DECREE}), artigo 2º, IV). Compare também o valor no Pix e no parcelamento.`,
      ],
    },

    { type: 'h2', text: 'Anunciaram um preço e cobraram outro' },
    {
      type: 'p',
      text: 'Informação ou publicidade suficientemente precisa obriga o fornecedor que a divulga ou se utiliza dela (artigo 30). Se ele se recusar a cumprir, o artigo 35 deixa a escolha com o consumidor: exigir o que foi anunciado, aceitar produto equivalente ou desfazer o negócio, com devolução do valor antecipado e perdas e danos.',
    },
    {
      type: 'p',
      text: 'Há um limite prático: em erro evidente, como um eletrodoméstico caro anunciado por centavos, a Justiça costuma considerar a boa-fé dos dois lados e pode não obrigar a venda.',
    },
    {
      type: 'p',
      text: 'Em sites de comparação, inclusive o nosso, os preços vêm das lojas e podem mudar entre a atualização e o seu clique. Confira o valor na loja antes de pagar e, se houver diferença, guarde um print das duas telas.',
    },

    { type: 'h2', text: 'Presente de Natal: atenção ao calendário' },
    {
      type: 'ul',
      items: [
        'Os 7 dias do arrependimento contam do recebimento. Um presente comprado on-line e entregue no começo de dezembro pode sair do prazo antes do dia 25.',
        'Algumas lojas ampliam o prazo de troca no fim de ano. Se a promessa foi anunciada, ela obriga a loja: leia as condições e guarde o registro.',
        'Guarde nota fiscal e etiquetas. Para trocar por gosto ou tamanho fora do arrependimento, vale a política da loja. Para defeito, vale a garantia legal.',
      ],
    },

    { type: 'h2', text: 'Deu problema: passo a passo' },
    {
      type: 'ol',
      items: [
        '**Junte as provas:** print da oferta com data e preço, confirmação do pedido, nota fiscal e fotos do produto e da embalagem.',
        `**Fale com a loja por escrito** e guarde o protocolo. No comércio eletrônico, ela deve responder em até 5 dias ([Decreto 7.962](${DECREE}), artigo 4º).`,
        `**Registre no [consumidor.gov.br](${CONSUMIDOR})**, se a empresa estiver cadastrada. Ela tem até 10 dias para responder.`,
        '**Procure o Procon** da sua cidade ou do seu estado.',
        '**Juizado Especial Cível:** em causas de até 20 salários mínimos, não é obrigatório ter advogado. A ação de responsabilidade contra o fornecedor pode ser proposta onde você mora (artigo 101, I, do CDC).',
      ],
    },

    { type: 'h2', text: 'Antes de comprar: confira em um minuto' },
    {
      type: 'ul',
      items: [
        'A loja mostra nome empresarial, CNPJ ou CPF, endereço e contato? No comércio eletrônico, isso é obrigatório (Decreto 7.962, artigo 2º).',
        'Há alguma restrição na oferta, como avaria ou prazo maior de entrega? Ela deve estar informada com clareza e destaque.',
        'Qual é o preço final, com frete?',
        'Como se pede troca ou devolução?',
        'A loja é do Brasil? O CDC inclui fornecedores estrangeiros na definição, mas fazer valer o direito contra uma empresa sem presença no país é bem mais difícil. Veja os cuidados no nosso [artigo sobre a YesStyle](/blog/yesstyle-no-brasil-como-comprar-e-pausa-nos-pedidos/).',
      ],
    },

    { type: 'h2', text: 'Fontes e leitura complementar' },
    {
      type: 'ul',
      items: [
        `[Código de Defesa do Consumidor (Lei 8.078/1990)](${CDC})`,
        `[Decreto 7.962/2013, sobre comércio eletrônico](${DECREE})`,
        `[Como funciona o consumidor.gov.br](${CONSUMIDOR})`,
        'Cartilha do consumidor: compras online, da Comissão de Direito do Consumidor da OAB/SC, Subseção Joinville.',
      ],
    },
    {
      type: 'p',
      text: 'Este artigo é informativo e não substitui orientação jurídica. Cada caso depende dos detalhes e das provas; em caso de dúvida, procure o Procon, a Defensoria Pública ou um advogado.',
    },
  ],
  faq: [
    {
      q: 'Produto em promoção pode ser trocado?',
      a: 'Se tiver defeito, vale a garantia legal, como em qualquer produto. Se a compra foi on-line, há 7 dias para desistir a partir do recebimento. Troca por gosto em loja física depende da política da loja.',
    },
    {
      q: 'Qual é o prazo para devolver uma compra feita na internet?',
      a: 'São 7 dias, contados do recebimento do produto ou da assinatura do contrato, segundo o artigo 49 do Código de Defesa do Consumidor.',
    },
    {
      q: 'Quem paga o frete da devolução por arrependimento?',
      a: 'O Superior Tribunal de Justiça já decidiu que o custo da postagem é do fornecedor (REsp 1.340.604).',
    },
    {
      q: 'A loja pode recusar a devolução porque o produto estava com desconto?',
      a: 'Não nos casos que a lei garante, como o arrependimento na compra on-line e o defeito não resolvido. É nula a cláusula que retira a opção de reembolso nos casos previstos no Código (artigo 51, II).',
    },
    {
      q: 'Comprei em liquidação na loja física. Tenho 7 dias para desistir?',
      a: 'Não. O arrependimento vale para compras feitas fora do estabelecimento. Na loja física, há a garantia contra defeitos e o que a loja prometer sobre troca.',
    },
    {
      q: 'Como saber se um desconto é falso?',
      a: 'Compare o preço atual com o que o produto custou nas semanas e meses anteriores e com o de outras lojas. Pelo artigo 38 do CDC, cabe a quem anuncia provar que a informação da publicidade é verdadeira.',
    },
  ],
  relatedSlugs: ['quando-e-a-black-friday', 'ideias-de-presente-de-natal', 'yesstyle-no-brasil-como-comprar-e-pausa-nos-pedidos'],
}
