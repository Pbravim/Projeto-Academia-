import type {
  BlocoPrescrito, ConteudoPlanoPrescrito, DiaDaSemana, DiaDoPlanoPrescrito, ObjetivoBlocoPrescrito, PlanoPrescritoRecebido, PosicaoDoAlunoNoPlano,
  PosicaoDoAlunoRecebida,
  RegraBlocoPrescrito,
} from '@academia/contracts';
import { BadRequestException } from '@nestjs/common';

export const diasDaSemana: readonly DiaDaSemana[] = ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'];
export const objetivosDoBloco: readonly ObjetivoBlocoPrescrito[] = ['hipertrofia', 'forca', 'resistencia', 'deload', 'livre'];
export const regrasDoBloco: readonly RegraBlocoPrescrito[] = ['dupla', 'linear', 'deload', 'livre'];
export const MAXIMO_BLOCOS = 20;
export const MAXIMO_SEMANAS_DO_BLOCO = 52;
/** Teto da semana escolhida num bloco sem fim (10 anos). */
export const MAXIMO_SEMANA_SEM_FIM = 520;

/** O plano como fica guardado: nomes aparados e os sete dias de cada bloco na ordem da semana. */
export function conteudoNormalizado({ nome, blocos }: ConteudoPlanoPrescrito): ConteudoPlanoPrescrito {
  return {
    nome: nome.trim(),
    blocos: blocos.map((bloco) => ({
      nome: bloco.nome.trim(), objetivo: bloco.objetivo, semanas: bloco.semanas, regra: bloco.regra,
      dias: diasDaSemana.map((dia) => ({ dia, prescricaoId: bloco.dias.find((item) => item.dia === dia)?.prescricaoId ?? null })),
    })),
  };
}

/**
 * Regras que atravessam os campos (cada campo, sozinho, já passou pelo DTO): os sete dias de cada
 * bloco, sem repetir, e bloco sem fim só no último lugar, senão os seguintes ficariam inalcançáveis.
 */
export function validarPlano({ blocos }: ConteudoPlanoPrescrito) {
  blocos.forEach((bloco, indice) => {
    // Lista dentro de lista passa pelo DTO sem ser olhada: aqui só vale bloco e dia de verdade.
    const dias: unknown = (bloco as Partial<BlocoPrescrito> | undefined)?.dias;
    if (Array.isArray(bloco) || !Array.isArray(dias) || dias.length !== diasDaSemana.length
      || !diasDaSemana.every((dia) => dias.some((item: { dia?: unknown } | null) => !Array.isArray(item) && item?.dia === dia))) {
      throw new BadRequestException('Envie os sete dias da semana em cada bloco.');
    }
    if (bloco.semanas === null && indice < blocos.length - 1) {
      throw new BadRequestException('Só o último bloco pode ficar sem duração.');
    }
  });
}

/**
 * A posição escolhida precisa existir na versão que está sendo publicada. O DTO só garante que é um
 * objeto: campos, tipos e limites são conferidos aqui.
 */
export function validarPosicao(posicao: PosicaoDoAlunoNoPlano | undefined, { blocos }: ConteudoPlanoPrescrito) {
  if (posicao === undefined) return;
  const { bloco, semana } = posicao;
  if (Object.keys(posicao).some((campo) => campo !== 'bloco' && campo !== 'semana')
    || !Number.isInteger(bloco) || bloco < 0 || bloco >= blocos.length) {
    throw new BadRequestException('Escolha um bloco desta versão para o aluno continuar.');
  }
  if (!Number.isInteger(semana) || semana < 1 || semana > (blocos[bloco].semanas ?? MAXIMO_SEMANA_SEM_FIM)) {
    throw new BadRequestException('Escolha uma semana que exista no bloco.');
  }
}

/**
 * Os blocos mudaram de estrutura em relação à versão anterior? Blocos não têm id, então a comparação
 * é por ordem. Para algum bloco anterior, no índice `i`, vale um destes:
 * 1. não há bloco `i` na versão nova (há menos blocos);
 * 2. o bloco `i` novo tem outra duração em semanas (sem fim é uma duração);
 * 3. o nome do bloco `i` anterior aparece na versão nova num índice onde antes não estava, e o bloco
 *    `i` novo tem outro nome (mudou de lugar).
 * Bloco acrescentado no fim e bloco só renomeado não contam. O painel e o app têm a identidade de
 * cada bloco e esta comparação só tem nomes e durações, então as duas respostas podem divergir nos
 * dois sentidos: blocos iguais em nome e duração trocados entre si passam aqui (a tela os detecta e
 * manda a posição, que é aceita), e renomear um bloco com o nome que outro tinha conta aqui e não na
 * tela — por isso, ao receber `POSICAO_DO_ALUNO_OBRIGATORIA`, ela passa a pedir a posição.
 */
