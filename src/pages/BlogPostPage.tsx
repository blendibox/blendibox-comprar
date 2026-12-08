import { Fragment, type ReactNode } from 'react'
import { useParams } from 'react-router-dom'
import { Link } from '../components/Link'
import { CalendarDays, Clock, Gift } from '../components/Icon'
import { getBlogPost, getRelatedPosts } from '../data/blog'
import { getQuiz } from '../data/quizzes'
import { ShareBar } from '../components/ShareBar'
import { BlogOffersBlock } from '../components/BlogOffersBlock'
import { QuizPodeNaoPode } from '../components/QuizPodeNaoPode'
import { QuizVerdadeiroFalso } from '../components/QuizVerdadeiroFalso'
import { formatSimpleDateBr } from '../lib/date'
import { readingMinutes } from '../lib/readingTime'
import { SITE_URL } from '../config/site'
import { usePinterestEvent } from '../hooks/usePinterestEvent'
import type { BlogContentBlock } from '../types/blog'

// Suporte a link dentro do texto: [rótulo](/caminho) vira link interno da
// SPA; [rótulo](https://...) vira link externo de verdade — sem isso, um
// href absoluto passado pro <Link> do react-router não navega pra fora do
// site. Deixa o artigo referenciar tanto páginas internas (categoria, loja)
// quanto sites de terceiros sem precisar de um tipo de bloco à parte.
const INLINE_LINK = /\[([^\]]+)\]\(([^)]+)\)/g

// Fontes editoriais citadas no texto (Pantone etc.): NÃO são links de afiliado
// nem pagos, então não levam rel="sponsored" (o padrão pra qualquer outro link
// externo aqui, que na prática é sempre afiliado).
// yesstyle.com entra aqui só pelos links DIRETOS (ex.: aviso da central de ajuda);
// o link de afiliado passa por awin1.com, que continua "sponsored". Reclame Aqui,
// Trustpilot e gov.br são fontes citadas no artigo da YesStyle.
const EDITORIAL_HOSTS = new Set([
  'pantone.com.br',
  'www.pantone.com.br',
  'pantone.com',
  'www.pantone.com',
  'colorcombinations.org',
  'colorindicator.com',
  'yesstyle.com',
  'www.yesstyle.com',
  'www.reclameaqui.com.br',
  'www.trustpilot.com',
  'www.gov.br',
  // fontes do guia do GTA VI
  'support.rockstargames.com',
  'www.playstation.com',
  'tecnoblog.net',
  // fontes do artigo da Relaxmedic (o link de afiliado passa por awin1.com)
  'relaxmedic.com.br',
  'www.gruporelaxmedic.com.br',
  // fontes oficiais do artigo de promoções e CDC
  'www.planalto.gov.br',
  'www.consumidor.gov.br',
])

function isEditorialLink(href: string): boolean {
  try {
    return EDITORIAL_HOSTS.has(new URL(href).hostname)
  } catch {
    return false
  }
}

// **negrito** dentro do texto; os links de cada trecho seguem pela regra de
// renderLinks.
const INLINE_BOLD = /\*\*(.+?)\*\*/g

function renderInline(text: string): ReactNode {
  const segments = text.split(INLINE_BOLD)
  if (segments.length === 1) return renderLinks(text)
  // split com grupo de captura: índices ímpares são os trechos em negrito
  return segments.map((segment, i) =>
    i % 2 ? <strong key={i}>{renderLinks(segment)}</strong> : <Fragment key={i}>{renderLinks(segment)}</Fragment>,
  )
}

function renderLinks(text: string): ReactNode {
  const parts: ReactNode[] = []
  let lastIndex = 0
  let match: RegExpExecArray | null
  let key = 0
  let hasLink = false
  INLINE_LINK.lastIndex = 0
  while ((match = INLINE_LINK.exec(text))) {
    hasLink = true
    if (match.index > lastIndex) parts.push(text.slice(lastIndex, match.index))
    const [, label, href] = match
    parts.push(
      /^https?:\/\//.test(href) ? (
        // sponsored (não só noopener/noreferrer): todo link externo em
        // artigo do blog aqui é link de afiliado — é o rel correto pra isso,
        // recomendado pelo próprio Google.
        <a key={key++} href={href} target="_blank" rel={isEditorialLink(href) ? 'noopener noreferrer' : 'sponsored noopener noreferrer'}>
          {label}
        </a>
      ) : (
        <Link key={key++} to={href}>
          {label}
        </Link>
      ),
    )
    lastIndex = match.index + match[0].length
  }
  if (lastIndex < text.length) parts.push(text.slice(lastIndex))
  // `hasLink` (e não parts.length): uma célula/linha que é SÓ um link também tem
  // 1 parte e antes devolvia o texto cru com os colchetes.
  return hasLink ? parts : text
}

