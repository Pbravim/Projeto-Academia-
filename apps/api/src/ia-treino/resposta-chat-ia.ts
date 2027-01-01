import type { DiaDaSemana, ParametrosPrescricao, TipoGeracaoTreinoIa } from '@academia/contracts';

import type { CodigosDeExercicio } from './pedido-chat-ia';
import { DIAS, exigir, perguntasValidas } from './proposta-treino-ia';
import type {
  FichaGerada, PropostaAlteracaoGerada, PropostaTreinoGerada, RelatorioAvaliacaoGerado, RespostaIa,
} from './provedor-ia-treino';
import { CAMPOS_DA_RECOMENDACAO, CATEGORIAS_PROBLEMA, TIPOS_ALTERACAO } from './relatorio-avaliacao-ia';

/*
 * Leitura do texto escrito pelo modelo, que é entrada NÃO confiável. Aqui se confere a forma (tipos,
 * campos conhecidos, códigos deste pedido) e só os campos da porta são copiados; limites e regras de
 * publicação ficam em `propostaValida` e `relatorioValido`. Os motivos são textos fixos, porque vão
 * para o log: nunca citam o que o modelo escreveu.
 */

type Objeto = Record<string, unknown>;

/**
 * Controle e pares substitutos soltos (o Postgres recusa parte deles em JSON), separadores de linha e
 * caracteres invisíveis ou de direção do texto, que fariam o personal ler algo diferente do que está
 * gravado. O U+200D fica: ele só junta emojis.
 */
const CARACTERE_INVALIDO = /(?![\n\r\t\u200D])[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\u115F\u1160\u3164\uFFA0]/u;
const CERCA = '```';

/**
 * Há provedor que embrulha o JSON num bloco de código mesmo com a saída pedida em JSON. Sem regex de
 * propósito: o texto chega a 1 MB e uma busca com retrocesso travaria o processo inteiro. O espaço
 * que sobra nas pontas o `JSON.parse` aceita.
 */
function semCerca(conteudo: string): string {
  const limpo = conteudo.trim();
  if (limpo.length < 2 * CERCA.length || !limpo.startsWith(CERCA) || !limpo.endsWith(CERCA)) return limpo;
  const miolo = limpo.slice(CERCA.length, -CERCA.length);
  return miolo.startsWith('json') ? miolo.slice('json'.length) : miolo;
}

function objeto(valor: unknown, campo: string): Objeto {
  exigir(typeof valor === 'object' && valor !== null && !Array.isArray(valor), `${campo} não é um objeto`);
  return valor as Objeto;
}

function lista(valor: unknown, campo: string): unknown[] {
  exigir(Array.isArray(valor), `${campo} não é uma lista`);
  return valor;
}

function texto(valor: unknown, campo: string): string {
  exigir(typeof valor === 'string' && !CARACTERE_INVALIDO.test(valor), `${campo} não é um texto válido`);
  return valor;
}

function opcao<T extends string>(valor: unknown, opcoes: readonly T[], campo: string): T {
  exigir(opcoes.includes(valor as T), `${campo} desconhecido`);
  return valor as T;
}

function exercicio(codigo: unknown, codigos: CodigosDeExercicio): string {
  const id = codigos.id(codigo);
  exigir(id, 'código de exercício que não estava no pedido');
  return id;
}

function parametros(gerado: Objeto): ParametrosPrescricao {
  const valores: ParametrosPrescricao = {};
  for (const campo of CAMPOS_DA_RECOMENDACAO) {
    const valor = gerado[campo];
    if (valor === undefined || valor === null) continue;
    exigir(typeof valor === 'number', `${campo} não é um número`);
    valores[campo] = valor;
  }
  return valores;
}

