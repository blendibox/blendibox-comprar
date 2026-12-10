export function PrivacyPage() {
  return (
    <div className="page legal-page">
      <header className="page__header">
        <h1>Política de Privacidade</h1>
        <p className="page__meta">Última atualização: julho de 2026</p>
      </header>

      <section>
        <h2>Quais dados coletamos</h2>
        <p>
          O Compare Ofertas não exige cadastro nem login. Coletamos dados pessoais apenas quando
          você se cadastra voluntariamente na nossa newsletter, através do seu e-mail. Também
          guardamos localmente no seu navegador (localStorage), sem enviar pra nós, os produtos que
          você seleciona no comparador e a lista "Acompanhando" (os produtos que
          você abriu nos últimos 30 dias, com o preço visto, pra lembrar deles aqui no site e avisar
          se baixarem) —
          esses dados não saem do seu dispositivo. Você pode apagar a lista "Acompanhando" a
          qualquer momento na página de Favoritos.
        </p>
      </section>

      <section>
        <h2>Analytics e comportamento de navegação</h2>
        <p>
          Usamos o Microsoft Clarity pra entender como as pessoas navegam pelo site — ele grava
          sessões de uso (cliques, rolagem, movimento do mouse) e gera mapas de calor, de forma
          agregada, pra identificar problemas de usabilidade. O Clarity roda em todas as páginas do
          site e é fornecido pela Microsoft, que trata esses dados conforme a própria política de
          privacidade dela. Também usamos o Google Analytics (Google tag/gtag.js), que coleta dados
          agregados de navegação (páginas visitadas, origem do acesso, dispositivo) pra entendermos o
          desempenho do site — o tratamento desses dados segue a política de privacidade do Google.
        </p>
      </section>

      <section>
        <h2>Como usamos seu e-mail</h2>
        <p>
          Se você se cadastrar na newsletter, usamos seu e-mail para enviar cupons e ofertas
          semanais, e eventualmente lembretes sobre produtos que você visitou no site. O
          processamento é feito pela Resend, nossa plataforma de envio de e-mails, que atua como
          operadora dos dados nos termos da LGPD (Lei 13.709/2018).
        </p>
      </section>

      <section>
        <h2>Base legal e consentimento</h2>
        <p>
          Tratamos seu e-mail com base no seu consentimento explícito, dado no momento do
          cadastro. Você pode retirar esse consentimento a qualquer momento, clicando no link de
          descadastro presente em todo e-mail que enviamos, ou solicitando a exclusão pelo contato
          abaixo.
        </p>
      </section>

      <section>
        <h2>Seus direitos</h2>
        <p>De acordo com a LGPD, você tem direito a:</p>
        <ul>
          <li>Confirmar se tratamos seus dados e acessá-los;</li>
          <li>Corrigir dados incompletos, inexatos ou desatualizados;</li>
          <li>Solicitar a exclusão dos seus dados;</li>
          <li>Revogar o consentimento a qualquer momento;</li>
          <li>Solicitar a portabilidade dos seus dados a outro fornecedor.</li>
        </ul>
      </section>

      <section>
        <h2>Cookies e links de afiliado</h2>
        <p>
          Ao clicar num produto e ir até a loja parceira, você sai do nosso site — a loja e a rede
          de afiliados (Awin) podem definir seus próprios cookies de rastreamento de venda,
          conforme as políticas de privacidade delas, fora do nosso controle.
        </p>
      </section>

      <section>
        <h2>Medição de anúncios (Pinterest)</h2>
        <p>
          Para medir e melhorar nossos anúncios no Pinterest, enviamos a ele, a partir do nosso
          servidor, eventos como: visita a uma página de produto (com nome, marca, categoria e
          preço do produto), categoria ou artigo, cadastro na newsletter, pedido de aviso de queda
          de preço, criação de lista de presentes e clique para uma loja parceira. Cada evento leva o endereço da página (sem parâmetros), o IP e o
          navegador usados na visita, um código aleatório e anônimo gerado no seu navegador e, se
          você chegou por um Pin, o identificador desse clique — nunca seu e-mail nem outros dados
          do cadastro. Esse código serve só para reconhecer que vários eventos vêm do mesmo
          navegador: ele não identifica você, fica guardado no armazenamento local do seu navegador
          por cerca de 13 meses (limpar os dados do site apaga) e só a versão embaralhada dele (um
          hash) é enviada ao Pinterest. O Pinterest trata esses dados conforme a política de
          privacidade dele. Se o seu navegador envia o sinal “Não rastrear” ou o Global Privacy
          Control, não enviamos esses eventos nem criamos esse código.
        </p>
      </section>

      <section>
        <h2>Avisos no aparelho (notificações)</h2>
        <p>
          Se você tocar em "Avisar neste aparelho" e permitir as notificações no navegador, passamos a lembrar dos
          produtos da sua lista "Acompanhando" mesmo com o site fechado (1 hora, 1, 2, 7, 15 e 30 dias depois da visita,
          e na hora se o preço baixar). Pra isso guardamos no nosso servidor (Cloudflare): o endereço técnico de
          notificação que o seu navegador gera (não identifica você, não tem nome nem e-mail) e a lista dos produtos que
          você abriu, com o preço visto e a data da visita. A base legal é o seu consentimento.
        </p>
        <p>
          Você desliga quando quiser em Favoritos → "Desligar", ou bloqueando as notificações do site no navegador; ao
          desligar, apagamos o aparelho e a lista. Produtos saem sozinhos depois de 30 dias da visita, quando você vai à
          loja ou quando remove da lista.
        </p>
      </section>

      <section>
        <h2>App para Smart TV</h2>
        <p>
          O app Compare Ofertas para TV tem uma política própria, com versão em inglês:{' '}
          <a href="/privacidade-tv">Privacidade no app de TV</a>.
        </p>
      </section>

      <section>
        <h2>Contato</h2>
        <p>
          Para dúvidas sobre seus dados ou para solicitar a exclusão do seu cadastro, entre em
          contato pelo e-mail{' '}
          <a href="mailto:atendimento@blendibox.com.br">atendimento@blendibox.com.br</a>.
        </p>
      </section>
    </div>
  )
}
