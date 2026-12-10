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
- Vermelho: início · Verde: buscar · Canal +/−: rolar mais rápido
