import type { Avaliacao, CorrigirAvaliacao, PoseFotoAvaliacao, RevisaoAvaliacao, SalvarAvaliacao } from '@academia/contracts';

import type { Buscar } from './autorizado';
import { criarChamada } from './chamada';

/** O que o personal faz com as avaliações de um vínculo. */
export interface ApiDeAvaliacoes {
  listar(vinculoId: string): Promise<Avaliacao[]>;
  historico(vinculoId: string, id: string): Promise<RevisaoAvaliacao[]>;
  salvar(vinculoId: string, id: string, dados: SalvarAvaliacao): Promise<Avaliacao>;
  /** Com `versaoDoRascunho`, só publica se o rascunho ainda estiver nela. */
  publicar(vinculoId: string, id: string, versaoDoRascunho?: number): Promise<Avaliacao>;
  corrigir(vinculoId: string, id: string, dados: CorrigirAvaliacao): Promise<Avaliacao>;
  anexarFoto(vinculoId: string, id: string, foto: Blob, pose?: PoseFotoAvaliacao): Promise<{ id: string }>;
  abrirFoto(vinculoId: string, id: string, fotoId: string): Promise<Blob>;
}

// Com prazo: a tela não deixa sair enquanto um pedido está sem resposta.
const PRAZO_MS = 30_000;
const PRAZO_DA_FOTO_MS = 120_000;

const CODIGOS_DE_TRANSFERENCIA = ['ANEXO_EM_CURSO_NA_CONTA', 'ANEXOS_OCUPADOS'];

/**
 * Limite de pedidos (429) e de transferências (429 ou 503 com código) viram um 429 com texto em
 * português e a espera do `Retry-After`; assim não se confundem com "sem resposta".
 */
function comRecusasExplicadas(buscar: Buscar, limite = ''): Buscar {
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

/** `buscar` já deve mandar o token: nada de token no endereço. */
export function criarApiDeAvaliacoes(baseUrl: string, buscar: Buscar): ApiDeAvaliacoes {
  const raiz = baseUrl.replace(/\/+$/, '');
  const { json } = criarChamada(raiz, comRecusasExplicadas(buscar));
  const envio = criarChamada(raiz, comRecusasExplicadas(buscar, ' (o limite é de 20 fotos enviadas por minuto)'));
  const baixa = criarChamada(raiz, comRecusasExplicadas(buscar, ' (o limite é de 60 fotos abertas por minuto)'));
  const ler = <T>(caminho: string) => json<T>(caminho, { signal: AbortSignal.timeout(PRAZO_MS) });
  const id = encodeURIComponent;
  const base = (vinculoId: string) => `/avaliacoes/vinculos/${id(vinculoId)}`;
  const enviar = (method: 'POST' | 'PUT', corpo?: unknown): RequestInit => ({
    method,
    ...(corpo === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) }),
    signal: AbortSignal.timeout(PRAZO_MS),
  });

  // O servidor aceita uma transferência de arquivo por conta de cada vez: fotos vão em fila.
  let fila: Promise<unknown> = Promise.resolve();
  function naFila<T>(tarefa: () => Promise<T>): Promise<T> {
    const vez = fila.then(tarefa);
    fila = vez.catch(() => {});
    return vez;
  }

  return {
    listar: (vinculoId) => ler(`${base(vinculoId)}/consulta/personal`),
    historico: (vinculoId, avaliacaoId) => ler(`${base(vinculoId)}/consulta/personal/${id(avaliacaoId)}/historico`),
    salvar: (vinculoId, avaliacaoId, dados) => json(`${base(vinculoId)}/${id(avaliacaoId)}`, enviar('PUT', dados)),
    publicar: (vinculoId, avaliacaoId, versao) => json(
      `${base(vinculoId)}/${id(avaliacaoId)}/publicar${versao === undefined ? '' : `?versaoDoRascunho=${versao}`}`, enviar('POST')),
    corrigir: (vinculoId, avaliacaoId, dados) => json(`${base(vinculoId)}/${id(avaliacaoId)}/corrigir`, enviar('POST', dados)),
    anexarFoto: (vinculoId, avaliacaoId, foto, pose) => naFila(() => {
      const corpo = new FormData();
      // A pose vai antes do arquivo: o servidor lê os campos na ordem em que chegam.
      if (pose) corpo.append('pose', pose);
      corpo.append('foto', foto, 'foto-avaliacao.jpg');
      return envio.json(`${base(vinculoId)}/${id(avaliacaoId)}/fotos`, {
        method: 'POST', body: corpo, signal: AbortSignal.timeout(PRAZO_DA_FOTO_MS),
      });
    }),
    abrirFoto: (vinculoId, avaliacaoId, fotoId) => naFila(async () =>
      (await baixa.chamar(`${base(vinculoId)}/consulta/personal/${id(avaliacaoId)}/fotos/${id(fotoId)}`,
        { signal: AbortSignal.timeout(PRAZO_DA_FOTO_MS) })).blob()),
  };
}
