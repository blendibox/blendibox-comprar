# Compare Ofertas — app de TV (Samsung Tizen)

App do comparador para TVs Samsung, feito para o controle remoto e compatível
com TVs de 2018 em diante (Tizen 4.0 / Chromium 56).

Lê os mesmos dados públicos do site (`https://comprar.blendibox.com.br/data/`)
e mais o catálogo leve em `data/tv/`, gerado no build do site por
`scripts/generate-tv-catalog.mjs`.

## Pastas
- `src/` — código do app (JavaScript moderno)
- `tizen/` — o projeto que o Tizen Studio instala na TV (`js/app.js` é gerado)

## Alterar e gerar de novo
```
cd tv-app
npm install
npm run build
```

## Instalar na TV
1. Tizen Studio → File → Import → General → Existing Projects into Workspace →
   escolha a pasta `tv-app/tizen` (sem marcar "copy").
2. Conecte a TV (`sdb connect <ip-da-tv>`) e confira que ela está selecionada
   na lista de aparelhos.
3. Botão direito no projeto → Run As → Tizen Web Application.

## Controle remoto
- Setas: navegar · OK: abrir · Voltar: tela anterior (na tela inicial, sai)
- Vermelho: início · Verde: buscar · Amarelo: favoritos · Canal +/−: rolar mais rápido

## Favoritos automáticos
Todo produto aberto entra nos favoritos (guardados na própria TV). Enquanto o
app está aberto, ele confere os preços ao abrir e a cada 30 minutos e avisa
quando algum mudou. Na tela de Favoritos dá para remover cada um.

## Variações
Cores e tamanhos do mesmo produto aparecem como um item só, com o número de
opções. A regra fica em `src/variants.js` e no `scripts/generate-tv-catalog.mjs`
do site — mantenha as duas iguais.

## Vitrine do Smart Hub
Com o app fixado na barra da TV, ao passar sobre o ícone aparece uma vitrine
com os favoritos que mudaram de preço, os vistos e as quedas do dia. O app
monta o conteúdo (`src/preview.js`) e o serviço `tizen/service/service.js`
entrega para a TV. A Samsung só aceita uma atualização a cada 10 minutos, e a
vitrine é atualizada quando o app é aberto e, com ele fechado, quando a
própria TV roda o serviço: aí ele pede a vitrine ao Worker do Compare Ofertas.

## Worker (favoritos com o app fechado)
O app manda os favoritos para `worker/tv-worker.js` (`POST /tv/sync`) com um
código anônimo da TV, sem e-mail. Todo dia às 09:30 UTC o Worker confere os
preços e o serviço da vitrine busca o resultado em `GET /tv/preview`.
