import type { EnviarMensagemAcompanhamento, MensagemAcompanhamento, PaginaConversaAcompanhamento, PapelNoVinculo } from '@academia/contracts';
import { type Dispatch, type SetStateAction, useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { NotAuthenticatedError } from '../../application/auth/AuthSession';
import { type ChatAcompanhamentoApi, ConversaEncerradaError, ConversaIndisponivelError } from '../../infrastructure/chat-acompanhamento/ChatAcompanhamentoApi';
import { generateId } from '../../shared/utils/generateId';

import { juntarMensagens, mesclarPagina, PRAZO_DE_REMOCAO_MS } from './linhasDaConversa';

/** De quanto em quanto tempo a conversa aberta, em primeiro plano, busca mensagens novas. */
export const INTERVALO_DE_ATUALIZACAO_MS = 15_000;

export type ChatClient = Pick<ChatAcompanhamentoApi, 'consultar' | 'enviar' | 'historicos' | 'remover' | 'habilitarNotificacoes'>
  & Partial<Pick<ChatAcompanhamentoApi, 'enviarAnexo' | 'abrirAnexo' | 'anexosLocais'>>;

export type Rascunho =
  | { estado: 'editando'; texto: string }
  /** `proximo`: o que a pessoa já escreve no campo enquanto a mensagem anterior não se resolve. */
  | { estado: 'enviando' | 'falhou'; dados: EnviarMensagemAcompanhamento; proximo?: string };

export const rascunhoVazio: Rascunho = { estado: 'editando', texto: '' };
export type EditarRascunho = Dispatch<SetStateAction<Rascunho>>;

export const textoDoRascunho = (rascunho: Rascunho) => rascunho.estado === 'editando' ? rascunho.texto : rascunho.proximo ?? '';
export const comTexto = (texto: string) => (atual: Rascunho): Rascunho =>
  atual.estado === 'editando' ? { estado: 'editando', texto } : { ...atual, proximo: texto };
/** A mensagem enviada ou descartada sai; o que já estava sendo escrito depois dela fica no campo. */
export const semEnvio = (atual: Rascunho): Rascunho => ({ estado: 'editando', texto: textoDoRascunho(atual) });

type Consulta =
  | { estado: 'carregando' | 'falhou' | 'indisponivel' }
  | { estado: 'consultado'; pagina: PaginaConversaAcompanhamento };

export function semAcesso(erro: unknown) {
  return erro instanceof ConversaIndisponivelError || erro instanceof NotAuthenticatedError;
}

export function useConversaAcompanhamento({ api, id, papel, rascunho, editar }: {
  api: ChatClient;
  id: string;
  papel: PapelNoVinculo;
  rascunho: Rascunho;
  editar: EditarRascunho;
}) {
  const [consulta, setConsulta] = useState<Consulta>({ estado: 'carregando' });
  const [paginacao, setPaginacao] = useState<'livre' | 'carregando' | 'falhou'>('livre');
  const [atualizacao, setAtualizacao] = useState<'livre' | 'carregando' | 'falhou'>('livre');
  const requisicao = useRef(0);
  const enviando = useRef(false);
  const removidas = useRef(new Map<string, MensagemAcompanhamento>());

  const consultar = useCallback(async (anterior?: string) => {
    const sequencia = ++requisicao.current;
    if (anterior) setPaginacao('carregando');
    else {
      setPaginacao('livre');
      setAtualizacao('livre');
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

  const emSilencio = useRef(false);
  /**
   * Busca as mensagens novas sem tirar a conversa da tela. Só o pedido da própria pessoa (`pedida`)
   * mostra andamento e falha de conexão; perder o acesso fecha a conversa nos dois casos.
   */
  const atualizar = useCallback(async (pedida = false) => {
    if (!pedida && (emSilencio.current || enviando.current)) return;
    const sequencia = requisicao.current;
    emSilencio.current = true;
    if (pedida) setAtualizacao('carregando');
    try {
      const resposta = await api.consultar(papel, id);
      // Outra consulta, remoção ou perda de acesso no meio do caminho: esta resposta já é velha.
      // Com um envio em curso, ela poderia trazer a mensagem que ainda aparece como pendente.
      if (sequencia !== requisicao.current || enviando.current) return;
      const pagina = { ...resposta, mensagens: resposta.mensagens.map((mensagem) => removidas.current.get(mensagem.id) ?? mensagem) };
      setConsulta((atual) => {
        if (atual.estado !== 'consultado') return atual;
        const mesclada = mesclarPagina(atual.pagina, pagina);
        return mesclada === atual.pagina ? atual : { estado: 'consultado', pagina: mesclada };
      });
      setAtualizacao('livre');
      if (!pagina.podeEnviar) editar(rascunhoVazio);
    } catch (erro) {
      if (sequencia !== requisicao.current) return;
      if (semAcesso(erro)) {
        requisicao.current += 1;
        setConsulta({ estado: 'indisponivel' });
        editar(rascunhoVazio);
      } else if (pedida) setAtualizacao('falhou');
    } finally {
      emSilencio.current = false;
      if (pedida) setAtualizacao((atual) => atual === 'carregando' ? 'livre' : atual);
    }
  }, [api, editar, id, papel]);

  const aberta = consulta.estado === 'consultado';
  useEffect(() => {
    // Sair do primeiro plano tira a conversa de `consultado`, e isso para a repetição.
    if (!aberta) return undefined;
    const timer = setInterval(() => { void atualizar(); }, INTERVALO_DE_ATUALIZACAO_MS);
    return () => clearInterval(timer);
  }, [aberta, atualizar]);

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
    editar((atual) => ({ estado: 'enviando', dados, proximo: atual.estado === 'editando' ? '' : atual.proximo }));
    try {
      const mensagem = await api.enviar(papel, id, dados);
      setConsulta((atual) => atual.estado === 'consultado' ? {
        ...atual, pagina: { ...atual.pagina, mensagens: juntarMensagens(atual.pagina.mensagens, [mensagem]) },
      } : atual);
      editar(semEnvio);
    } catch (erro) {
      if (semAcesso(erro)) {
        requisicao.current += 1;
        setConsulta({ estado: 'indisponivel' });
        editar(rascunhoVazio);
      } else if (erro instanceof ConversaEncerradaError) {
        editar(rascunhoVazio);
        void consultar();
      } else editar((atual) => ({ estado: 'falhou', dados, proximo: textoDoRascunho(atual) }));
    } finally {
      enviando.current = false;
    }
  }

  async function remover(mensagem: MensagemAcompanhamento) {
    if (mensagem.autor !== papel || mensagem.removidaEm || Date.now() > Date.parse(mensagem.enviadaEm) + PRAZO_DE_REMOCAO_MS) return;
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

  return { consulta, consultar, atualizar, atualizacao, paginacao, enviar, remover, incorporar, perderAcesso };
}
