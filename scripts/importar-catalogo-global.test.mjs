// Testes do import do catálogo no servidor: `node --test scripts/importar-catalogo-global.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { importarCatalogo, lerCatalogoDoRepo, montarLinhas, relogioDoBanco } from './importar-catalogo-global-lib.mjs';

const item = (extra = {}) => ({
  id: 'seed-1', name: 'Extensão  Nova', name_variations: ['Antigo'], group_muscles: ['Peito', 'Triceps'], category: 'Composto',
  equipment: null, primary_equipment: null, secondary_equipment: null, movement_pattern: null, musculo_alvo: ['x'],
  stabilizers: [], execution_type: null, media_online: null, media_local: null, ...extra,
});
const arquivo = (versao, ...exercises) => ({ catalog_version: versao, exercises });
const AGORA = new Date('2026-12-31T12:00:00.000Z');

/** Prisma de mentira: só o que o script usa, com os filtros de igualdade, `in` e `lt`. */
function prismaFalso(iniciais = []) {
  const linhas = new Map(iniciais.map((l) => [l.id, { userId: null, serverUpdatedAt: null, isCustom: false, ...l }]));
  const bate = (linha, where) => Object.entries(where).every(([campo, v]) => {
    if (v === null || typeof v !== 'object') return linha[campo] === v;
    if (v.in) return v.in.includes(linha[campo]);
    return linha[campo] < v.lt;
  });
  return {
    linhas,
    exercise: {
      async createMany({ data, skipDuplicates }) {
        assert.equal(skipDuplicates, true);
        const novas = data.filter((l) => !linhas.has(l.id));
        for (const l of novas) linhas.set(l.id, { userId: null, ...l });
        return { count: novas.length };
      },
      async updateMany({ where, data }) {
        const alvo = [...linhas.values()].filter((l) => bate(l, where));
        for (const l of alvo) Object.assign(l, data);
        return { count: alvo.length };
      },
    },
  };
}
const importar = (prisma, linhas, agora = AGORA) => importarCatalogo(prisma, linhas, () => agora);

test('exercício novo entra com serverUpdatedAt, para chegar a quem já sincronizou', async () => {
  const prisma = prismaFalso();
  assert.deepEqual(await importar(prisma, montarLinhas([arquivo(2, item())])), { criados: 1, atualizados: 0, carimbados: 0 });
  const linha = prisma.linhas.get('seed-1');
  assert.equal(linha.serverUpdatedAt, AGORA);
  assert.equal(linha.normalizedName, 'extensao nova');
  assert.equal(linha.groupMuscle, 'Peito, Triceps');
});

test('versão maior no arquivo atualiza nome e sinônimos, sem mexer em updatedAt nem apagar mídia', async () => {
  const prisma = prismaFalso([{ id: 'seed-1', name: 'Antigo', catalogVersion: 1, updatedAt: 'u', createdAt: 'c', mediaOnline: 'https://m', mediaLocal: 'a.gif' }]);
  assert.deepEqual(await importar(prisma, montarLinhas([arquivo(2, item())])), { criados: 0, atualizados: 1, carimbados: 0 });
  const linha = prisma.linhas.get('seed-1');
  assert.equal(linha.name, 'Extensão  Nova');
  assert.equal(linha.nameVariations, '["Antigo"]');
  assert.equal(linha.catalogVersion, 2);
  assert.equal(linha.serverUpdatedAt, AGORA);
  assert.deepEqual([linha.updatedAt, linha.createdAt, linha.mediaOnline, linha.mediaLocal], ['u', 'c', 'https://m', 'a.gif']);
});

test('mesma versão já importada sem serverUpdatedAt só recebe o carimbo; rodar de novo não muda nada', async () => {
  const prisma = prismaFalso([{ id: 'seed-1', name: 'Como está', catalogVersion: 2 }]);
  const linhas = montarLinhas([arquivo(2, item())]);
  assert.deepEqual(await importar(prisma, linhas), { criados: 0, atualizados: 0, carimbados: 1 });
  assert.equal(prisma.linhas.get('seed-1').name, 'Como está');

  const antes = structuredClone(prisma.linhas);
  assert.deepEqual(await importar(prisma, linhas, new Date('2027-01-01')), { criados: 0, atualizados: 0, carimbados: 0 });
  assert.deepEqual(prisma.linhas, antes);
});

test('não rebaixa linha mais nova nem toca exercício de usuário', async () => {
  const iniciais = [
    { id: 'seed-1', name: 'Mais nova', catalogVersion: 9, serverUpdatedAt: AGORA },
    { id: 'seed-2', name: 'Do usuário', catalogVersion: 0, isCustom: true, userId: 'u1' },
    { id: 'seed-3', name: 'Com dono', catalogVersion: 0, userId: 'u1' },
    { id: 'outro', name: 'Fora do catálogo', catalogVersion: 0 },
  ];
  const prisma = prismaFalso(iniciais);
  const antes = structuredClone(prisma.linhas);
  const linhas = montarLinhas([arquivo(2, item(), item({ id: 'seed-2' }), item({ id: 'seed-3' }))]);
  assert.deepEqual(await importar(prisma, linhas), { criados: 0, atualizados: 0, carimbados: 0 });
  assert.deepEqual(prisma.linhas, antes);
});

test('ID repetido entre arquivos é erro', () => {
  assert.throws(() => montarLinhas([arquivo(1, item()), arquivo(1, item())]), /ID duplicado nos seeds: seed-1/);
});

test('os seeds do repo montam o catálogo inteiro, com os nomes novos', async () => {
  const linhas = await lerCatalogoDoRepo();
  assert.ok(linhas.length >= 530);
  assert.equal(linhas.find((l) => l.id === 'seed-ex-038').name, 'Mesa Flexora');
});

test('o carimbo segue a hora do banco, mesmo com o relógio da máquina errado', async () => {
  const doBanco = new Date(Date.now() - 3_600_000);
  const agora = await relogioDoBanco({ $queryRaw: async () => [{ agora: doBanco }] });
  const diferenca = agora().getTime() - doBanco.getTime();
  assert.ok(diferenca >= 0 && diferenca < 5_000, `diferença de ${diferenca} ms`);
});
