const HOST_LOCAL = /^(localhost|\[.*\]|0\.0\.0\.0|127\..+)$/;

function problema(texto: string): string | null {
  // Caminho no próprio domínio do painel: um proxy reverso entrega /api à API.
  if (/^\/(?!\/)/.test(texto)) return texto.endsWith('/api/v1') ? null : 'precisa terminar em /api/v1, sem barra final';
  if (!URL.canParse(texto)) return 'não é uma URL nem um caminho';
  const url = new URL(texto);
  if (url.hostname.endsWith('.invalid')) return 'ainda tem o marcador da documentação';
  if (HOST_LOCAL.test(url.hostname)) return 'aponta para esta máquina';
  if (url.protocol !== 'https:') return 'precisa ser HTTPS';
  if (!url.pathname.endsWith('/api/v1') || url.search || url.hash) return 'precisa terminar em /api/v1, sem barra final';
  return null;
}

/**
 * Confere `VITE_API_URL` na build de produção (ver vite.config.ts), porque o valor fica gravado nos
 * arquivos gerados. Ausente só avisa: o painel usa /api/v1 no próprio domínio, o que é válido
 * quando o mesmo endereço serve o painel e a API.
 */
export function conferirEnderecoDaApi(valor: string | undefined): { erro?: string; aviso?: string } {
  const texto = valor?.trim();
  if (!texto) return { aviso: 'VITE_API_URL não definida: o painel vai chamar /api/v1 no próprio domínio. Ver docs/producao.md.' };
  const motivo = problema(texto);
  return motivo ? { erro: `VITE_API_URL ${motivo} (${texto}). Ver docs/producao.md.` } : {};
}
