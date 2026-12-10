// Chave PÚBLICA das notificações no aparelho (Web Push/VAPID). Não é segredo:
// o navegador precisa dela pra se inscrever. A privada fica só no Worker
// (secret VAPID_PRIVATE_JWK). Gerada por scripts/generate-push-keys.mjs.
export const VAPID_PUBLIC_KEY = 'BDzEHdJzEmk4H_CIppe0w9EFp2G5kaWDTUXlV6ZI8QhKa6benBnuOjVYByvg4Umx6_Ntj1MvddYTMYqxN7z3r3M'
