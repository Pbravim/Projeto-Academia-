import type { MensagemAcompanhamento, PapelNoVinculo } from '@academia/contracts';
import { useEffect, useRef, useState } from 'react';

import { AnexoInvalidoError, type ArquivoAnexoLocal } from '../../infrastructure/chat-acompanhamento/AnexosChat';
import { AnexoRecusadoError, ConversaEncerradaError } from '../../infrastructure/chat-acompanhamento/ChatAcompanhamentoApi';
import { generateId } from '../../shared/utils/generateId';

import { envioGravado, type InicioDoEnvio, inicioDoEnvio } from './linhasDaConversa';
import { type ChatClient, semAcesso, type useConversaAcompanhamento } from './useConversaAcompanhamento';

/** Arquivo aguardando confirmação do servidor. A mesma `tentativaId` acompanha todos os reenvios. */
export interface AnexoPendente {
  estado: 'enviando' | 'falhou';
  tentativaId: string;
  arquivo: ArquivoAnexoLocal;
  inicio: InicioDoEnvio;
  progresso: number;
}

export type ErroAnexo = 'tipo' | 'tamanho' | 'recusado' | 'selecao';

/** Descarta o arquivo temporário pendente quando a conversa sai de cena (troca de conta, de vínculo ou fim da sessão). */
export function useDescarteAoDesmontar(api: ChatClient, pendente: AnexoPendente | null) {
  const atual = useRef(pendente);
  atual.current = pendente;
  useEffect(() => () => {
    if (atual.current) api.anexosLocais?.descartar(atual.current.arquivo);
  }, [api]);
}

export function useAnexosConversa({ api, id, papel, mensagens, podeEnviar, bloqueado, pendente, editarPendente, incorporar, perderAcesso, recarregar }: {
  api: ChatClient;
  id: string;
  papel: PapelNoVinculo;
  mensagens: readonly MensagemAcompanhamento[];
  podeEnviar: boolean;
  /** Autorização perdida ou conversa só leitura: o arquivo pendente deixa de poder ser enviado. */
  bloqueado: boolean;
  pendente: AnexoPendente | null;
  editarPendente: (anexo: AnexoPendente | null) => void;
  incorporar: (mensagem: MensagemAcompanhamento) => void;
  perderAcesso: () => void;
  recarregar: () => void;
}) {
  const [erro, setErro] = useState<ErroAnexo | null>(null);
  const ocupado = useRef(false);
  const locais = api.anexosLocais;

  function descartar(anexo: AnexoPendente) {
    locais?.descartar(anexo.arquivo);
    editarPendente(null);
  }

  useEffect(() => {
    if (pendente?.estado !== 'falhou') return;
    const { tipo, tamanho } = pendente.arquivo;
    if (bloqueado || envioGravado(mensagens, papel, pendente.inicio, ({ anexo }) => anexo?.tipo === tipo && anexo.tamanho === tamanho)) descartar(pendente);
  });

  async function transmitir(anexo: AnexoPendente) {
    if (!api.enviarAnexo) return;
    let vigente = true;
    editarPendente({ ...anexo, estado: 'enviando', progresso: 0 });
    try {
      const mensagem = await api.enviarAnexo(papel, id, anexo.tentativaId, anexo.arquivo, (progresso) => {
        if (vigente) editarPendente({ ...anexo, estado: 'enviando', progresso });
      });
      vigente = false;
      incorporar(mensagem);
      descartar(anexo);
    } catch (falha) {
      vigente = false;
      if (semAcesso(falha)) {
        descartar(anexo);
        perderAcesso();
      } else if (falha instanceof ConversaEncerradaError) {
        descartar(anexo);
        recarregar();
      } else if (falha instanceof AnexoRecusadoError) {
        descartar(anexo);
        setErro('recusado');
      } else editarPendente({ ...anexo, estado: 'falhou', progresso: 0 });
    }
  }

  async function executar(acao: () => Promise<void>) {
    if (ocupado.current) return;
    ocupado.current = true;
    try { await acao(); } finally { ocupado.current = false; }
  }

  const anexar = (origem: 'foto' | 'pdf') => executar(async () => {
    if (!locais || !podeEnviar || pendente) return;
    setErro(null);
    let arquivo: ArquivoAnexoLocal | null;
    try {
      arquivo = await locais.escolher(origem, id);
    } catch (falha) {
      setErro(falha instanceof AnexoInvalidoError ? falha.motivo : 'selecao');
      return;
    }
    if (arquivo) await transmitir({ estado: 'enviando', tentativaId: generateId(), arquivo, inicio: inicioDoEnvio(mensagens), progresso: 0 });
  });

  const reenviar = () => executar(async () => {
    if (pendente?.estado === 'falhou' && podeEnviar) await transmitir(pendente);
  });

  return {
    disponivel: Boolean(locais && api.enviarAnexo),
    erro,
    anexar,
    reenviar,
    descartar: () => { if (pendente && pendente.estado === 'falhou') descartar(pendente); },
  };
}

type Conversa = ReturnType<typeof useConversaAcompanhamento>;

/** Liga os anexos ao estado da consulta: envio só com `podeEnviar`, descarte quando a conversa fica bloqueada. */
export function useAnexosDaConsulta({ consulta, consultar, ...resto }: {
  api: ChatClient;
  id: string;
  papel: PapelNoVinculo;
  consulta: Conversa['consulta'];
  consultar: Conversa['consultar'];
  incorporar: Conversa['incorporar'];
  perderAcesso: Conversa['perderAcesso'];
  pendente: AnexoPendente | null;
  editarPendente: (anexo: AnexoPendente | null) => void;
}) {
  const mensagens = consulta.estado === 'consultado' ? consulta.pagina.mensagens : [];
  const podeEnviar = consulta.estado === 'consultado' && consulta.pagina.podeEnviar;
  const bloqueado = consulta.estado === 'indisponivel' || (consulta.estado === 'consultado' && !podeEnviar);
  return useAnexosConversa({ ...resto, mensagens, podeEnviar, bloqueado, recarregar: () => { void consultar(); } });
}
