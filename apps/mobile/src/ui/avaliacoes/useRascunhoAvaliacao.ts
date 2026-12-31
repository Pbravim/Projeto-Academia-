import type { Avaliacao, SalvarAvaliacao } from '@academia/contracts';
import { useRef } from 'react';

import { AvaliacoesApiError } from '../../infrastructure/avaliacoes/AvaliacoesApi';
import { vinculoEmConsulta } from '../../infrastructure/vinculos-acompanhamento/recusaVinculoEmConsulta';

import { assinatura } from './avaliacaoFormulario';
import { buscarAvaliacao, type ControleAvaliacao, ehConflito } from './controleAvaliacao';

/** `servidor`: o rascunho mudou em outro aparelho e esta é a versão de lá; nada foi gravado por cima. */
export type Gravacao = { salva: Avaliacao } | { servidor: Avaliacao } | { semRecarga: true };
export type Publicacao = { publicada: Avaliacao } | { servidor: Avaliacao } | { semRecarga: true } | { resalvo: true };

/**
 * O pedido pode ter sido gravado: não houve resposta, ou ela não diz que nada foi gravado (408 e 5xx).
 * 503 fica de fora: a API só o usa antes de processar, e o reenvio direto é o esperado. Janela que sobra:
 * um 503 de um intermediário depois de a API já ter gravado.
 */
const podeTerGravado = (erro: unknown) => !(erro instanceof AvaliacoesApiError)
  || erro.status === 408 || (erro.status >= 500 && erro.status !== 503);

/**
 * A versão do rascunho de que esta tela partiu. Ela vai em cada gravação e na publicação, e a API
 * recusa (409) se o rascunho já mudou. Servidor que não manda a versão não a recebe de volta.
 * Parecido com o painel (`apps/web/src/telas/avaliacoes/edicao.ts`), com uma diferença: o painel confere o
 * servidor antes de repetir qualquer primeira gravação que falhou; aqui, um 503 é repetido direto.
 */
export function useRascunhoAvaliacao(controle: ControleAvaliacao, avaliacao?: Avaliacao) {
  /** A avaliação como o servidor a devolveu por último. */
  const registro = useRef(avaliacao);
  /** O último conteúdo mandado para salvar: se a resposta se perdeu, achá-lo no servidor não é conflito. */
  const tentado = useRef<string | null>(null);
  const talvezGravado = useRef(false);

  const buscar = () => buscarAvaliacao(controle).catch(() => undefined);

  async function gravar(dados: SalvarAvaliacao, repetindo = false): Promise<Gravacao> {
    const conhecidos = [registro.current && assinatura(registro.current), tentado.current, assinatura(dados)];
    const conhecido = (atual: Avaliacao) => !atual.publicadaEm && conhecidos.includes(assinatura(atual));
    // Primeira gravação que pode ter entrado: não há versão para mandar, então é preciso olhar antes.
    if (!registro.current && talvezGravado.current) {
      const atual = await buscarAvaliacao(controle);
      if (atual && !atual.publicadaEm) {
        registro.current = atual;
        if (!conhecido(atual)) return { servidor: atual };
      }
    }
    tentado.current = assinatura(dados);
    const versao = registro.current?.versaoDoRascunho;
    try {
      const salva = await controle.api.salvar(controle.vinculoId, controle.id,
        versao === undefined ? dados : { ...dados, versaoDoRascunho: versao });
      registro.current = salva;
      return { salva };
    } catch (erro) {
      // Não volta a `false`: um 503 depois não desfaz o que a tentativa anterior pode ter gravado.
      talvezGravado.current ||= podeTerGravado(erro);
      // Sem versão enviada não há rascunho defasado; a recusa do vínculo é tratada por quem chamou.
      if (versao === undefined || !ehConflito(erro)) throw erro;
      const atual = await buscar();
      if (!atual) return { semRecarga: true };
      if (atual.publicadaEm) throw erro;
      registro.current = atual;
      // Salvo de novo sem mudar o que esta tela conhece: segue dali.
      if (!repetindo && conhecido(atual)) return gravar(dados, true);
      return { servidor: atual };
    }
  }

  async function publicar(): Promise<Publicacao> {
    const visto = registro.current;
    const versao = visto?.versaoDoRascunho;
    const { api, vinculoId, id } = controle;
    try {
      return { publicada: await (versao === undefined ? api.publicar(vinculoId, id) : api.publicar(vinculoId, id, versao)) };
    } catch (erro) {
      if (vinculoEmConsulta(erro)) throw erro;
      const atual = await buscar();
      if (atual?.publicadaEm) return { publicada: atual };
      if (versao === undefined || !ehConflito(erro)) throw erro;
      if (!atual) return { semRecarga: true };
      registro.current = atual;
      return assinatura(atual) === assinatura(visto!) ? { resalvo: true } : { servidor: atual };
    }
  }

  return { gravar, publicar };
}
