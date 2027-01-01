import { describe, expect, it } from 'vitest';

import { RegistroPeso } from '../../../domain/peso/entities/RegistroPeso';
import { DataFuturaError } from '../../../domain/peso/errors/DataFuturaError';
import { PesoValidationError } from '../../../domain/peso/errors/PesoValidationError';
import { RegistroPesoNotFoundError } from '../../../domain/peso/errors/RegistroPesoNotFoundError';
import { SQLiteRegistroPesoRepository } from '../../../infrastructure/peso/SQLiteRegistroPesoRepository';
import { createTestDatabase } from '../../../test/db-setup';

import { UpdateRegistroPesoUseCase } from './UpdateRegistroPesoUseCase';

const agora = new Date('2026-05-10T12:00:00.000Z');

/** Banco SQLite real, com as migrações de produção: prova o upsert e a marca de sync. */
async function cenario() {
  const database = createTestDatabase();
  const repository = new SQLiteRegistroPesoRepository(database);
  await repository.save(RegistroPeso.create({
    id: 'peso_1', pesoKg: 80, dataRegistro: new Date('2026-05-03T10:00:00.000Z'), observacao: 'em jejum',
  }));
  await database.run('UPDATE registros_peso SET dirty = 0');
  const useCase = new UpdateRegistroPesoUseCase({ registroPesoRepository: repository, now: () => agora });
  const linhas = () => database.getAll<{ id: string; peso_kg: number; data_registro: string; observacao: string | null; dirty: number }>(
    'SELECT id, peso_kg, data_registro, observacao, dirty FROM registros_peso',
  );
  return { useCase, linhas };
}

describe('UpdateRegistroPesoUseCase', () => {
  it('muda peso, data e observação no mesmo id e marca o registro para sync', async () => {
    const { useCase, linhas } = await cenario();

    const resultado = await useCase.execute({
      id: 'peso_1', pesoKg: 79.4, dataRegistro: new Date('2026-05-02T09:00:00.000Z'), observacao: '  depois do  treino ',
    });

    expect(resultado).toEqual({
      id: 'peso_1', pesoKg: 79.4, dataRegistro: '2026-05-02T09:00:00.000Z', observacao: 'depois do treino',
    });
    expect(await linhas()).toEqual([{
      id: 'peso_1', peso_kg: 79.4, data_registro: '2026-05-02T09:00:00.000Z', observacao: 'depois do treino', dirty: 1,
    }]);
  });

  it('observação vazia apaga a observação', async () => {
    const { useCase, linhas } = await cenario();
    await useCase.execute({ id: 'peso_1', pesoKg: 80, dataRegistro: new Date('2026-05-03T10:00:00.000Z'), observacao: '' });
    expect((await linhas())[0].observacao).toBeNull();
  });

  it('recusa peso inválido e data futura sem alterar o registro', async () => {
    const { useCase, linhas } = await cenario();
    const data = new Date('2026-05-03T10:00:00.000Z');

    await expect(useCase.execute({ id: 'peso_1', pesoKg: 0, dataRegistro: data })).rejects.toBeInstanceOf(PesoValidationError);
    await expect(useCase.execute({ id: 'peso_1', pesoKg: Number.NaN, dataRegistro: data })).rejects.toBeInstanceOf(PesoValidationError);
    await expect(useCase.execute({ id: 'peso_1', pesoKg: 80, dataRegistro: new Date('2026-05-10T12:00:01.000Z') }))
      .rejects.toBeInstanceOf(DataFuturaError);

    expect(await linhas()).toEqual([{
      id: 'peso_1', peso_kg: 80, data_registro: '2026-05-03T10:00:00.000Z', observacao: 'em jejum', dirty: 0,
    }]);
  });

  it('aceita a data exatamente de agora', async () => {
    const { useCase } = await cenario();
    await expect(useCase.execute({ id: 'peso_1', pesoKg: 80, dataRegistro: agora })).resolves.toMatchObject({ id: 'peso_1' });
  });

  it('não cria registro novo quando o id não existe', async () => {
    const { useCase, linhas } = await cenario();
    await expect(useCase.execute({ id: 'outro', pesoKg: 80, dataRegistro: new Date('2026-05-03T10:00:00.000Z') }))
      .rejects.toBeInstanceOf(RegistroPesoNotFoundError);
    expect(await linhas()).toHaveLength(1);
  });
});
