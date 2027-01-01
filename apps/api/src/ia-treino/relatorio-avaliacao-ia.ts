import type {
  CategoriaProblemaAvaliacaoIa, ExercicioDaPropostaIa, ParametrosPrescricao, ProblemaAvaliacaoIa, PropostaAlteracaoIa, TipoAlteracaoPropostaIa,
} from '@academia/contracts';

import type { FichaAvaliada } from './contexto-aluno-ia';
import { exigir, recomendacao, texto } from './proposta-treino-ia';
import type {
  ExercicioDoCatalogoIa, ExercicioDoContextoIa, FichaDoContextoIa, PropostaAlteracaoGerada, RelatorioAvaliacaoGerado,
} from './provedor-ia-treino';

export const CATEGORIAS_PROBLEMA: CategoriaProblemaAvaliacaoIa[] = ['volume', 'progressao', 'aderencia', 'outro'];
export const TIPOS_ALTERACAO: TipoAlteracaoPropostaIa[] = ['ajustar', 'substituir', 'adicionar', 'remover'];
export const MAXIMO_PONTOS_FORTES = 10;
export const MAXIMO_PROBLEMAS = 20;
export const MAXIMO_PROPOSTAS = 20;
export const MAXIMO_TEXTO_RELATORIO = 500;
/** O mesmo teto de exercícios por ficha da geração e da publicação. */
const MAXIMO_EXERCICIOS = 50;

export interface RelatorioAvaliacaoIa {
  pontosFortes: string[];
  problemas: ProblemaAvaliacaoIa[];
  propostas: PropostaAlteracaoIa[];
}

function lista(valor: unknown, maximo: number, campo: string): unknown[] {
  exigir(Array.isArray(valor) && valor.length <= maximo, `${campo} fora do limite`);
  return valor;
}

const identidade = ({ nome, tipo }: Pick<ExercicioDoContextoIa, 'nome' | 'tipo'>, id: string): ExercicioDaPropostaIa => ({ id, nome, tipo });

/** O que as propostas fazem a uma ficha: nenhum exercício é tocado duas vezes e o tamanho segue publicável. */
class AlteracoesDaFicha {
  private readonly tocados = new Set<string>();
  private remocoes = 0;
  private adicoes = 0;

  constructor(private readonly ficha: FichaDoContextoIa) {}

  daFicha(id: unknown): ExercicioDoContextoIa {
    const exercicio = this.ficha.exercicios.find(({ exercicioId }) => exercicioId === id);
    exigir(exercicio, 'a proposta aponta exercício que não está na ficha');
    this.tocar(exercicio.exercicioId);
    return exercicio;
  }

  deFora(id: unknown, catalogo: Map<string, ExercicioDoCatalogoIa>): ExercicioDoCatalogoIa {
    const novo = catalogo.get(id as string);
    exigir(novo, 'a proposta traz exercício fora do catálogo');
    exigir(!this.ficha.exercicios.some(({ exercicioId }) => exercicioId === novo.id), 'a proposta traz exercício que já está na ficha');
    this.tocar(novo.id);
    return novo;
  }

  registrar(tipo: TipoAlteracaoPropostaIa): void {
    if (tipo === 'remover') this.remocoes += 1;
    if (tipo === 'adicionar') this.adicoes += 1;
  }

  /** Aprovadas todas ou só algumas, em qualquer ordem, a ficha tem de continuar publicável: de 1 a 50 exercícios. */
  conferirTamanho(): void {
    exigir(this.ficha.exercicios.length - this.remocoes >= 1, 'as propostas esvaziariam a ficha');
    exigir(this.ficha.exercicios.length + this.adicoes <= MAXIMO_EXERCICIOS, 'as propostas passariam do limite de exercícios da ficha');
  }

  private tocar(id: string): void {
    exigir(!this.tocados.has(id), 'duas propostas tocam o mesmo exercício da ficha');
    this.tocados.add(id);
  }
}

/** O que a IA pode propor numa recomendação; método, grupo e faixa de repetições são do personal. */
export const CAMPOS_DA_RECOMENDACAO =['series', 'repeticoes', 'cargaKg', 'duracaoSegundos', 'descansoSegundos'] as const;

/** Aprovar um ajuste troca a recomendação inteira do exercício: igual à atual, publicaria uma versão sem mudança. */
function mesmaRecomendacao(nova: ParametrosPrescricao, atual: ParametrosPrescricao | undefined): boolean {
  return CAMPOS_DA_RECOMENDACAO.every((campo) => nova[campo] === atual?.[campo]);
}

