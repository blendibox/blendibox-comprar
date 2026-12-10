// Gera o par de chaves VAPID das notificações no aparelho (Web Push).
//
// - A pública (não é segredo) vai em src/config/push.ts e no wrangler.toml.
// - A privada vai SÓ pro arquivo local worker/.push-private-key.json (fora do
//   git, ver .gitignore); daí o dono cadastra no Worker com:
//     cd worker
//     Get-Content .push-private-key.json -Raw | npx wrangler secret put VAPID_PRIVATE_JWK
//   e pode apagar o arquivo depois.
//
// Trocar as chaves invalida todas as inscrições existentes; por isso o script
// se recusa a rodar de novo se já houver chave (use --force de propósito).
// Uso: node scripts/generate-push-keys.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { base64UrlEncode } from '../worker/web-push.js'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const privateFile = path.join(root, 'worker', '.push-private-key.json')
const configFile = path.join(root, 'src', 'config', 'push.ts')
const wranglerFile = path.join(root, 'worker', 'wrangler.toml')

const already = fs.existsSync(configFile) && /VAPID_PUBLIC_KEY = '[A-Za-z0-9_-]{80,}'/.test(fs.readFileSync(configFile, 'utf8'))
if (already && !process.argv.includes('--force')) {
  console.error('Já existe chave em src/config/push.ts. Trocar derruba todas as inscrições; use --force se for isso mesmo.')
  process.exit(1)
}

const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
const publicKey = base64UrlEncode(await crypto.subtle.exportKey('raw', pair.publicKey))
const privateJwk = await crypto.subtle.exportKey('jwk', pair.privateKey)

fs.writeFileSync(privateFile, JSON.stringify(privateJwk))

fs.writeFileSync(
  configFile,
  `// Chave PÚBLICA das notificações no aparelho (Web Push/VAPID). Não é segredo:
// o navegador precisa dela pra se inscrever. A privada fica só no Worker
// (secret VAPID_PRIVATE_JWK). Gerada por scripts/generate-push-keys.mjs.
export const VAPID_PUBLIC_KEY = '${publicKey}'
`
)

let toml = fs.readFileSync(wranglerFile, 'utf8')
const line = `VAPID_PUBLIC_KEY = "${publicKey}"`
toml = /^VAPID_PUBLIC_KEY = ".*"$/m.test(toml)
  ? toml.replace(/^VAPID_PUBLIC_KEY = ".*"$/m, line)
  : toml.replace(/^\[vars\]\r?\n/m, (m) => `${m}# Chave pública das notificações no aparelho (ver scripts/generate-push-keys.mjs).\n${line}\n`)
fs.writeFileSync(wranglerFile, toml)

console.log('Chave pública:', publicKey)
console.log('Gravada em src/config/push.ts e worker/wrangler.toml.')
console.log('Chave privada gravada em worker/.push-private-key.json (fora do git). Para cadastrar no Worker:')
console.log('  cd worker')
console.log('  Get-Content .push-private-key.json -Raw | npx wrangler secret put VAPID_PRIVATE_JWK')
