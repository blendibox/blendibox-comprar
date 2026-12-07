// Reenvia pro YouTube um vídeo diário que saiu no Telegram mas não subiu no YouTube
// (normalmente YOUTUBE_REFRESH_TOKEN vencido). Baixa o MP4 do post público do canal
// (não precisa de token do bot) e sobe com o título da própria legenda.
// Não gera vídeo e não publica nada no Telegram nem no site.
//
// Entrada: VIDEOS_JSON = [{"post": 308, "description": "..."}]
//   post: número do vídeo em t.me/compareofertas; description é opcional.
//
// No GitHub: workflow "Recuperar vídeo no YouTube" (usa os secrets).
// Local: DRY_RUN=1 só baixa e mostra o que subiria.
//
// Rodar UMA vez por post: o token só tem o escopo de upload, então não dá pra
// consultar o canal e detectar vídeo repetido.
import { writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { refreshAccessToken } from './lib/youtube-auth-token.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const OUT_DIR = process.env.OUT_DIR || path.resolve(__dirname, '..', '.recovered-videos')
const CHANNEL = 'compareofertas'
const SITE = 'https://comprar.blendibox.com.br'
const CATEGORY_ID = '22'
const DRY_RUN = process.env.DRY_RUN === '1'
const PRIVACY_STATUS = process.env.YOUTUBE_PRIVACY_STATUS || 'private'

const CLIENT_ID = process.env.YOUTUBE_CLIENT_ID
const CLIENT_SECRET = process.env.YOUTUBE_CLIENT_SECRET
const REFRESH_TOKEN = process.env.YOUTUBE_REFRESH_TOKEN

function decodeEntities(text) {
  return String(text)
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

async function readPost(post) {
  const res = await fetch(`https://t.me/${CHANNEL}/${post}?embed=1&mode=tme`, { headers: { 'User-Agent': 'Mozilla/5.0' } })
  if (!res.ok) throw new Error(`post ${post}: página do Telegram respondeu HTTP ${res.status}`)
  const html = await res.text()
  const videoUrl = html.match(/<video[^>]+src="([^"]+\.mp4[^"]*)"/)?.[1]
  const caption = html.match(/class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/)?.[1]
  if (!videoUrl || !caption) throw new Error(`post ${post}: não achei o vídeo e a legenda (é um post de vídeo?)`)
  // primeira linha da legenda = "🎬 <título>", igual ao post-telegram-video.mjs
  const title = decodeEntities(caption.split(/<br\s*\/?>/)[0].replace(/<[^>]+>/g, ''))
    .replace(/^\s*🎬\s*/u, '')
    .trim()
  const date = title.match(/\d{2}\/\d{2}\/\d{4}/)?.[0]
  // trava: só sobe o vídeo diário (o canal também tem outros posts)
  if (!date || !title.includes('Quedas de Preço') || title.length > 100) {
    throw new Error(`post ${post}: legenda não parece de um vídeo diário: "${title}"`)
  }
  return { post, title, date, videoUrl: decodeEntities(videoUrl) }
}

async function download({ post, videoUrl }) {
  const res = await fetch(videoUrl)
  if (!res.ok) throw new Error(`post ${post}: falha baixando o vídeo: HTTP ${res.status}`)
  const buffer = Buffer.from(await res.arrayBuffer())
  if (buffer.length < 100_000 || buffer.toString('latin1', 4, 8) !== 'ftyp') {
    throw new Error(`post ${post}: o arquivo baixado não é um MP4 válido (${buffer.length} bytes)`)
  }
  await mkdir(OUT_DIR, { recursive: true })
  const file = path.join(OUT_DIR, `post-${post}.mp4`)
  await writeFile(file, buffer)
  return { buffer, file }
}

function defaultDescription(date) {
  return `🔥 Confira as maiores quedas de preço encontradas em ${date} pelo Compare Ofertas. Preços dessa data; podem ter mudado.

🔎 Compare preços: ${SITE}
🎁 Lista de presentes: ${SITE}/lista-de-presentes
🎟️ Cupons oficiais: ${SITE}/cupons

⚠️ Contém links de afiliado.

#ofertas #promocao #desconto #precobaixo`
}

async function uploadVideo({ accessToken, videoBuffer, title, description }) {
  const tags = (description.match(/#[\p{L}\p{N}-]+/gu) || []).map((t) => t.slice(1))
  const metadata = {
    snippet: { title, description, tags, categoryId: CATEGORY_ID },
    status: { privacyStatus: PRIVACY_STATUS, selfDeclaredMadeForKids: false },
  }
  const initRes = await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      'X-Upload-Content-Type': 'video/mp4',
      'X-Upload-Content-Length': String(videoBuffer.length),
    },
    body: JSON.stringify(metadata),
  })
  if (!initRes.ok) throw new Error(`Falha iniciando upload: ${initRes.status} ${await initRes.text()}`)
  const uploadUrl = initRes.headers.get('location')
  if (!uploadUrl) throw new Error('Resposta sem "location" header.')

  const putRes = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(videoBuffer.length) },
    body: videoBuffer,
  })
  if (!putRes.ok) throw new Error(`Falha enviando o vídeo: ${putRes.status} ${await putRes.text()}`)
  return putRes.json()
}

async function main() {
  const wanted = JSON.parse(process.env.VIDEOS_JSON || '[]')
  if (!Array.isArray(wanted) || !wanted.length || !wanted.every((v) => Number.isInteger(v.post))) {
    throw new Error('Defina VIDEOS_JSON, ex.: [{"post": 308}]')
  }

  // Lê e baixa TUDO antes de subir o primeiro: um post errado não deixa o canal pela metade.
  const ready = []
  for (const item of wanted) {
    const info = await readPost(item.post)
    const { buffer, file } = await download(info)
    const description = item.description || defaultDescription(info.date)
    console.log(`[post ${info.post}] "${info.title}" (${(buffer.length / 1024 / 1024).toFixed(1)} MB) -> ${file}`)
    ready.push({ ...info, buffer, description })
  }

  if (DRY_RUN) {
    console.log(`\nDRY_RUN: nada foi enviado. Subiriam ${ready.length} vídeo(s) como "${PRIVACY_STATUS}".`)
    return
  }
  if (!CLIENT_ID || !CLIENT_SECRET || !REFRESH_TOKEN) {
    throw new Error('Defina YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET e YOUTUBE_REFRESH_TOKEN.')
  }

  const accessToken = await refreshAccessToken({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, refreshToken: REFRESH_TOKEN })
  for (const video of ready) {
    const result = await uploadVideo({ accessToken, videoBuffer: video.buffer, title: video.title, description: video.description })
    console.log(`✅ [post ${video.post}] ${video.date}: https://youtu.be/${result.id} (${PRIVACY_STATUS})`)
  }
}

main().catch((err) => {
  console.error(err.message || err)
  process.exit(1)
})