function proposta(
  gerada: PropostaAlteracaoGerada, numero: number, referencia: FichaAvaliada, ficha: FichaDoContextoIa,
  alteracoes: AlteracoesDaFicha, catalogo: Map<string, ExercicioDoCatalogoIa>,
): PropostaAlteracaoIa {
  exigir(TIPOS_ALTERACAO.includes(gerada.tipo), 'tipo de alteração desconhecido');
  const base = {
    numero, prescricaoId: referencia.prescricaoId, nomeFicha: ficha.nome, tipo: gerada.tipo,
    justificativa: texto(gerada.justificativa, MAXIMO_TEXTO_RELATORIO, 'justificativa'), estado: 'pendente' as const,
  };
  alteracoes.registrar(gerada.tipo);
  if (gerada.tipo === 'remover') {
    const alvo = alteracoes.daFicha(gerada.exercicioId);
    return { ...base, exercicio: identidade(alvo, alvo.exercicioId) };
  }
  if (gerada.tipo === 'ajustar') {
    const alvo = alteracoes.daFicha(gerada.exercicioId);
    const valores = recomendacao(gerada, alvo.tipo);
    exigir(valores, 'ajuste sem recomendação');
    exigir(!mesmaRecomendacao(valores, alvo.recomendacao), 'ajuste igual à recomendação atual');
    return { ...base, exercicio: identidade(alvo, alvo.exercicioId), recomendacao: valores };
  }
  const alvo = gerada.tipo === 'substituir' ? alteracoes.daFicha(gerada.exercicioId) : undefined;
  const novo = alteracoes.deFora(gerada.novoExercicioId, catalogo);
  const valores = recomendacao(gerada, novo.tipo);
  return {
    ...base,
    ...(alvo ? { exercicio: identidade(alvo, alvo.exercicioId) } : {}),
    novoExercicio: identidade(novo, novo.id),
    ...(valores ? { recomendacao: valores } : {}),
  };
}

/**
 * Converte a saída crua do provedor no relatório entregue ao personal. Cada proposta de alteração
 * é conferida contra as fichas avaliadas do vínculo e contra o catálogo que o personal pode
 * prescrever; o que não passa é falha da IA (sem Crédito de IA), nunca um relatório pela metade.
 */
export function relatorioValido(
  gerado: RelatorioAvaliacaoGerado, fichasDoContexto: FichaDoContextoIa[], referencias: FichaAvaliada[], catalogo: ExercicioDoCatalogoIa[],
): RelatorioAvaliacaoIa {
  exigir(gerado && typeof gerado === 'object', 'relatório ausente');
  const pontosFortes = lista(gerado.pontosFortes, MAXIMO_PONTOS_FORTES, 'pontos fortes')
    .map((ponto) => texto(ponto, MAXIMO_TEXTO_RELATORIO, 'ponto forte'));
  const problemas = (lista(gerado.problemas, MAXIMO_PROBLEMAS, 'problemas') as RelatorioAvaliacaoGerado['problemas']).map((problema) => {
    exigir(problema && CATEGORIAS_PROBLEMA.includes(problema.categoria), 'categoria de problema desconhecida');
    return { categoria: problema.categoria, descricao: texto(problema.descricao, MAXIMO_TEXTO_RELATORIO, 'problema') };
  });
  exigir(pontosFortes.length + problemas.length >= 1, 'relatório vazio');

  const porId = new Map(catalogo.map((item) => [item.id, item]));
  const alteracoes = fichasDoContexto.map((ficha) => new AlteracoesDaFicha(ficha));
  const propostas = (lista(gerado.propostas, MAXIMO_PROPOSTAS, 'propostas') as PropostaAlteracaoGerada[]).map((gerada, posicao) => {
    exigir(gerada && Number.isInteger(gerada.ficha) && gerada.ficha >= 0 && gerada.ficha < fichasDoContexto.length, 'a proposta aponta ficha inexistente');
    return proposta(gerada, posicao + 1, referencias[gerada.ficha], fichasDoContexto[gerada.ficha], alteracoes[gerada.ficha], porId);
  });
  alteracoes.forEach((ficha) => ficha.conferirTamanho());
  return { pontosFortes, problemas, propostas };
}
