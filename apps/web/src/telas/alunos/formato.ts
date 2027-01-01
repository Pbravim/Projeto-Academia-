import type {
  Avaliacao, ItemCompartilhado, ObjetivoBlocoPrescrito, PaginaItensCompartilhados, PaginaSessoesCompartilhadas,
  ParametrosPrescricao, PrescricaoRecebida, RegistroVinculoAcompanhamento, RegraBlocoPrescrito,
} from '@academia/contracts';

import { formatarDia } from '../cadastros/decisao';

export { formatarDia };

/** Instante da API no fuso de quem está olhando, em DD/MM/AAAA. */
export const formatarData = (instante: string): string => new Date(instante).toLocaleDateString('pt-BR');

/** O período de uma ficha, com as datas que ela tiver. */
export function periodoDaFicha({ vigenciaInicio, vigenciaFim }: Pick<PrescricaoRecebida, 'vigenciaInicio' | 'vigenciaFim'>): string {
  if (vigenciaInicio && vigenciaFim) return `De ${formatarDia(vigenciaInicio)} a ${formatarDia(vigenciaFim)}`;
  if (vigenciaInicio) return `A partir de ${formatarDia(vigenciaInicio)}`;
  return vigenciaFim ? `Até ${formatarDia(vigenciaFim)}` : '';
}

export const formatarDataHora = (instante: string): string =>
  new Date(instante).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

/** Cargas e medidas aparecem como foram registradas (22,25 kg não vira 22,3). */
export const numero = (valor: number): string => valor.toLocaleString('pt-BR', { maximumFractionDigits: 3 });

/** O relatório do ciclo arredonda a uma casa, como no aplicativo. */
export const numeroDoRelatorio = (valor: number): string => valor.toLocaleString('pt-BR', { maximumFractionDigits: 1 });

export const nomeDoAluno = (vinculo: Pick<RegistroVinculoAcompanhamento, 'nome'>): string => vinculo.nome?.trim() || 'Nome indisponível';

export function dividirVinculos(vinculos: RegistroVinculoAcompanhamento[]) {
  return {
    ativos: vinculos.filter((vinculo) => vinculo.estado === 'ativo'),
    encerrados: vinculos.filter((vinculo) => vinculo.estado === 'encerrado'),
  };
}

/**
 * A API pagina as sessões da mais antiga para a mais recente; para mostrar as recentes primeiro é
 * preciso ler até o fim.
 */
export async function todasAsSessoes(ler: (cursor?: string) => Promise<PaginaSessoesCompartilhadas>): Promise<PaginaSessoesCompartilhadas> {
  let pagina = await ler();
  const sessoes = [...pagina.sessoes];
  const cursores = new Set<string>();
  while (pagina.proximoCursor) {
    if (cursores.has(pagina.proximoCursor)) throw new Error('A paginação das sessões não avançou.');
    cursores.add(pagina.proximoCursor);
    pagina = await ler(pagina.proximoCursor);
    sessoes.push(...pagina.sessoes);
  }
  // A autorização pode ter sido revogada no meio da leitura: aí nada do que já veio é mostrado.
  if (!pagina.autorizado) return { ...pagina, sessoes: [] };
  sessoes.sort((a, b) => b.concluidaEm.localeCompare(a.concluidaEm));
  return { ...pagina, sessoes };
}

/** Junta a próxima página de sessões (já vêm da mais nova para a mais antiga). */
export async function juntarSessoes(
  atuais: PaginaSessoesCompartilhadas, ler: (cursor: string) => Promise<PaginaSessoesCompartilhadas>,
): Promise<PaginaSessoesCompartilhadas> {
  if (!atuais.proximoCursor) return atuais;
  const pagina = await ler(atuais.proximoCursor);
  // A autorização pode ter sido revogada entre uma página e outra: aí nada do que já veio fica na tela.
  if (!pagina.autorizado) return { ...pagina, sessoes: [] };
  const vistas = new Set(atuais.sessoes.map((sessao) => sessao.id));
  return { ...pagina, sessoes: [...atuais.sessoes, ...pagina.sessoes.filter((sessao) => !vistas.has(sessao.id))] };
}

export async function juntarItens(
  atuais: PaginaItensCompartilhados, ler: (cursor: string) => Promise<PaginaItensCompartilhados>,
): Promise<PaginaItensCompartilhados> {
  if (!atuais.proximoCursor) return atuais;
  const pagina = await ler(atuais.proximoCursor);
  return { itens: [...atuais.itens, ...pagina.itens], proximoCursor: pagina.proximoCursor };
}

export const soAvaliacoes = (itens: ItemCompartilhado[]) => itens.filter((item) => item.tipo === 'avaliacao');

export function linhaDeRegistro(registro: { repeticoes: number | null; cargaKg: number | null; duracaoSegundos: number | null }): string {
  return [
    registro.repeticoes === null ? null : `${registro.repeticoes} reps`,
    registro.cargaKg === null ? null : `${numero(registro.cargaKg)} kg`,
    registro.duracaoSegundos === null ? null : `${registro.duracaoSegundos} s`,
  ].filter(Boolean).join(' · ');
}

export function linhaDeAderencia(a: { previstos: number; cumpridos: number; percentual: number | null }): string {
  return a.percentual === null ? 'nada previsto' : `${a.percentual}% (${a.cumpridos} de ${a.previstos} dias previstos)`;
}

