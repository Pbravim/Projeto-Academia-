import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { LIMITE_EXERCICIOS_TREINO_COMPARTILHADO, TreinoCompartilhadoDto } from './codigos-treino.dto';

const base = () => ({
  schema: 'projeto-academia/treino@1', nome: 'Treino A',
  exercicios: [{ nome: 'Supino reto', seriesAlvo: 3, repsAlvo: 8, repsMax: 12, rirAlvo: 2, metodo: 'drop_set', descansoSegundos: 90, grupo: 'A' }],
});
/** As mesmas opções do ValidationPipe global. */
const erros = async (corpo: unknown) => {
  const dto = plainToInstance(TreinoCompartilhadoDto, corpo);
  return { dto, erros: await validate(dto, { whitelist: true, forbidNonWhitelisted: true }) };
};

describe('TreinoCompartilhadoDto', () => {
  it('aceita o arquivo de exportação e normaliza os espaços dos textos', async () => {
    const { dto, erros: achados } = await erros({ ...base(), nome: '  Treino   A ', objetivo: ' Força ' });
    expect(achados).toEqual([]);
    expect(dto).toMatchObject({ nome: 'Treino A', objetivo: 'Força' });
  });

  it.each([
    ['schema de outra versão', { schema: 'projeto-academia/treino@2' }],
    ['nome curto', { nome: 'A' }],
    ['nome longo', { nome: 'x'.repeat(201) }],
    ['objetivo longo', { objetivo: 'x'.repeat(2001) }],
    ['nome com caractere nulo', { nome: 'Treino\u0000A' }],
    ['nome com metade de par substituto', { nome: 'Treino \ud83d' }],
    ['lista de exercícios dentro de lista', { exercicios: [[{ nome: 'Supino' }]] }],
    ['exercício que não é objeto', { exercicios: ['Supino'] }],
    ['sem exercícios', { exercicios: [] }],
    ['exercícios demais', { exercicios: Array.from({ length: LIMITE_EXERCICIOS_TREINO_COMPARTILHADO + 1 }, () => ({ nome: 'Supino' })) }],
    ['campo fora do arquivo', { dono: 'u-1' }],
  ])('recusa %s', async (_caso, troca) => {
    expect((await erros({ ...base(), ...troca })).erros).not.toEqual([]);
  });

  it.each([
    ['nome vazio', { nome: ' ' }],
    ['séries zero', { seriesAlvo: 0 }],
    ['repetições fracionadas', { repsAlvo: 8.5 }],
    ['repetições acima do teto', { repsMax: 1000 }],
    ['reserva acima de 5', { rirAlvo: 6 }],
    ['método desconhecido', { metodo: 'bi_set' }],
    ['descanso negativo', { descansoSegundos: -1 }],
    ['duração infinita', { duracaoSegundos: Number.POSITIVE_INFINITY }],
    ['carga registrada (campo fora do arquivo)', { cargaKg: 80 }],
    ['texto no lugar de número', { seriesAlvo: '3' }],
  ])('recusa exercício com %s', async (_caso, troca) => {
    expect((await erros({ ...base(), exercicios: [{ ...base().exercicios[0], ...troca }] })).erros).not.toEqual([]);
  });

  it('aceita objetivo longo (o app não limita) e nome com emoji', async () => {
    expect((await erros({ ...base(), nome: 'Treino 💪', objetivo: 'x'.repeat(2000) })).erros).toEqual([]);
  });

  it('exercício só com o nome é válido (os demais campos são opcionais)', async () => {
    expect((await erros({ ...base(), exercicios: [{ nome: 'Corrida' }] })).erros).toEqual([]);
  });
});
