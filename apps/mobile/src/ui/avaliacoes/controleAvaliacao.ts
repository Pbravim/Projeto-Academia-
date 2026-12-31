import type { Avaliacao } from '@academia/contracts';
import type { MutableRefObject } from 'react';

import { AvaliacoesApiError, type AvaliacoesClient } from '../../infrastructure/avaliacoes/AvaliacoesApi';
import { vinculoEmConsulta } from '../../infrastructure/vinculos-acompanhamento/recusaVinculoEmConsulta';

export type EstadoEdicao = 'pronto' | 'salvando' | 'salvo' | 'erroSalvar' | 'erroCorrigir' | 'erroConflitoCorrigir'
  | 'erroRecarregarConflito' | 'erroRecarregarRascunho' | 'erroRascunhoResalvo' | 'anexando' | 'erroFoto' | 'publicando' | 'erroPublicar' | 'erroVinculoEmConsulta';

/** O que o formulário compartilha com os fluxos de foto e de correção: o mesmo registro e a mesma trava. */
export interface ControleAvaliacao {
  api: AvaliacoesClient;
  vinculoId: string;
  id: string;
  emCurso: MutableRefObject<boolean>;
  setEstado: (estado: EstadoEdicao) => void;
  onPublicar: (atualizada: Avaliacao) => void;
}

export function ehConflito(erro: unknown) {
  return erro instanceof AvaliacoesApiError && erro.status === 409;
}

/**
 * O servidor recusou a escrita porque o vínculo entrou em Modo de consulta (a lista de vínculos do app estava
 * desatualizada): a tela passa a dizer esse motivo e a função devolve `true`.
 */
export function recusadaPeloVinculo(controle: Pick<ControleAvaliacao, 'setEstado'>, erro: unknown) {
  if (!vinculoEmConsulta(erro)) return false;
  controle.setEstado('erroVinculoEmConsulta');
  return true;
}

export async function buscarAvaliacao({ api, vinculoId, id }: ControleAvaliacao) {
  return (await api.listar(vinculoId, 'personal')).find((item) => item.id === id);
}

/**
 * Quando uma ação falha, a avaliação pode já ter sido publicada no servidor.
 * Nesse caso ela é entregue como publicada e a função devolve `true`.
 */
export async function entregarSeJaPublicada(controle: ControleAvaliacao) {
  try {
    const atualizada = await buscarAvaliacao(controle);
    if (atualizada?.publicadaEm) {
      controle.onPublicar(atualizada);
      return true;
    }
  } catch { /* Mantém a ação de tentar novamente se a avaliação não puder ser recarregada. */ }
  return false;
}
