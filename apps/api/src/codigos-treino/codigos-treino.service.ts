import { randomInt } from 'node:crypto';

import type { CodigoTreino, ExercicioTreinoCompartilhado, TreinoCompartilhado } from '@academia/contracts';
import { BadRequestException, ConflictException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';

/** Sem 0, 1, I, L e O: o código é ditado e digitado. */
export const ALFABETO_CODIGO_TREINO = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const TAMANHO_CODIGO_TREINO = 8;
export const VALIDADE_CODIGO_TREINO_DIAS = 30;
export const LIMITE_CODIGOS_TREINO_ATIVOS = 20;
/** Uma só resposta para código que nunca existiu, venceu, foi cancelado ou é de outra conta. */
export const MENSAGEM_CODIGO_TREINO_INVALIDO = 'Código não encontrado ou vencido.';

const FORMATO = new RegExp(`^[${ALFABETO_CODIGO_TREINO}]{${TAMANHO_CODIGO_TREINO}}$`);
const TENTATIVAS_DE_SORTEIO = 5;
const DIA_MS = 86_400_000;

/** Aceita minúsculas, espaços e hífens (o app mostra em dois grupos); fora do formato, null. */
export function normalizarCodigoTreino(texto: string): string | null {
  const limpo = texto.toUpperCase().replace(/[\s-]/g, '');
  return FORMATO.test(limpo) ? limpo : null;
}

/** Sorteio criptográfico e uniforme (`randomInt` rejeita o viés do módulo). */
export function novoCodigoTreino(sortear: (teto: number) => number = randomInt): string {
  let codigo = '';
  for (let i = 0; i < TAMANHO_CODIGO_TREINO; i += 1) codigo += ALFABETO_CODIGO_TREINO[sortear(ALFABETO_CODIGO_TREINO.length)];
  return codigo;
}

const CAMPOS_DO_EXERCICIO = [
  'nome', 'equipamento', 'seriesAlvo', 'repsAlvo', 'repsMax', 'rirAlvo', 'metodo', 'descansoSegundos', 'grupo',
  'duracaoSegundos', 'distanciaMetros', 'intensidade',
] as const satisfies readonly (keyof ExercicioTreinoCompartilhado)[];

/** Só o que o arquivo de exportação leva, campo a campo: nada mais vai para o banco. */
function conteudoDe(treino: TreinoCompartilhado): TreinoCompartilhado {
  return {
    schema: treino.schema,
    nome: treino.nome,
    ...(treino.objetivo === undefined ? {} : { objetivo: treino.objetivo }),
    exercicios: treino.exercicios.map((exercicio) => Object.fromEntries(
      CAMPOS_DO_EXERCICIO.filter((campo) => exercicio[campo] !== undefined).map((campo) => [campo, exercicio[campo]]),
    ) as unknown as ExercicioTreinoCompartilhado),
  };
}

function exigirFaixas(treino: TreinoCompartilhado): void {
  const fora = treino.exercicios.findIndex(({ repsAlvo, repsMax }) => repsAlvo !== undefined && repsMax !== undefined && repsMax < repsAlvo);
  if (fora >= 0) throw new BadRequestException(`exercicios.${fora}.repsMax não pode ser menor que repsAlvo.`);
}

@Injectable()
export class CodigosTreinoService {
  constructor(private readonly prisma: PrismaService) {}

  /** Guarda uma cópia do treino como está agora e devolve o código dela. */
  async gerar(donoId: string, treino: TreinoCompartilhado, agora = new Date()): Promise<CodigoTreino> {
    exigirFaixas(treino);
    const conteudo = conteudoDe(treino);
    const expiraEm = new Date(agora.getTime() + VALIDADE_CODIGO_TREINO_DIAS * DIA_MS);
    return this.prisma.$transaction(async (tx) => {
      // Uma geração por conta de cada vez: sem a trava, dois pedidos juntos passariam do limite.
      // NO KEY: não segura as checagens de chave estrangeira das outras tabelas da conta.
      await tx.$queryRaw`SELECT 1 FROM "users" WHERE "id" = ${donoId} FOR NO KEY UPDATE`;
      // Só os vencidos da própria conta, que a trava já serializa: sem disputa entre contas.
      await tx.codigoTreino.deleteMany({ where: { donoId, expiraEm: { lte: agora } } });
      if (await tx.codigoTreino.count({ where: { donoId } }) >= LIMITE_CODIGOS_TREINO_ATIVOS) {
        throw new ConflictException(`Você já tem ${LIMITE_CODIGOS_TREINO_ATIVOS} códigos ativos. Cancele um para gerar outro.`);
      }
      for (let tentativa = 0; tentativa < TENTATIVAS_DE_SORTEIO; tentativa += 1) {
        const codigo = novoCodigoTreino();
        // skipDuplicates: código repetido não aborta a transação, só não insere.
        const { count } = await tx.codigoTreino.createMany({
          data: [{ codigo, donoId, conteudo: conteudo as unknown as Prisma.InputJsonValue, criadoEm: agora, expiraEm }],
          skipDuplicates: true,
        });
        if (count) return { codigo, nome: conteudo.nome, criadoEm: agora.toISOString(), expiraEm: expiraEm.toISOString() };
      }
      throw new ServiceUnavailableException('Não foi possível gerar o código agora. Tente de novo.');
    });
  }

  /** Os códigos ainda válidos de quem os gerou, do mais novo para o mais antigo. */
  async listar(donoId: string, agora = new Date()): Promise<CodigoTreino[]> {
    const linhas = await this.prisma.codigoTreino.findMany({
      where: { donoId, expiraEm: { gt: agora } }, orderBy: [{ criadoEm: 'desc' }, { codigo: 'asc' }],
    });
    return linhas.map((linha) => ({
      codigo: linha.codigo,
      nome: (linha.conteudo as unknown as TreinoCompartilhado).nome,
      criadoEm: linha.criadoEm.toISOString(),
      expiraEm: linha.expiraEm.toISOString(),
    }));
  }

  /** O treino guardado, para qualquer conta que tenha o código. Não diz de quem é. */
  async abrir(texto: string, agora = new Date()): Promise<TreinoCompartilhado> {
    const codigo = normalizarCodigoTreino(texto);
    const linha = codigo && await this.prisma.codigoTreino.findFirst({ where: { codigo, expiraEm: { gt: agora } } });
    if (!linha) throw new NotFoundException(MENSAGEM_CODIGO_TREINO_INVALIDO);
    return linha.conteudo as unknown as TreinoCompartilhado;
  }

  /** Só o dono cancela; a cópia é apagada. */
  async cancelar(donoId: string, texto: string): Promise<void> {
    const codigo = normalizarCodigoTreino(texto);
    const apagados = codigo ? (await this.prisma.codigoTreino.deleteMany({ where: { codigo, donoId } })).count : 0;
    if (!apagados) throw new NotFoundException(MENSAGEM_CODIGO_TREINO_INVALIDO);
  }
}
