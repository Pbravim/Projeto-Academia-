import type { AderenciaRelatorioCiclo, EnviarRelatorioCiclo } from '@academia/contracts';

import { MARCAS_DO_BLOCO, semMarcas } from '../../domain/plano/marcasDoRelatorio';
import type { Aderencia, BlocoDoRelatorio, RelatorioDoCiclo } from '../../domain/plano/relatorioDoCiclo';

/** Os tetos que a API aplica à cópia do relatório. O app não limita o que o aluno digita; a cópia se ajusta a eles. */
const NOME_MAXIMO = 255;
const CARGA_MAXIMA_KG = 9999;
const MEDIDA_MAXIMA = 9999;
const CONTAGEM_MAXIMA = 1_000_000;
const SEMANA_MAXIMA = 1040;
const SEMANAS_LISTADAS = 520;
const BLOCOS = 100;
const GRUPOS = 60;
const CARGAS = 300;
const MEDIDAS = 40;
const ANO_MINIMO = 2000;

/** Caractere nulo ou metade solta de um par (emoji cortado): o servidor recusa. */
const naoGuardavel = /\u0000|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

function nome(valor: string, reserva: string): string {
  const limpo = [...valor.replace(naoGuardavel, '').trim()].slice(0, NOME_MAXIMO).join('').trim();
  return limpo || reserva;
}

function marcaDoBloco(bloco: BlocoDoRelatorio): string {
  if (bloco.anterior) return bloco.indisponivel ? MARCAS_DO_BLOCO.anteriorSemPrevistos : MARCAS_DO_BLOCO.anterior;
  if (bloco.antesDaPosicao) return MARCAS_DO_BLOCO.antesDaPosicao;
  return bloco.comecouAntes ? `${MARCAS_DO_BLOCO.comecouAntes}${bloco.semanasAntes ?? ''}` : '';
}

/** O nome com a marca cabendo no teto da API. */
function nomeDoBloco(bloco: BlocoDoRelatorio, reserva: string): string {
  const marca = marcaDoBloco(bloco);
  // Cortado antes de tirar as marcas do nome: o corte pode deixar um símbolo desses no fim.
  const cortado = [...nome(bloco.nome, reserva)].slice(0, NOME_MAXIMO - [...marca].length).join('').trim();
  return `${semMarcas(cortado) || reserva}${marca}`;
}

const contagem = (valor: number) => Math.min(CONTAGEM_MAXIMA, Math.max(0, Math.round(valor)));
const dataAceita = (data: string) => /^\d{4}-\d{2}-\d{2}$/.test(data) && Number(data.slice(0, 4)) >= ANO_MINIMO;

function aderencia(a: Aderencia): AderenciaRelatorioCiclo {
  const previstos = contagem(a.previstos);
  return {
    feitos: contagem(a.feitos), previstos, cumpridos: Math.min(previstos, contagem(a.cumpridos)),
    percentual: a.percentual === null ? null : Math.min(100, Math.max(0, Math.round(a.percentual))),
  };
}

/**
 * A cópia do relatório do ciclo que vai para o personal: aderência, volume, cargas e medidas.
 * Fotos, ids locais e o nome do plano ficam no aparelho. Devolve `null` quando o relatório não
 * cabe no que a API aceita (datas fora do formato ou ciclo longo demais): nesse caso nada é enviado.
 */
export function copiaDoRelatorioDoCiclo(relatorio: RelatorioDoCiclo, planoId: string, versao: number): EnviarRelatorioCiclo | null {
  if (!dataAceita(relatorio.inicio) || !dataAceita(relatorio.ate) || (relatorio.fim !== null && !dataAceita(relatorio.fim))) return null;
  if (relatorio.semanasDecorridas > SEMANA_MAXIMA || (relatorio.totalSemanas ?? 1) > SEMANA_MAXIMA) return null;
  if (relatorio.blocos.some((b) => b.semanaInicial > SEMANA_MAXIMA || (b.semanaFinal ?? 1) > SEMANA_MAXIMA)) return null;

  const ponto = (p: { valor: number; data: string } | null) =>
    (p && Number.isFinite(p.valor) && p.valor >= 0 && p.valor <= MEDIDA_MAXIMA && dataAceita(p.data) ? { valor: p.valor, data: p.data } : null);
  const carga = (kg: number) => Math.min(CARGA_MAXIMA_KG, Math.max(0, kg));

  return {
    planoId, versao, estado: relatorio.estado, inicio: relatorio.inicio, fim: relatorio.fim, ate: relatorio.ate,
    semanasDecorridas: relatorio.semanasDecorridas, totalSemanas: relatorio.totalSemanas,
    aderencia: aderencia(relatorio.aderencia),
    // Ciclo muito longo: ficam as semanas mais recentes.
    semanas: relatorio.semanas.slice(-SEMANAS_LISTADAS).map((s) => ({ numero: s.numero, parcial: s.parcial, ...aderencia(s) })),
    blocos: relatorio.blocos.slice(0, BLOCOS).map((b, i) => ({
      nome: nomeDoBloco(b, `Bloco ${i + 1}`), objetivo: b.objetivo, semanaInicial: b.semanaInicial, semanaFinal: b.semanaFinal,
      series: contagem(b.series), futuro: b.futuro, ...aderencia(b),
    })),
    totalSeries: contagem(relatorio.totalSeries),
    volume: relatorio.volume.slice(0, GRUPOS).map((v) => ({ grupo: nome(v.grupo, '?'), series: contagem(v.series) })),
    cargas: relatorio.cargas.filter((c) => c.sessoes >= 1 && Number.isFinite(c.primeiraKg) && Number.isFinite(c.melhorKg)).slice(0, CARGAS)
      .map((c) => ({ nome: nome(c.nome, '?'), primeiraKg: carga(c.primeiraKg), melhorKg: carga(c.melhorKg), sessoes: contagem(c.sessoes) })),
    medidas: relatorio.medidas.slice(0, MEDIDAS).map((m) => ({ chave: m.chave, inicial: ponto(m.inicial), final: ponto(m.final) })),
  };
}