function Block({ block, url }: { block: BlogContentBlock; url: string }) {
  switch (block.type) {
    case 'h2':
      return <h2>{block.text}</h2>
    case 'h3':
      return <h3>{block.text}</h3>
    case 'p':
      return <p>{renderInline(block.text)}</p>
    case 'ul':
      return (
        <ul>
          {block.items.map((item) => (
            <li key={item}>{renderInline(item)}</li>
          ))}
        </ul>
      )
    case 'ol':
      return (
        <ol>
          {block.items.map((item) => (
            <li key={item}>{renderInline(item)}</li>
          ))}
        </ol>
      )
    case 'quote':
      return <blockquote>{renderInline(block.text)}</blockquote>
    case 'table':
      return (
        <div className="blog-post__table-wrap">
          <table>
            <thead>
              <tr>
                {block.headers.map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, i) => (
                <tr key={i}>
                  {row.map((cell, j) => (
                    <td key={j}>{renderInline(cell)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
    case 'banner':
      return (
        <a
          className="blog-post__banner"
          href={block.href}
          target="_blank"
          rel="sponsored noopener noreferrer"
        >
          <img src={block.imgSrc} alt={block.alt} loading="lazy" />
        </a>
      )
    case 'product-showcase':
      return (
        <div className="blog-post__showcase">
          {block.items.map((item) => (
            <Link key={item.href} to={item.href} className="blog-post__showcase-card">
              {/* width/height fixos + aspect-ratio no CSS: a foto reserva o espaço antes de carregar (sem CLS) */}
              <img src={item.imgSrc} alt={item.alt} width={640} height={640} loading="lazy" decoding="async" />
              <span className="blog-post__showcase-name">{item.name}</span>
              <span className="blog-post__showcase-color">{item.color}</span>
              <span className="blog-post__showcase-cta">Ver esta cor →</span>
            </Link>
          ))}
        </div>
      )
    case 'swatch':
      return (
        <figure className="blog-post__swatch">
          <div style={{ background: block.hex }} aria-hidden="true" />
          <figcaption>
            <strong>{block.name}</strong>
            <span>{block.code}</span>
            <small>{block.note}</small>
          </figcaption>
        </figure>
      )
    case 'palette':
      return (
        <ul className="blog-post__palette" aria-label={block.label}>
          {block.colors.map((color) => (
            <li key={color.code} className={color.highlight ? 'blog-post__palette-main' : undefined}>
              <div style={{ background: color.gradient ?? color.hex }} aria-hidden="true" />
              <strong>{color.name}</strong>
              <span>{color.code}</span>
              <span>{color.hex ?? 'metálico'}</span>
            </li>
          ))}
        </ul>
      )
    case 'offers': {
      const path = new URL(url).pathname
      return <BlogOffersBlock key={path + block.listId} path={path} listId={block.listId} searchHref={block.searchHref} searchLabel={block.searchLabel} />
    }
    case 'quiz':
      return <QuizPodeNaoPode title={block.title} questions={block.questions} />
    case 'quiz-premium': {
      const quiz = getQuiz(block.quizSlug)
      if (!quiz) return null
      return (
        <QuizVerdadeiroFalso
          eyebrow={quiz.eyebrow}
          title={quiz.title}
          subtitle={quiz.subtitle}
          qualityBadge={quiz.qualityBadge}
          icon={quiz.icon}
          footnote={quiz.footnote}
          questions={quiz.questions}
          url={url}
        />
      )
    }
  }
}

export function BlogPostPage() {
  const { slug } = useParams<{ slug: string }>()
  const post = slug ? getBlogPost(slug) : undefined
  usePinterestEvent('page_visit', post ? `/blog/${post.slug}/` : null, { contentName: post?.title, contentCategory: 'blog' })

  if (!post) {
    return (
      <div className="page blog-page">
        <p className="status status--error">Artigo não encontrado.</p>
        <Link to="/blog/">← Voltar pro blog</Link>
      </div>
    )
  }

  const url = `${SITE_URL}/blog/${post.slug}/`
  const related = getRelatedPosts(post)

  return (
    <article className="page blog-post">
      <nav className="blog-post__breadcrumb" aria-label="Breadcrumb">
        <Link to="/">Início</Link> <span aria-hidden="true">›</span> <Link to="/blog/">Blog</Link>{' '}
        <span aria-hidden="true">›</span> <span aria-current="page">{post.title}</span>
      </nav>
      <header className="blog-post__header">
        <p className="blog-post__date">
          <span>
            <CalendarDays size={13} aria-hidden="true" /> {formatSimpleDateBr(post.publishedAt)}
            {post.updatedAt && post.updatedAt !== post.publishedAt ? ` · Atualizado em ${formatSimpleDateBr(post.updatedAt)}` : ''}
          </span>
          <span>
            <Clock size={13} aria-hidden="true" /> {readingMinutes(post)} min de leitura
          </span>
        </p>
        <h1>{post.title}</h1>
      </header>

      <ShareBar url={url} title={post.title} />

      <div className="blog-post__body">
        {post.blocks.map((block, i) => (
          <Block key={i} block={block} url={url} />
        ))}
      </div>

      {post.faq && post.faq.length > 0 && (
        <section className="blog-post__faq">
          <h2>Perguntas frequentes</h2>
          <div className="faq-list">
            {post.faq.map((item) => (
              <div key={item.q} className="faq-item">
                <h3>{item.q}</h3>
                <p>{item.a}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="blog-post__cta">
        <Gift size={20} aria-hidden="true" />
        <div>
          <strong>Pronto pra montar a sua lista?</strong>
          <p>Grátis, sem cadastro, com produtos de qualquer loja parceira.</p>
        </div>
        <Link to="/listas/nova" className="registry-landing__button">
          Criar minha lista grátis →
        </Link>
      </section>

      <ShareBar url={url} title={post.title} />

      {related.length > 0 && (
        <section className="blog-post__related">
          <h2>Leia também</h2>
          <div className="blog-list blog-list--compact">
            {related.map((r) => (
              <Link key={r.slug} to={`/blog/${r.slug}`} className="blog-card blog-card--compact">
                <div className="blog-card__body">
                  <h3>{r.title}</h3>
                  <p>{r.excerpt}</p>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}
    </article>
  )
}
