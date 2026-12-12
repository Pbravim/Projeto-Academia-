import type { EnviarMensagemAcompanhamento, MensagemAcompanhamento, PaginaConversaAcompanhamento, PapelNoVinculo } from '@academia/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { NotAuthenticatedError } from '../../application/auth/AuthSession';
import { type ChatAcompanhamentoApi, ConversaEncerradaError, ConversaIndisponivelError } from '../../infrastructure/chat-acompanhamento/ChatAcompanhamentoApi';
import { generateId } from '../../shared/utils/generateId';

export type ChatClient = Pick<ChatAcompanhamentoApi, 'consultar' | 'enviar' | 'historicos' | 'remover' | 'habilitarNotificacoes'>
  & Partial<Pick<ChatAcompanhamentoApi, 'enviarAnexo' | 'abrirAnexo' | 'anexosLocais'>>;

export type Rascunho =
  | { estado: 'editando'; texto: string }
  | { estado: 'enviando' | 'falhou'; dados: EnviarMensagemAcompanhamento };

export const rascunhoVazio: Rascunho = { estado: 'editando', texto: '' };

type Consulta =
  | { estado: 'carregando' | 'falhou' | 'indisponivel' }
  | { estado: 'consultado'; pagina: PaginaConversaAcompanhamento };

export function semAcesso(erro: unknown) {
  return erro instanceof ConversaIndisponivelError || erro instanceof NotAuthenticatedError;
}

function juntarMensagens(primeira: MensagemAcompanhamento[], segunda: MensagemAcompanhamento[]) {
  const unicas = new Map([...primeira, ...segunda].map((mensagem) => [mensagem.id, mensagem]));
  return [...unicas.values()].sort((a, b) => a.enviadaEm.localeCompare(b.enviadaEm) || a.id.localeCompare(b.id));
}

export function useConversaAcompanhamento({ api, id, papel, rascunho, editar }: {
  api: ChatClient;
  id: string;
  papel: PapelNoVinculo;
  rascunho: Rascunho;
  editar: (rascunho: Rascunho) => void;
}) {
  const [consulta, setConsulta] = useState<Consulta>({ estado: 'carregando' });
  const [paginacao, setPaginacao] = useState<'livre' | 'carregando' | 'falhou'>('livre');
  const requisicao = useRef(0);
  const enviando = useRef(false);
  const removidas = useRef(new Map<string, MensagemAcompanhamento>());

  const consultar = useCallback(async (anterior?: string) => {
    const sequencia = ++requisicao.current;
    if (anterior) setPaginacao('carregando');
    else {
      setPaginacao('livre');
      setConsulta({ estado: 'carregando' });
    }
    try {
      const resposta = await api.consultar(papel, id, anterior);
      const pagina = { ...resposta, mensagens: resposta.mensagens.map((mensagem) => removidas.current.get(mensagem.id) ?? mensagem) };
      if (sequencia !== requisicao.current) return;
      setConsulta((atual) => ({
        estado: 'consultado',
        pagina: anterior && atual.estado === 'consultado' ? {
          ...pagina, mensagens: juntarMensagens(pagina.mensagens, atual.pagina.mensagens),
        } : pagina,
      }));
      setPaginacao('livre');
      if (!pagina.podeEnviar) editar(rascunhoVazio);
    } catch (erro) {
      if (sequencia !== requisicao.current) return;
      if (semAcesso(erro)) {
        setConsulta({ estado: 'indisponivel' });
        editar(rascunhoVazio);
      } else if (anterior) setPaginacao('falhou');
      else setConsulta({ estado: 'falhou' });
    }
  }, [api, editar, id, papel]);

  useEffect(() => {
    void consultar();
    const assinatura = AppState.addEventListener('change', (estado) => {
      if (estado === 'active') void consultar();
      else {
        requisicao.current += 1;
        setConsulta({ estado: 'carregando' });
      }
    });
    return () => { requisicao.current += 1; assinatura.remove(); };
  }, [consultar]);

  async function enviar() {
    if (enviando.current || consulta.estado !== 'consultado' || !consulta.pagina.podeEnviar || rascunho.estado === 'enviando') return;
    const dados = rascunho.estado === 'editando' ? { tentativaId: generateId(), texto: rascunho.texto.trim() } : rascunho.dados;
    if (!dados.texto) return;
    enviando.current = true;
    editar({ estado: 'enviando', dados });
    try {
      const mensagem = await api.enviar(papel, id, dados);
      setConsulta((atual) => atual.estado === 'consultado' ? {
        ...atual, pagina: { ...atual.pagina, mensagens: juntarMensagens(atual.pagina.mensagens, [mensagem]) },
      } : atual);
      editar(rascunhoVazio);
    } catch (erro) {
      if (semAcesso(erro)) {
        requisicao.current += 1;
        setConsulta({ estado: 'indisponivel' });
        editar(rascunhoVazio);
      } else if (erro instanceof ConversaEncerradaError) {
        editar(rascunhoVazio);
        void consultar();
      } else editar({ estado: 'falhou', dados });
    } finally {
      enviando.current = false;
    }
  }

  async function remover(mensagem: MensagemAcompanhamento) {
    if (mensagem.autor !== papel || mensagem.removidaEm || Date.now() > Date.parse(mensagem.enviadaEm) + 15 * 60_000) return;
    const removida = await api.remover(papel, id, mensagem.id);
    removidas.current.set(mensagem.id, removida);
    requisicao.current += 1;
    setConsulta((atual) => atual.estado === 'consultado' ? {
      ...atual, pagina: { ...atual.pagina, mensagens: juntarMensagens(atual.pagina.mensagens, [removida]) },
    } : atual);
  }

  const incorporar = useCallback((mensagem: MensagemAcompanhamento) => {
    setConsulta((atual) => atual.estado === 'consultado' ? {
      ...atual, pagina: { ...atual.pagina, mensagens: juntarMensagens(atual.pagina.mensagens, [mensagem]) },
    } : atual);
  }, []);

  const perderAcesso = useCallback(() => {
    requisicao.current += 1;
    setConsulta({ estado: 'indisponivel' });
    editar(rascunhoVazio);
  }, [editar]);

  return { consulta, consultar, paginacao, enviar, remover, incorporar, perderAcesso };
}
