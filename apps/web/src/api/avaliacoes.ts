import type { Avaliacao, CorrigirAvaliacao, PoseFotoAvaliacao, RevisaoAvaliacao, SalvarAvaliacao } from '@academia/contracts';

import type { Buscar } from './autorizado';
import { criarChamada } from './chamada';

/** O que o personal faz com as avaliações de um vínculo. */
export interface ApiDeAvaliacoes {
  listar(vinculoId: string): Promise<Avaliacao[]>;
  historico(vinculoId: string, id: string): Promise<RevisaoAvaliacao[]>;
  salvar(vinculoId: string, id: string, dados: SalvarAvaliacao): Promise<Avaliacao>;
  publicar(vinculoId: string, id: string): Promise<Avaliacao>;
  corrigir(vinculoId: string, id: string, dados: CorrigirAvaliacao): Promise<Avaliacao>;
  anexarFoto(vinculoId: string, id: string, foto: Blob, pose?: PoseFotoAvaliacao): Promise<{ id: string }>;
  abrirFoto(vinculoId: string, id: string, fotoId: string): Promise<Blob>;
}

// Com prazo: a tela não deixa sair enquanto um pedido está sem resposta.
const PRAZO_MS = 30_000;
const PRAZO_DA_FOTO_MS = 120_000;

/** `buscar` já deve mandar o token: nada de token no endereço. */
export function criarApiDeAvaliacoes(baseUrl: string, buscar: Buscar): ApiDeAvaliacoes {
  const { chamar, json } = criarChamada(baseUrl.replace(/\/+$/, ''), buscar);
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
    listar: (vinculoId) => json(`${base(vinculoId)}/consulta/personal`),
    historico: (vinculoId, avaliacaoId) => json(`${base(vinculoId)}/consulta/personal/${id(avaliacaoId)}/historico`),
    salvar: (vinculoId, avaliacaoId, dados) => json(`${base(vinculoId)}/${id(avaliacaoId)}`, enviar('PUT', dados)),
    publicar: (vinculoId, avaliacaoId) => json(`${base(vinculoId)}/${id(avaliacaoId)}/publicar`, enviar('POST')),
    corrigir: (vinculoId, avaliacaoId, dados) => json(`${base(vinculoId)}/${id(avaliacaoId)}/corrigir`, enviar('POST', dados)),
    anexarFoto: (vinculoId, avaliacaoId, foto, pose) => naFila(() => {
      const corpo = new FormData();
      // A pose vai antes do arquivo: o servidor lê os campos na ordem em que chegam.
      if (pose) corpo.append('pose', pose);
      corpo.append('foto', foto, 'foto-avaliacao.jpg');
      return json(`${base(vinculoId)}/${id(avaliacaoId)}/fotos`, {
        method: 'POST', body: corpo, signal: AbortSignal.timeout(PRAZO_DA_FOTO_MS),
      });
    }),
    abrirFoto: (vinculoId, avaliacaoId, fotoId) => naFila(async () =>
      (await chamar(`${base(vinculoId)}/consulta/personal/${id(avaliacaoId)}/fotos/${id(fotoId)}`,
        { signal: AbortSignal.timeout(PRAZO_DA_FOTO_MS) })).blob()),
  };
}
