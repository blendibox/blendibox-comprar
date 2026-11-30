import { useEffect, useState } from 'react'
import { proxyOriginUrl } from '../lib/images'

// Quais destas fotos NÃO abrem no navegador do visitante. Usado nas fotos
// adicionais da galeria, que vêm direto do site da loja e podem ser recusadas
// dentro da nossa página mesmo abrindo quando o endereço é acessado direto (caso
// real: Cloudflare da Gigantec, 29/11/2026). Quem decide é o próprio navegador,
// então a foto volta sozinha quando a loja liberar.
//
// Testa num Image() solto, fora da página: assim o plano B global da proxy (ver
// installProxyImageFallback) não interfere; pra URL da proxy, a original é tentada
// aqui antes de desistir. Começa vazio, igual no HTML pré-renderizado (sem
// descompasso de hidratação).
export function useBrokenPhotos(urls: string[]): ReadonlySet<string> {
  const [broken, setBroken] = useState<ReadonlySet<string>>(() => new Set<string>())
  const key = urls.join('\n')

  useEffect(() => {
    let active = true
    const markBroken = (url: string) => {
      if (active) setBroken((previous) => new Set(previous).add(url))
    }
    for (const url of key ? key.split('\n') : []) {
      const image = new Image()
      image.onerror = () => {
        const origin = proxyOriginUrl(url)
        if (!origin) return markBroken(url)
        const retry = new Image()
        retry.onerror = () => markBroken(url)
        retry.src = origin
      }
      image.src = url
    }
    return () => {
      active = false
    }
  }, [key])

  return broken
}
