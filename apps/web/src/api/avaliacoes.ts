import type { Avaliacao, CorrigirAvaliacao, PoseFotoAvaliacao, RevisaoAvaliacao, SalvarAvaliacao } from '@academia/contracts';

import type { Buscar } from './autorizado';
import { criarChamada } from './chamada';
import { qualquerSinal } from './sinais';
import { comRecusasExplicadas } from './recusas';

/** O que o personal faz com as avaliações de um vínculo. */
export interface ApiDeAvaliacoes {
  listar(vinculoId: string): Promise<Avaliacao[]>;
  historico(vinculoId: string, id: string): Promise<RevisaoAvaliacao[]>;
  salvar(vinculoId: string, id: string, dados: SalvarAvaliacao): Promise<Avaliacao>;
  /** Com `versaoDoRascunho`, só publica se o rascunho ainda estiver nela. */
  publicar(vinculoId: string, id: string, versaoDoRascunho?: number): Promise<Avaliacao>;
  corrigir(vinculoId: string, id: string, dados: CorrigirAvaliacao): Promise<Avaliacao>;
  anexarFoto(vinculoId: string, id: string, foto: Blob, pose?: PoseFotoAvaliacao): Promise<{ id: string }>;
  /** `desnecessaria`: foto fechada antes da vez dela na fila não é baixada. */
  abrirFoto(vinculoId: string, id: string, fotoId: string, desnecessaria?: AbortSignal): Promise<Blob>;
  /** Foto que o aluno concedeu a este vínculo. */
  abrirFotoCompartilhada(vinculoId: string, fotoId: string, desnecessaria?: AbortSignal): Promise<Blob>;
}

// Com prazo: a tela não deixa sair enquanto um pedido está sem resposta.
const PRAZO_MS = 30_000;
const PRAZO_DA_FOTO_MS = 120_000;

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

  // Uma fila só para as fotos próprias e as compartilhadas: o limite é por conta.
  const baixar = (caminho: string, desnecessaria?: AbortSignal) => naFila(async () => {
    if (desnecessaria?.aborted) throw new DOMException('Foto fechada antes da vez.', 'AbortError');
    const prazo = AbortSignal.timeout(PRAZO_DA_FOTO_MS);
    // Fechar a foto ou trocar de aluno interrompe também o que já está descendo.
    const signal = desnecessaria ? qualquerSinal([desnecessaria, prazo]) : prazo;
    return (await baixa.chamar(caminho, { signal })).blob();
  });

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
    abrirFoto: (vinculoId, avaliacaoId, fotoId, desnecessaria) =>
      baixar(`${base(vinculoId)}/consulta/personal/${id(avaliacaoId)}/fotos/${id(fotoId)}`, desnecessaria),
    abrirFotoCompartilhada: (vinculoId, fotoId, desnecessaria) =>
      baixar(`/vinculos-acompanhamento/personal/${id(vinculoId)}/compartilhamentos/itens/fotos/${id(fotoId)}`, desnecessaria),
  };
}