/** Abre o envelope comum: as perguntas, ou o resultado lido por `ler`. */
function envelope<T>(conteudo: string, maximoPerguntas: number, ler: (resultado: Objeto) => T): RespostaIa<T> {
  let bruto: unknown;
  try {
    bruto = JSON.parse(semCerca(conteudo));
  } catch {
    // O erro do JSON.parse cita um trecho do texto: não segue adiante.
    bruto = undefined;
  }
  const resposta = objeto(bruto, 'resposta');
  if (resposta.tipo === 'informacao-insuficiente') {
    const perguntas = lista(resposta.perguntas, 'perguntas').map((pergunta) => texto(pergunta, 'pergunta'));
    return { tipo: 'informacao-insuficiente', perguntas: perguntasValidas(perguntas, maximoPerguntas) };
  }
  exigir(resposta.tipo === 'concluida', 'tipo de resposta desconhecido');
  return { tipo: 'concluida', resultado: ler(objeto(resposta.resultado, 'resultado')) };
}

function ficha(valor: unknown, codigos: CodigosDeExercicio): FichaGerada {
  const gerada = objeto(valor, 'ficha');
  return {
    nome: texto(gerada.nome, 'nome da ficha'),
    exercicios: lista(gerada.exercicios, 'exercícios da ficha').map((item) => {
      const gerado = objeto(item, 'exercício');
      return { exercicioId: exercicio(gerado.codigo, codigos), ...parametros(gerado) };
    }),
  };
}

function diaDoPlano(valor: unknown): { dia: DiaDaSemana; ficha: number | null } {
  const gerado = objeto(valor, 'dia do plano');
  exigir(gerado.ficha === null || typeof gerado.ficha === 'number', 'ficha do dia inválida');
  return { dia: opcao(gerado.dia, DIAS, 'dia do plano'), ficha: gerado.ficha };
}

export function lerGeracao(
  conteudo: string, tipo: TipoGeracaoTreinoIa, maximoPerguntas: number, codigos: CodigosDeExercicio,
): RespostaIa<PropostaTreinoGerada> {
  return envelope(conteudo, maximoPerguntas, ({ resumo, fichas, plano }) => ({
    // O resumo é opcional na porta; vazio ou nulo é o mesmo que ausente.
    ...(resumo === undefined || resumo === null || resumo === '' ? {} : { resumo: texto(resumo, 'resumo') }),
    fichas: lista(fichas, 'fichas').map((item) => ficha(item, codigos)),
    ...(tipo === 'conjunto' ? { plano: lista(plano, 'plano').map(diaDoPlano) } : {}),
  }));
}

function propostaDeAlteracao(valor: unknown, codigos: CodigosDeExercicio): PropostaAlteracaoGerada {
  const gerada = objeto(valor, 'proposta');
  const tipo = opcao(gerada.tipo, TIPOS_ALTERACAO, 'tipo de alteração');
  exigir(typeof gerada.ficha === 'number', 'ficha da proposta inválida');
  return {
    ficha: gerada.ficha, tipo, justificativa: texto(gerada.justificativa, 'justificativa'),
    ...(tipo === 'adicionar' ? {} : { exercicioId: exercicio(gerada.codigo, codigos) }),
    ...(tipo === 'adicionar' || tipo === 'substituir' ? { novoExercicioId: exercicio(gerada.novoCodigo, codigos) } : {}),
    ...(tipo === 'remover' ? {} : parametros(gerada)),
  };
}

export function lerAvaliacao(conteudo: string, maximoPerguntas: number, codigos: CodigosDeExercicio): RespostaIa<RelatorioAvaliacaoGerado> {
  return envelope(conteudo, maximoPerguntas, ({ pontosFortes, problemas, propostas }) => ({
    pontosFortes: lista(pontosFortes, 'pontos fortes').map((ponto) => texto(ponto, 'ponto forte')),
    problemas: lista(problemas, 'problemas').map((item) => {
      const problema = objeto(item, 'problema');
      return { categoria: opcao(problema.categoria, CATEGORIAS_PROBLEMA, 'categoria de problema'), descricao: texto(problema.descricao, 'problema') };
    }),
    propostas: lista(propostas, 'propostas').map((item) => propostaDeAlteracao(item, codigos)),
  }));
}
