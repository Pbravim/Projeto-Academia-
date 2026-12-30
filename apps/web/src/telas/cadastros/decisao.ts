import type { Decisao, Pedido, ResultadoDaRevisao } from '../../api/cadastros';
import { ErroDaApi } from '../../api/cliente';

export interface Rascunho { resultado: ResultadoDaRevisao; motivo: string; validadeCip: string }

export const RESULTADOS: { valor: ResultadoDaRevisao; rotulo: string; apoio: string }[] = [
  { valor: 'APROVADO', rotulo: 'Aprovar', apoio: 'Registro conferido e CIP dentro da validade.' },
  { valor: 'DEVOLVIDO', rotulo: 'Devolver', apoio: 'Há algo a corrigir; a pessoa pode reapresentar.' },
  { valor: 'CIP_SOLICITADA', rotulo: 'Pedir a CIP', apoio: 'Falta a foto da carteira ou ela está ilegível.' },
  { valor: 'RECUSADO', rotulo: 'Recusar', apoio: 'O pedido não pode ser aceito.' },
];

const MOTIVO_MAXIMO = 500;
const exigeMotivo = (resultado: ResultadoDaRevisao) => resultado === 'DEVOLVIDO' || resultado === 'CIP_SOLICITADA';

/** Dia de hoje (AAAA-MM-DD) no fuso de quem está revisando. */
export function hojeIso(agora: Date = new Date()): string {
  const dois = (n: number) => String(n).padStart(2, '0');
  return `${agora.getFullYear()}-${dois(agora.getMonth() + 1)}-${dois(agora.getDate())}`;
}

function diaValido(dia: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return false;
  const data = new Date(`${dia}T00:00:00Z`);
  return Number.isFinite(data.getTime()) && data.toISOString().slice(0, 10) === dia;
}

/** Confere o que a pessoa preencheu e monta o corpo que a API espera. */
export function montarDecisao(pedido: Pedido, rascunho: Rascunho, hoje: string):
  { ok: true; decisao: Decisao } | { ok: false; erro: string } {
  const motivo = rascunho.motivo.trim();
  if (exigeMotivo(rascunho.resultado) && !motivo) return { ok: false, erro: 'Escreva o motivo: a pessoa vai ler para saber o que corrigir.' };
  if (motivo.length > MOTIVO_MAXIMO) return { ok: false, erro: `O motivo passa de ${MOTIVO_MAXIMO} caracteres.` };

  const decisao: Decisao = { resultado: rascunho.resultado };
  if (motivo) decisao.motivo = motivo;
  if (pedido.rodada !== undefined) decisao.rodada = pedido.rodada;

  if (rascunho.resultado === 'APROVADO') {
    if (!diaValido(rascunho.validadeCip)) return { ok: false, erro: 'Informe a data de validade que está na CIP.' };
    if (rascunho.validadeCip < hoje) return { ok: false, erro: 'A CIP está vencida; não dá para aprovar com ela.' };
    decisao.validadeCip = rascunho.validadeCip;
  }
  return { ok: true, decisao };
}

/** O que mostrar quando uma chamada da fila falha. */
export function mensagemDeFalha(erro: unknown): string {
  if (!(erro instanceof ErroDaApi)) return 'Não foi possível concluir. Tente de novo.';
  if (erro.status === 0) return 'Sem resposta do servidor. Confira a conexão e tente de novo.';
  if (erro.status === 401) return 'Sua sessão acabou. Entre de novo.';
  if (erro.status === 403) return 'Sua conta não pode revisar este pedido.';
  if (erro.status === 404) return 'Este pedido não existe mais. Atualize a fila.';
  if (erro.status === 409) return 'Este pedido mudou enquanto você olhava. Atualize a fila.';
  if (erro.status === 400) return erro.message;
  return 'Não foi possível concluir. Tente de novo.';
}

/** "AAAA-MM-DD…" → "DD/MM/AAAA", sem passar por fuso. */
export function formatarDia(iso: string): string {
  const [ano, mes, dia] = iso.slice(0, 10).split('-');
  return `${dia}/${mes}/${ano}`;
}

const UM_DIA = 24 * 60 * 60 * 1000;

/** Há quanto tempo o pedido espera na fila. */
export function espera(solicitadoEm: string, agora: Date = new Date()): string {
  const dias = Math.floor((agora.getTime() - new Date(solicitadoEm).getTime()) / UM_DIA);
  if (!Number.isFinite(dias) || dias < 1) return 'hoje';
  return dias === 1 ? 'há 1 dia' : `há ${dias} dias`;
}

export function rotuloDaRevalidacao(motivo: Pedido['motivoRevalidacao']): string {
  if (motivo === 'VENCIMENTO') return 'CIP vencida';
  if (motivo === 'ANUAL') return 'Revisão anual';
  return 'Sem validade registrada';
}

export const rodadaDoPedido = (pedido: Pedido): number => pedido.rodada ?? 1;
