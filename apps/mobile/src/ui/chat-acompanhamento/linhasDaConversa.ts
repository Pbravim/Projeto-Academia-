import type { MensagemAcompanhamento, PaginaConversaAcompanhamento, PapelNoVinculo } from '@academia/contracts';

import type { AppLocale } from '../shared/i18n';
import { formatFullDate, formatShortDate } from '../shared/i18n/formatters';

/** Mensagens seguidas da mesma pessoa, com até este intervalo entre elas, formam um grupo. */
const INTERVALO_DO_GRUPO_MS = 5 * 60_000;
export const PRAZO_DE_REMOCAO_MS = 15 * 60_000;
const DIA_MS = 24 * 60 * 60_000;

export interface LinhaDaConversa {
  id: string;
  mensagem: MensagemAcompanhamento;
  /** Primeira mensagem do dia: leva o separador acima dela. */
  abreDia: boolean;
  abreGrupo: boolean;
  /** Última do grupo: é a que mostra o horário. */
  fechaGrupo: boolean;
}

const dia = (instante: string | number) => new Date(instante).toDateString();

function mesmoGrupo(a: MensagemAcompanhamento, b: MensagemAcompanhamento) {
  return a.autor === b.autor && dia(a.enviadaEm) === dia(b.enviadaEm)
    && Date.parse(b.enviadaEm) - Date.parse(a.enviadaEm) <= INTERVALO_DO_GRUPO_MS;
}

/** Recebe as mensagens da mais antiga para a mais nova e devolve na ordem da lista invertida. */
export function linhasDaConversa(mensagens: readonly MensagemAcompanhamento[]): LinhaDaConversa[] {
  return mensagens.map((mensagem, indice) => {
    const anterior = mensagens.at(indice - 1);
    const seguinte = mensagens[indice + 1];
    const primeira = indice === 0 || !anterior;
    return {
      id: mensagem.id,
      mensagem,
      abreDia: primeira || dia(anterior.enviadaEm) !== dia(mensagem.enviadaEm),
      abreGrupo: primeira || !mesmoGrupo(anterior, mensagem),
      fechaGrupo: !seguinte || !mesmoGrupo(mensagem, seguinte),
    };
  }).reverse();
}

export function rotuloDoDia(enviadaEm: string, agora: number, locale: AppLocale, text: { hoje: string; ontem: string }) {
  if (dia(enviadaEm) === dia(agora)) return text.hoje;
  // Meio-dia de hoje menos um dia cai sempre em ontem, mesmo com mudança de horário de verão.
  if (dia(enviadaEm) === dia(new Date(agora).setHours(12, 0, 0, 0) - DIA_MS)) return text.ontem;
  return new Date(enviadaEm).getFullYear() === new Date(agora).getFullYear()
    ? formatShortDate(enviadaEm, locale) : formatFullDate(enviadaEm, locale);
}

export function juntarMensagens(primeira: MensagemAcompanhamento[], segunda: MensagemAcompanhamento[]) {
  const unicas = new Map([...primeira, ...segunda].map((mensagem) => [mensagem.id, mensagem]));
  return [...unicas.values()].sort((a, b) => a.enviadaEm.localeCompare(b.enviadaEm) || a.id.localeCompare(b.id));
}

/**
 * Junta a página mais recente ao que já está na tela, sem perder as páginas antigas já carregadas.
 * Devolve o mesmo objeto quando nada mudou, para a tela não ser desenhada de novo.
 */
export function mesclarPagina(atual: PaginaConversaAcompanhamento, nova: PaginaConversaAcompanhamento): PaginaConversaAcompanhamento {
  const conhecidas = new Set(atual.mensagens.map(({ id }) => id));
  const ultima = nova.mensagens.at(-1);
  // Sem mensagem em comum e com mais páginas atrás, há um buraco entre as duas: vale a nova, e o
  // botão de anteriores busca o meio. Só fica o que chegou depois dela (um envio que acabou de sair).
  const emenda = nova.anterior === null || nova.mensagens.some(({ id }) => conhecidas.has(id));
  const mantidas = emenda ? atual.mensagens : atual.mensagens.filter((m) => !ultima || m.enviadaEm > ultima.enviadaEm);
  const mensagens = juntarMensagens(mantidas, nova.mensagens);
  const temAntigas = emenda && mensagens[0]?.id !== nova.mensagens[0]?.id;
  const pagina = { ...nova, mensagens, anterior: temAntigas ? atual.anterior : nova.anterior };
  return JSON.stringify(pagina) === JSON.stringify(atual) ? atual : pagina;
}

/** Quando um envio começou: a hora do aparelho e a última mensagem que já estava na conversa. */
export interface InicioDoEnvio { em: number; ultimaVista: string | null }

/** O relógio do aparelho pode estar um pouco à frente do servidor. */
const FOLGA_DO_RELOGIO_MS = 5 * 60_000;

export const inicioDoEnvio = (mensagens: readonly MensagemAcompanhamento[]): InicioDoEnvio =>
  ({ em: Date.now(), ultimaVista: mensagens.at(-1)?.enviadaEm ?? null });

/**
 * O servidor gravou o envio cuja resposta se perdeu? A API não devolve a `tentativaId`, então vale a mensagem
 * da própria pessoa com o mesmo conteúdo que só apareceu depois de o envio começar.
 */
export function envioGravado(
  mensagens: readonly MensagemAcompanhamento[], papel: PapelNoVinculo, inicio: InicioDoEnvio,
  mesmoConteudo: (mensagem: MensagemAcompanhamento) => boolean,
) {
  return mensagens.some((mensagem) => {
    const enviadaEm = Date.parse(mensagem.enviadaEm);
    return mensagem.autor === papel && !mensagem.removidaEm && mesmoConteudo(mensagem)
      && enviadaEm >= inicio.em - FOLGA_DO_RELOGIO_MS && (!inicio.ultimaVista || enviadaEm > Date.parse(inicio.ultimaVista));
  });
}
