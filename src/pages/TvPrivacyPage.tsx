// Política de privacidade do app "Compare Ofertas" para Smart TV Samsung.
// A Samsung pede a URL desta página no cadastro do app (TV Seller Office) e
// exige o texto em inglês — por isso a versão em inglês vem logo abaixo (#en).
export function TvPrivacyPage() {
  return (
    <div className="page legal-page">
      <header className="page__header">
        <h1>Privacidade no app Compare Ofertas para TV</h1>
        <p className="page__meta">
          Última atualização: dezembro de 2026 · <a href="#en">English version below</a>
        </p>
      </header>

      <section>
        <h2>Resumo</h2>
        <p>
          O app não pede cadastro, login, nome nem e-mail. Ele não acessa o que você assiste na TV,
          não usa o microfone e não mostra anúncios personalizados. Os produtos que você abre ficam
          salvos nos Favoritos para a TV avisar quando o preço mudar.
        </p>
      </section>

      <section>
        <h2>O que fica só na sua TV</h2>
        <ul>
          <li>Os produtos que você abriu (Favoritos) e o preço que eles tinham quando você viu;</li>
          <li>As últimas buscas que você fez no app;</li>
          <li>As recomendações “Recomendados pra você”, calculadas na própria TV a partir dos dois itens acima.</li>
        </ul>
        <p>
          Esses dados não são enviados para nós. Você pode remover produtos e apagar as buscas na
          tela Favoritos (botão amarelo do controle). Desinstalar o app apaga tudo.
        </p>
      </section>

      <section>
        <h2>O que é enviado ao nosso servidor (avisos com o app fechado)</h2>
        <p>
          Para a TV mostrar mudanças de preço na vitrine do Smart Hub mesmo com o app fechado, o app
          envia ao nosso servidor a lista de produtos dos seus Favoritos (loja, nome, imagem e o preço
          que você viu) junto com um <strong>código anônimo da TV</strong>. Esse código é uma versão
          embaralhada (hash) do identificador do aparelho: não revela o identificador original, não
          identifica você e não é ligado a nenhum outro dado nosso. As buscas e as recomendações não
          são enviadas.
        </p>
        <p>
          Esses dados são usados só para conferir os preços uma vez por dia e montar a vitrine da sua
          TV. Não são vendidos, não são compartilhados com anunciantes e não são usados para
          publicidade. O servidor roda na Cloudflare, que atua como operadora dos dados.
        </p>
        <p>
          Você escolhe isso na primeira vez que abre o app e pode mudar quando quiser na tela
          Favoritos, em “Avisos com o app fechado”. Ao desligar, a lista é apagada do servidor na
          hora. Se a TV ficar 180 dias sem abrir o app, ela também é apagada automaticamente.
        </p>
      </section>

      <section>
        <h2>Catálogo, imagens e lojas</h2>
        <p>
          Para mostrar as ofertas, o app baixa o catálogo e as imagens do nosso site e dos servidores
          das lojas, como qualquer navegador; nessas conexões o endereço IP da TV chega aos
          servidores, mas não o guardamos associado a você. Os QR codes abrem o produto no seu
          celular: ao seguir para uma loja parceira, a loja e a rede de afiliados (Awin) aplicam as
          próprias políticas de privacidade e cookies, fora do nosso controle.
        </p>
      </section>

      <section>
        <h2>Base legal e seus direitos</h2>
        <p>
          O envio dos Favoritos ao servidor se baseia no seu consentimento (LGPD, Lei 13.709/2018),
          que pode ser retirado a qualquer momento pelo próprio app. Você também pode pedir
          confirmação, acesso ou exclusão dos dados pelo contato abaixo. A política geral do site está
          em <a href="/privacidade">Política de Privacidade</a>.
        </p>
      </section>

      <section>
        <h2>Contato</h2>
        <p>
          <a href="mailto:atendimento@blendibox.com.br">atendimento@blendibox.com.br</a>
        </p>
      </section>

      <hr />

      <header className="page__header" id="en" lang="en">
        <h1>Privacy in the Compare Ofertas TV app</h1>
        <p className="page__meta">Last updated: December 2026</p>
      </header>

      <div lang="en">
        <section>
          <h2>Summary</h2>
          <p>
            The app does not ask for sign-up, login, name or email. It does not access what you watch
            on TV, does not use the microphone and does not show personalized ads. Products you open
            are saved to Favorites so the TV can let you know when their price changes.
          </p>
        </section>

        <section>
          <h2>What stays on your TV only</h2>
          <ul>
            <li>The products you opened (Favorites) and their price when you saw them;</li>
            <li>Your most recent searches in the app;</li>
            <li>The “Recommended for you” row, computed on the TV itself from the two items above.</li>
          </ul>
          <p>
            This data is not sent to us. You can remove products and clear searches on the Favorites
            screen (yellow button on the remote). Uninstalling the app deletes everything.
          </p>
        </section>

        <section>
          <h2>What is sent to our server (alerts while the app is closed)</h2>
          <p>
            To show price changes in the Smart Hub preview even when the app is closed, the app sends
            our server the list of products in your Favorites (store, name, image and the price you
            saw) together with an <strong>anonymous TV code</strong>. This code is a one-way hash of
            the device identifier: it does not reveal the original identifier, does not identify you
            and is not linked to any other data we hold. Searches and recommendations are not sent.
          </p>
          <p>
            This data is used only to check prices once a day and build your TV’s preview. It is not
            sold, not shared with advertisers and not used for advertising. The server runs on
            Cloudflare, acting as a data processor.
          </p>
          <p>
            You choose this the first time you open the app and can change it at any time on the
            Favorites screen, under “Alerts while the app is closed”. Turning it off deletes the list
            from the server immediately. If the app is not opened on the TV for 180 days, the list is
            also deleted automatically.
          </p>
        </section>

        <section>
          <h2>Catalog, images and stores</h2>
          <p>
            To show offers, the app downloads the catalog and images from our website and from the
            stores’ servers, like any browser; these connections expose the TV’s IP address to those
            servers, but we do not store it linked to you. QR codes open the product on your phone:
            once you go to a partner store, the store and the affiliate network (Awin) apply their own
            privacy and cookie policies, outside our control.
          </p>
        </section>

        <section>
          <h2>Legal basis and your rights</h2>
          <p>
            Sending Favorites to the server is based on your consent (Brazilian General Data
            Protection Law, LGPD, Law 13.709/2018), which you can withdraw at any time in the app. You
            can also request confirmation, access or deletion of data through the contact below.
          </p>
        </section>

        <section>
          <h2>Contact</h2>
          <p>
            <a href="mailto:atendimento@blendibox.com.br">atendimento@blendibox.com.br</a>
          </p>
        </section>
      </div>
    </div>
  )
}
