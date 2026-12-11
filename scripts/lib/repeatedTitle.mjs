// Feed que cola o nome antigo depois do nome atual (ligado por loja em
// merchants.config.json, "cutRepeatedTitle"). Primeiro caso: Euro Relógios,
// em ~1/4 do catálogo:
//   "Relógio Euro Feminino Fashion Fit Glam Preto - EUJHS43AAC/4P - Relógio Euro Feminino Ff Glam Preto - EUJHS43AAC/4P"
//   -> "Relógio Euro Feminino Fashion Fit Glam Preto - EUJHS43AAC/4P"
// Corta depois da PRIMEIRA vez que o código do modelo (trecho sem espaço e com
// número, entre " - ") aparece, se ele se repetir mais adiante. Título sem
// repetição volta intacto.
export function cutRepeatedTitle(name) {
  const text = String(name ?? '')
  const parts = text.split(' - ')
  for (let i = 1; i < parts.length - 1; i++) {
    const code = parts[i].trim()
    if (!code || /\s/.test(code) || !/\d/.test(code)) continue
    if (parts.slice(i + 1).some((part) => part.trim() === code)) return parts.slice(0, i + 1).join(' - ').trim()
  }
  return text
}
