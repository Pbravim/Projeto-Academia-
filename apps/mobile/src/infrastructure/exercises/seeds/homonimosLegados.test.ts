// As migrations trazem exercícios que não estão nos seeds. Um seed com o mesmo nome de um deles
// vira o mesmo exercício com dois IDs: o aparelho reaproveita a linha antiga e, quando o servidor
// envia a outra, o usuário vê os dois. Dê outro nome ao exercício novo.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, it } from 'vitest';

import { normalizeText } from '../../../shared/utils/normalizeText';
import { createTestDatabase } from '../../../test/db-setup';

/** O mesmo exercício com dois IDs, anterior a este teste. Ver catalog-maintenance.md §14. Não acrescente. */
const CONHECIDOS = ['seed-ex-045 = seed-ex-007'];

it('nenhum seed tem o nome de um exercício que só existe nas migrations', async () => {
  const seeds = readdirSync(__dirname)
    .filter((f) => f.endsWith('.json') && !f.startsWith('_'))
    .flatMap((f) => (JSON.parse(readFileSync(join(__dirname, f), 'utf8')) as { exercises: { id: string; name: string }[] }).exercises);
  const ids = new Set(seeds.map((e) => e.id));
  const legados = (await createTestDatabase().getAll<{ id: string; normalized_name: string }>(
    'SELECT id, normalized_name FROM exercises WHERE is_custom = 0 AND deleted_at IS NULL',
  )).filter((e) => !ids.has(e.id));
  expect(legados.length).toBeGreaterThan(0);

  const homonimos = seeds.flatMap((s) => legados
    .filter((l) => l.normalized_name === normalizeText(s.name))
    .map((l) => `${s.id} = ${l.id}`));

  expect(homonimos).toEqual(CONHECIDOS);
});
