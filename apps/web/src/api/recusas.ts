import type { Buscar } from './autorizado';

const CODIGOS_DE_TRANSFERENCIA = ['ANEXO_EM_CURSO_NA_CONTA', 'ANEXOS_OCUPADOS'];

/**
 * Limite de pedidos (429) e de transferências (429 ou 503 com código) viram um 429 com texto em
 * português e a espera do `Retry-After`; assim não se confundem com "sem resposta".
 */
export function comRecusasExplicadas(buscar: Buscar, limite = ''): Buscar {
  return async (url, init) => {
    const resposta = await buscar(url, init);
    if (resposta.status !== 429 && resposta.status !== 503) return resposta;
    const corpo = (await resposta.clone().json().catch(() => null)) as { code?: string; message?: string } | null;
    const transferencia = CODIGOS_DE_TRANSFERENCIA.includes(corpo?.code ?? '');
    if (resposta.status === 503 && !transferencia) return resposta;
    const segundos = Number(resposta.headers.get('Retry-After'));
    const espera = segundos > 0 ? `${segundos} segundos` : 'um minuto';
    const motivo = transferencia && corpo?.message ? corpo.message : `Muitos pedidos em pouco tempo${limite}.`;
    return new Response(JSON.stringify({ message: `${motivo} Aguarde ${espera} e tente de novo.` }), { status: 429 });
  };
}