const circunferencias: Record<string, string> = {
  pescoco: 'Pescoço', ombros: 'Ombros', peito: 'Peito', cintura: 'Cintura', abdomen: 'Abdômen', quadril: 'Quadril',
  braco_d: 'Braço direito', braco_e: 'Braço esquerdo', antebraco_d: 'Antebraço direito', antebraco_e: 'Antebraço esquerdo',
  coxa_d: 'Coxa direita', coxa_e: 'Coxa esquerda', panturrilha_d: 'Panturrilha direita', panturrilha_e: 'Panturrilha esquerda',
};
const dobras: Record<string, string> = {
  peito: 'Dobra do peito', axilar_media: 'Dobra axilar média', triceps: 'Dobra do tríceps', subescapular: 'Dobra subescapular',
  abdomen: 'Dobra do abdômen', supra_iliaca: 'Dobra supra-ilíaca', coxa: 'Dobra da coxa',
};

/** Nome e unidade de uma chave de medida do relatório (`peso`, `gordura`, `circ.*`, `dobra.*`). */
export function medidaDoRelatorio(chave: string): { nome: string; unidade: string } {
  if (chave === 'peso') return { nome: 'Peso', unidade: 'kg' };
  if (chave === 'gordura') return { nome: 'Gordura corporal', unidade: '%' };
  const [tipo, local] = chave.split('.');
  if (tipo === 'dobra') return { nome: dobras[local] ?? chave, unidade: 'mm' };
  return { nome: circunferencias[local] ?? chave, unidade: 'cm' };
}

/** Só os números da avaliação: textos livres e fotos não entram no painel. */
export function medidasDaAvaliacao(
  avaliacao: Pick<Avaliacao, 'pesoKg' | 'alturaCm' | 'circunferencias' | 'testes' | 'composicao' | 'gordura'>,
): { nome: string; valor: string }[] {
  const { pesoKg, alturaCm, gordura, composicao } = avaliacao;
  const linhas: { nome: string; valor: string }[] = [];
  if (pesoKg !== undefined) linhas.push({ nome: 'Peso', valor: `${numero(pesoKg)} kg` });
  if (alturaCm !== undefined) linhas.push({ nome: 'Altura', valor: `${numero(alturaCm)} cm` });
  for (const { nome, valorCm } of avaliacao.circunferencias ?? []) linhas.push({ nome, valor: `${numero(valorCm)} cm` });
  if (gordura) linhas.push({ nome: 'Gordura corporal', valor: `${numero(gordura.percentual)} % · ${gordura.protocolo === 'jp7' ? '7' : '3'} dobras` });
  for (const [local, valor] of Object.entries(composicao?.dobrasMm ?? {})) {
    linhas.push({ nome: dobras[local] ?? local, valor: `${numero(valor)} mm` });
  }
  // O resultado de um teste é texto digitado: só entra quando é um número.
  for (const { nome, resultado, unidade } of avaliacao.testes ?? []) {
    if (/^-?\d+([.,]\d+)?$/.test(resultado.trim())) linhas.push({ nome, valor: `${resultado.trim()} ${unidade}`.trim() });
  }
  return linhas;
}

const grupos: Record<string, string> = {
  Biceps: 'Bíceps', Triceps: 'Tríceps', Quadriceps: 'Quadríceps', Gluteos: 'Glúteos', Abdomen: 'Abdômen', Trapezio: 'Trapézio',
  Antebraco: 'Antebraço', Reabilitacao: 'Reabilitação',
};

/** O relatório traz o grupo como o app guarda (sem acento); grupo criado pelo aluno aparece como veio. */
export const grupoMuscular = (valor: string): string => valor.split(',').map((parte) => grupos[parte.trim()] ?? parte.trim()).join(', ');

export const OBJETIVOS: Record<ObjetivoBlocoPrescrito, string> = {
  hipertrofia: 'Hipertrofia', forca: 'Força', resistencia: 'Resistência', deload: 'Deload', livre: 'Livre',
};
export const REGRAS: Record<RegraBlocoPrescrito, string> = {
  dupla: 'Dupla progressão', linear: 'Carga linear', deload: 'Deload', livre: 'Livre',
};
export const DIAS = { seg: 'Seg', ter: 'Ter', qua: 'Qua', qui: 'Qui', sex: 'Sex', sab: 'Sáb', dom: 'Dom' } as const;
const METODOS = { drop_set: 'Drop-set', piramide: 'Pirâmide', rest_pause: 'Rest-pause' } as const;

export function linhaDeRecomendacao(r: ParametrosPrescricao): string {
  const faixa = r.repeticoesMax === undefined ? `${r.repeticoes}` : `${r.repeticoes} a ${r.repeticoesMax}`;
  return [
    r.series === undefined ? null : `${r.series} ${r.series === 1 ? 'série' : 'séries'}`,
    r.repeticoes === undefined ? null : `${faixa} repetições`,
    r.cargaKg === undefined ? null : `${numero(r.cargaKg)} kg`,
    r.duracaoSegundos === undefined ? null : `${r.duracaoSegundos} s`,
    r.descansoSegundos === undefined ? null : `descanso ${r.descansoSegundos} s`,
    r.metodo === undefined ? null : METODOS[r.metodo],
    r.grupo === undefined ? null : `grupo ${r.grupo}`,
  ].filter(Boolean).join(' · ');
}