export function mudouEstrutura(anterior: ConteudoPlanoPrescrito['blocos'], nova: ConteudoPlanoPrescrito['blocos']): boolean {
  return anterior.some(({ nome, semanas }, i) => i >= nova.length || nova[i].semanas !== semanas
    || (nova[i].nome.trim() !== nome && nova.some((bloco, j) => bloco.nome.trim() === nome && anterior[j]?.nome !== nome)));
}

/**
 * A posição que a versão nova guarda: a escolhida agora, com origem nela, ou a herdada da anterior,
 * com a origem de antes. Herdada só passa se a estrutura é a mesma; senão o personal precisa escolher,
 * diga o que disser o cliente. Sem posição anterior nada é exigido (clientes sem o campo seguem publicando).
 */
export function posicaoDaVersao(
  anterior: PlanoGuardado, nova: ConteudoPlanoPrescrito, pedida: PosicaoDoAlunoNoPlano | undefined,
): Required<PosicaoDoAlunoRecebida> | undefined {
  if (pedida) return { bloco: pedida.bloco, semana: pedida.semana, desdeVersao: anterior.versao + 1 };
  const herdada = posicaoGuardada(anterior);
  if (!herdada) return undefined;
  const bloco = nova.blocos[herdada.bloco];
  if (mudouEstrutura(conteudoGuardado(anterior).blocos, nova.blocos) || !bloco || herdada.semana > (bloco.semanas ?? MAXIMO_SEMANA_SEM_FIM)) {
    throw new BadRequestException({
      statusCode: 400,
      code: 'POSICAO_DO_ALUNO_OBRIGATORIA',
      message: 'Os blocos mudaram em relação à versão publicada: a versão nova precisa dizer em que bloco e semana o aluno continua.',
    });
  }
  return herdada;
}

export function fichasDoPlano({ blocos }: ConteudoPlanoPrescrito): string[] {
  return [...new Set(blocos.flatMap(({ dias }) => dias.flatMap(({ prescricaoId }) => prescricaoId ? [prescricaoId] : [])))].sort();
}

export const mesmoPlano = (a: ConteudoPlanoPrescrito, b: ConteudoPlanoPrescrito) =>
  JSON.stringify(conteudoNormalizado(a)) === JSON.stringify(conteudoNormalizado(b));

export interface PlanoGuardado {
  id: string; versao: number; vinculoId: string; nomePersonal: string; publicadoEm: Date; nome: string; blocos: unknown;
  posicaoBloco?: number | null; posicaoSemana?: number | null; posicaoDesde?: number | null;
}
export interface FichaDoVinculo { id: string; nome: string | null; estadoRev: number; disponivel: boolean }

export const posicaoGuardada = ({ versao, posicaoBloco, posicaoSemana, posicaoDesde }: PlanoGuardado): Required<PosicaoDoAlunoRecebida> | undefined =>
  (typeof posicaoBloco === 'number' && typeof posicaoSemana === 'number'
    ? { bloco: posicaoBloco, semana: posicaoSemana, desdeVersao: posicaoDesde ?? versao } : undefined);

export const conteudoGuardado = (plano: PlanoGuardado): ConteudoPlanoPrescrito =>
  ({ nome: plano.nome, blocos: plano.blocos as BlocoPrescrito[] });

/** A versão guardada com o estado ATUAL de cada ficha: nome de hoje, revisão de hoje, e o aviso de ficha que saiu. */
export function respostaDoPlano(plano: PlanoGuardado, fichas: ReadonlyMap<string, FichaDoVinculo>): PlanoPrescritoRecebido {
  const dia = ({ dia: nome, prescricaoId }: { dia: DiaDaSemana; prescricaoId: string | null }): DiaDoPlanoPrescrito => {
    if (!prescricaoId) return { dia: nome, prescricaoId: null, nome: null };
    const ficha = fichas.get(prescricaoId);
    if (!ficha?.disponivel || !ficha.nome) return { dia: nome, prescricaoId, nome: ficha?.nome ?? null, indisponivel: true };
    return { dia: nome, prescricaoId, nome: ficha.nome, ...(ficha.estadoRev ? { estadoRev: ficha.estadoRev } : {}) };
  };
  const posicaoDoAluno = posicaoGuardada(plano);
  return {
    ...(posicaoDoAluno ? { posicaoDoAluno } : {}),
    id: plano.id, vinculoId: plano.vinculoId, nomePersonal: plano.nomePersonal, versao: plano.versao,
    publicadoEm: plano.publicadoEm.toISOString(), nome: plano.nome,
    blocos: conteudoGuardado(plano).blocos.map(({ dias, ...bloco }) => ({ ...bloco, dias: dias.map(dia) })),
  };
}
