import type { EnviarMensagemAcompanhamento, MensagemAcompanhamento, PaginaConversaAcompanhamento, PapelNoVinculo } from '@academia/contracts';
import { type Dispatch, type SetStateAction, useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { NotAuthenticatedError } from '../../application/auth/AuthSession';
import { type ChatAcompanhamentoApi, ConversaEncerradaError, ConversaIndisponivelError, PrazoRemocaoExpiradoError } from '../../infrastructure/chat-acompanhamento/ChatAcompanhamentoApi';
import { generateId } from '../../shared/utils/generateId';

import { envioGravado, type InicioDoEnvio, inicioDoEnvio, juntarMensagens, mesclarPagina, PRAZO_DE_REMOCAO_MS } from './linhasDaConversa';

/** De quanto em quanto tempo a conversa aberta, em primeiro plano, busca mensagens novas. */
export const INTERVALO_DE_ATUALIZACAO_MS = 15_000;
/** Sem resposta neste prazo, o pedido conta como falha: a rede do aparelho pode nunca responder. */
export const PRAZO_DA_REDE_MS = 20_000;
/** Quanto a falha de um envio espera antes do reenvio automático, que é um só. */
export const ESPERA_DO_REENVIO_MS = 3_000;

function comPrazo<T>(pedido: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const prazo = new Promise<never>((_, recusar) => { timer = setTimeout(() => recusar(new Error('Sem resposta do servidor.')), PRAZO_DA_REDE_MS); });
  return Promise.race([pedido, prazo]).finally(() => clearTimeout(timer));
}

export type ChatClient = Pick<ChatAcompanhamentoApi, 'consultar' | 'enviar' | 'historicos' | 'remover' | 'habilitarNotificacoes'>
  & Partial<Pick<ChatAcompanhamentoApi, 'enviarAnexo' | 'abrirAnexo' | 'anexosLocais'>>;

export type Rascunho =
  | { estado: 'editando'; texto: string }
  | EnvioPendente;

export interface EnvioPendente {
  estado: 'enviando' | 'falhou';
  dados: EnviarMensagemAcompanhamento;
  inicio: InicioDoEnvio;
  /** Já houve um reenvio: a partir daqui, só a pessoa reenvia. */
  reenviado: boolean;
  /** O que a pessoa já escreve no campo enquanto a mensagem anterior não se resolve. */
  proximo: string;
}

export const rascunhoVazio: Rascunho = { estado: 'editando', texto: '' };
export type EditarRascunho = Dispatch<SetStateAction<Rascunho>>;

export const textoDoRascunho = (rascunho: Rascunho) => rascunho.estado === 'editando' ? rascunho.texto : rascunho.proximo;
export const comTexto = (texto: string) => (atual: Rascunho): Rascunho =>
  atual.estado === 'editando' ? { estado: 'editando', texto } : { ...atual, proximo: texto };
/** A mensagem enviada ou descartada sai; o que já estava sendo escrito depois dela fica no campo. */
export const semEnvio = (atual: Rascunho): Rascunho => ({ estado: 'editando', texto: textoDoRascunho(atual) });
/** A mensagem que não pôde sair volta ao campo, antes do que foi escrito depois dela. */
const devolvida = (atual: Rascunho): Rascunho => atual.estado === 'editando' ? atual
  : { estado: 'editando', texto: [atual.dados.texto, atual.proximo].filter(Boolean).join('\n') };
/** Aplica a mudança só se o rascunho ainda for daquela tentativa: a resposta pode chegar depois de ela se resolver. */
const naTentativa = (tentativaId: string, mudar: (atual: EnvioPendente) => Rascunho) => (atual: Rascunho): Rascunho =>
  atual.estado !== 'editando' && atual.dados.tentativaId === tentativaId ? mudar(atual) : atual;

/** O que uma página recém-chegada muda no rascunho: encerra o envio já gravado e, sem poder enviar, guarda o texto. */
const conferido = (pagina: PaginaConversaAcompanhamento, papel: PapelNoVinculo) => (atual: Rascunho): Rascunho => {
  if (atual.estado === 'editando') return atual;
  if (envioGravado(pagina.mensagens, papel, atual.inicio, ({ texto, anexo }) => !anexo && texto === atual.dados.texto)) return semEnvio(atual);
  return !pagina.podeEnviar && atual.estado === 'falhou' ? devolvida(atual) : atual;
};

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
      const resposta = await comPrazo(api.consultar(papel, id, anterior));
      const pagina = { ...resposta, mensagens: resposta.mensagens.map((mensagem) => removidas.current.get(mensagem.id) ?? mensagem) };
      if (sequencia !== requisicao.current) return;
      setConsulta((atual) => ({
        estado: 'consultado',
        pagina: anterior && atual.estado === 'consultado' ? {
          ...pagina, mensagens: juntarMensagens(pagina.mensagens, atual.pagina.mensagens),
        } : pagina,
      }));
      setPaginacao('livre');
      editar(conferido(pagina, papel));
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
      const resposta = await comPrazo(api.consultar(papel, id));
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
      editar(conferido(pagina, papel));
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
  const abertaAgora = useRef(aberta);
  abertaAgora.current = aberta;
  /** Em segundo plano a conversa fica coberta e parada, mas continua carregada, no mesmo lugar. */
  const [visivel, setVisivel] = useState(true);
  useEffect(() => {
    if (!aberta || !visivel) return undefined;
    const timer = setInterval(() => { void atualizar(); }, INTERVALO_DE_ATUALIZACAO_MS);
    return () => clearInterval(timer);
  }, [aberta, atualizar, visivel]);

  useEffect(() => {
    void consultar();
    const assinatura = AppState.addEventListener('change', (estado) => {
      setVisivel(estado === 'active');
      if (estado !== 'active') return;
      // A busca interrompida pela saída pode nunca responder; a da volta não espera por ela.
      emSilencio.current = false;
      void (abertaAgora.current ? atualizar() : consultar());
    });
    return () => { requisicao.current += 1; assinatura.remove(); };
  }, [atualizar, consultar]);

  async function enviar() {
    if (enviando.current || consulta.estado !== 'consultado' || !consulta.pagina.podeEnviar || rascunho.estado === 'enviando') return;
    const envio: EnvioPendente = rascunho.estado === 'editando' ? {
      estado: 'enviando', dados: { tentativaId: generateId(), texto: rascunho.texto.trim() },
      inicio: inicioDoEnvio(consulta.pagina.mensagens), reenviado: false, proximo: '',
    } : { ...rascunho, estado: 'enviando', reenviado: true };
    const { dados } = envio;
    if (!dados.texto) return;
    enviando.current = true;
    editar(envio);
    try {
      const mensagem = await comPrazo(api.enviar(papel, id, dados));
      setConsulta((atual) => atual.estado === 'consultado' ? {
        ...atual, pagina: { ...atual.pagina, mensagens: juntarMensagens(atual.pagina.mensagens, [mensagem]) },
      } : atual);
      editar(naTentativa(dados.tentativaId, semEnvio));
    } catch (erro) {
      if (semAcesso(erro)) {
        requisicao.current += 1;
        setConsulta({ estado: 'indisponivel' });
        editar(rascunhoVazio);
      } else if (erro instanceof ConversaEncerradaError) {
        editar(naTentativa(dados.tentativaId, devolvida));
        void consultar();
      } else editar(naTentativa(dados.tentativaId, (atual) => ({ ...atual, estado: 'falhou' })));
    } finally {
      enviando.current = false;
    }
  }

  // O envio é idempotente pela `tentativaId`: repetir não duplica, e confirma o que o servidor já tinha gravado.
  const enviarAgora = useRef(enviar);
  enviarAgora.current = enviar;
  const porReenviar = visivel && consulta.estado === 'consultado' && consulta.pagina.podeEnviar
    && rascunho.estado === 'falhou' && !rascunho.reenviado ? rascunho.dados.tentativaId : null;
  useEffect(() => {
    if (!porReenviar) return undefined;
    const timer = setTimeout(() => { void enviarAgora.current(); }, ESPERA_DO_REENVIO_MS);
    return () => clearTimeout(timer);
  }, [porReenviar]);

  async function remover(mensagem: MensagemAcompanhamento) {
    if (mensagem.autor !== papel || mensagem.removidaEm) return;
    // O prazo pode vencer com a confirmação aberta.
    if (Date.now() > Date.parse(mensagem.enviadaEm) + PRAZO_DE_REMOCAO_MS) throw new PrazoRemocaoExpiradoError();
    const removida = await api.remover(papel, id, mensagem.id);
    removidas.current.set(mensagem.id, removida);
    requisicao.current += 1;
    // A página que vinha a caminho foi descartada junto: o botão de anteriores volta a valer.
    setPaginacao('livre');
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

  return { consulta, visivel, consultar, atualizar, atualizacao, paginacao, enviar, remover, incorporar, perderAcesso };
}
