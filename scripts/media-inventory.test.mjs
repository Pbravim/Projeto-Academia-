// Testes do inventário de mídia (#30): `node --test scripts/media-inventory.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  compararIds,
  extrairChavesDeAssets,
  extrairMidiaDasMigrations,
  montarInventario,
  normalizarNome,
  renderizarMarkdown,
} from './media-inventory-lib.mjs';
import { CAMINHOS, gerarInventarioDoRepo } from './media-inventory.mjs';

const MIGRATIONS = `
export const MIGRATIONS = [
  \`INSERT OR IGNORE INTO exercises (id, name, normalized_name, group_muscle) VALUES
  ('seed-ex-001', 'Supino Reto', 'supino reto', 'Peito, Triceps'),
  ('seed-ex-002', 'Pullover',    'pullover',    'Costas'),
  ('seed-ex-003', 'Flexao de Braco', 'flexao de braco', 'Peito');\`,
  \`ALTER TABLE exercises ADD COLUMN media_local TEXT;\`,
  \`INSERT OR IGNORE INTO exercises (id, name, normalized_name, group_muscle, media_local, musculo_alvo) VALUES
  ('gif-ex-001', 'Rosca d''agua', 'rosca d''agua', 'Biceps', 'BICEPS (1)/rosca, (a).gif', 'biceps'),
  ('gif-ex-002', 'Sem gif',       'sem gif',       'Biceps', NULL,                        'biceps'),
  ('seed-ex-001', 'Ignorado',     'ignorado',      'Peito',  'NAO/usar.gif',              'peitoral');
  UPDATE exercises SET media_local = 'PEITO/supino.gif' WHERE id = 'seed-ex-001' AND media_local IS NULL;
  UPDATE exercises SET media_local = 'PEITO/outro.gif'  WHERE id = 'seed-ex-001' AND media_local IS NULL;
  UPDATE exercises SET media_local = 'PEITO/flexao.gif' WHERE id = 'seed-ex-003' AND media_local IS NULL;
  UPDATE exercises SET media_local = 'COSTAS/pull.gif'  WHERE id = 'seed-ex-002' AND media_local IS NULL\`,
  \`DELETE FROM treino_exercicios WHERE exercicio_id IN ('seed-ex-001');
   DELETE FROM exercises WHERE id IN ('seed-ex-002');\`,
];`;

const ex = (id, name, grupos, extra = {}) => ({ id, name, group_muscles: grupos, ...extra });

function inventarioBase(seeds) {
  return montarInventario({
    seeds,
    midiaMigrations: extrairMidiaDasMigrations(MIGRATIONS),
    chavesGif: ['PEITO/supino.gif', 'PEITO/flexao.gif', 'BICEPS (1)/rosca, (a).gif', 'ORFAO/x.gif'],
    chavesThumb: ['PEITO/supino.gif', 'PEITO/flexao.gif'],
  });
}

const SEEDS = [
  {
    arquivo: 'b.json',
    exercises: [
      ex('seed-ex-100', 'Novo sem midia', ['Peito', 'Ombros']),
      ex('seed-ex-001', 'Supino Reto com Barra', ['Peito']),
    ],
  },
  {
    arquivo: 'a.json',
    exercises: [
      ex('gif-ex-001', "Rosca d'agua", ['Biceps']),
      ex('gif-ex-002', 'Sem gif', ['Biceps']),
      ex('seed-ex-002', 'Pullover', ['Costas']),
      ex('seed-ex-045', 'Flexão  de Braço', ['Peito']),
      ex('seed-ex-101', 'Online', ['Cardio'], { media_online: 'https://exemplo.test/a.webp' }),
      ex('seed-ex-102', 'Chave morta', ['Cardio'], { media_local: 'NAO/existe.gif' }),
      ex('seed-ex-103', 'Sem grupo', []),
    ],
  },
];

test('extrairChavesDeAssets lê só as chaves do mapa, com aspas escapadas', () => {
  const fonte = `// 'comentario': require('x')  <- linha de comentário não casa (não começa com aspas)
export const gifAssets: Record<string, number> = {
  'A (1)/um.gif': require('../../assets/gifs/A (1)/um.gif'),
  'B/d\\'agua.gif': require('../../assets/gifs/B/dagua.gif'),
};`;
  assert.deepEqual(extrairChavesDeAssets(fonte), ['A (1)/um.gif', "B/d'agua.gif"]);
});

test('extrairMidiaDasMigrations reproduz INSERT OR IGNORE, UPDATE condicional e DELETE', () => {
  const linhas = extrairMidiaDasMigrations(MIGRATIONS);
  assert.deepEqual([...linhas.keys()].sort(), ['gif-ex-001', 'gif-ex-002', 'seed-ex-001', 'seed-ex-003']);
  // INSERT OR IGNORE repetido não sobrescreve; o 1º UPDATE "IS NULL" vence o 2º.
  assert.deepEqual(linhas.get('seed-ex-001'), { nomeNormalizado: 'supino reto', mediaLocal: 'PEITO/supino.gif' });
  // Aspas dobradas, vírgula e parênteses dentro de literal SQL.
  assert.deepEqual(linhas.get('gif-ex-001'), {
    nomeNormalizado: "rosca d'agua",
    mediaLocal: 'BICEPS (1)/rosca, (a).gif',
  });
  assert.equal(linhas.get('gif-ex-002').mediaLocal, null);
  // DELETE FROM exercises remove a linha; DELETE de outra tabela não.
  assert.equal(linhas.has('seed-ex-002'), false);
});

test('tupla SQL sem fechamento é erro, não leitura parcial', () => {
  assert.throws(
    () => extrairMidiaDasMigrations("INSERT INTO exercises (id, media_local) VALUES ('a', 'b.gif'"),
    /sem fechamento/,
  );
});

test('normalizarNome e compararIds', () => {
  assert.equal(normalizarNome('  Flexão   de Braço '), 'flexao de braco');
  const ids = ['seed-ex-100', 'seed-ex-9', 'gif-ex-020', 'seed-ex-010', 'outro', 'gif-ex-3'];
  assert.deepEqual(ids.sort(compararIds), [
    'gif-ex-3',
    'gif-ex-020',
    'outro',
    'seed-ex-9',
    'seed-ex-010',
    'seed-ex-100',
  ]);
});

test('montarInventario classifica cada exercício e soma por grupo primário', () => {
  const inv = inventarioBase(SEEDS);
  const status = Object.fromEntries(inv.exercicios.map((e) => [e.id, e.status]));
  assert.deepEqual(status, {
    'gif-ex-001': 'local',
    'gif-ex-002': 'sem_midia',
    'seed-ex-001': 'local',
    'seed-ex-002': 'sem_midia', // linha apagada pela migration: o seed reinsere sem mídia
    'seed-ex-045': 'local', // reaproveita seed-ex-003 pelo nome normalizado
    'seed-ex-100': 'sem_midia',
    'seed-ex-101': 'online',
    'seed-ex-102': 'ponteiro_morto',
    'seed-ex-103': 'sem_midia',
  });
  assert.deepEqual([inv.total, inv.comMidia, inv.semMidia], [9, 4, 5]);
  assert.deepEqual(inv.grupos, [
    { grupo: '(sem grupo)', total: 1, comMidia: 0, semMidia: 1 },
    { grupo: 'Biceps', total: 2, comMidia: 1, semMidia: 1 },
    { grupo: 'Cardio', total: 2, comMidia: 1, semMidia: 1 },
    { grupo: 'Costas', total: 1, comMidia: 0, semMidia: 1 },
    { grupo: 'Peito', total: 3, comMidia: 2, semMidia: 1 },
  ]);
  assert.deepEqual(
    inv.semMidiaLista.map((e) => e.id),
    ['gif-ex-002', 'seed-ex-002', 'seed-ex-100', 'seed-ex-102', 'seed-ex-103'],
  );
  assert.deepEqual(inv.ponteirosMortos.map((e) => e.id), ['seed-ex-102']);
  assert.deepEqual(inv.semThumb.map((e) => e.id), ['gif-ex-001']);
  assert.deepEqual(inv.gifsOrfaos, ['ORFAO/x.gif']);
  assert.deepEqual(inv.reaproveitados.map((e) => [e.id, e.reaproveitaId]), [['seed-ex-045', 'seed-ex-003']]);
  assert.deepEqual([inv.foraDosSeeds, inv.foraComMidia], [[], 0]);
});

test('mídia do seed não sobrescreve linha que já existe nas migrations', () => {
  const inv = inventarioBase([
    {
      arquivo: 'a.json',
      exercises: [ex('gif-ex-002', 'Sem gif', ['Biceps'], { media_local: 'PEITO/supino.gif' })],
    },
  ]);
  assert.equal(inv.exercicios[0].status, 'sem_midia');
  // seed-ex-001, seed-ex-003 e gif-ex-001 ficam só nas migrations, todos com GIF no pacote.
  assert.deepEqual(inv.foraDosSeeds, ['gif-ex-001', 'seed-ex-001', 'seed-ex-003']);
  assert.equal(inv.foraComMidia, 3);
});

test('mídia custom (file://) conta como mídia local', () => {
  const inv = inventarioBase([
    { arquivo: 'a.json', exercises: [ex('seed-ex-200', 'Custom', ['Peito'], { media_local: 'file:///x.gif' })] },
  ]);
  assert.equal(inv.exercicios[0].status, 'local');
});

test('id duplicado entre seeds é erro', () => {
  const dup = [{ arquivo: 'a.json', exercises: [ex('x-1', 'A', ['Peito']), ex('x-1', 'B', ['Peito'])] }];
  assert.throws(() => inventarioBase(dup), /Id duplicado nos seeds: x-1/);
});

test('saída é determinística: não depende da ordem dos assets nem tem data', () => {
  const a = renderizarMarkdown(inventarioBase(SEEDS));
  const b = renderizarMarkdown(
    montarInventario({
      seeds: SEEDS,
      midiaMigrations: extrairMidiaDasMigrations(MIGRATIONS),
      chavesGif: ['ORFAO/x.gif', 'BICEPS (1)/rosca, (a).gif', 'PEITO/flexao.gif', 'PEITO/supino.gif'],
      chavesThumb: ['PEITO/flexao.gif', 'PEITO/supino.gif'],
    }),
  );
  assert.equal(a, b);
  assert.doesNotMatch(a, /\d{4}-\d{2}-\d{2}/);
  assert.ok(a.endsWith('\n') && !a.endsWith('\n\n'));
});

test('renderizarMarkdown traz totais, tabela por grupo e a lista de ids sem mídia', () => {
  const md = renderizarMarkdown(inventarioBase(SEEDS));
  assert.match(md, /\| Exercícios no catálogo \(seeds\) \| 9 \|/);
  assert.match(md, /\| Com mídia \| 4 \(44,4%\) \|/);
  assert.match(md, /\| Sem mídia \| 5 \(55,6%\) \|/);
  assert.match(md, /\| Peito \| 3 \| 2 \| 1 \|/);
  assert.match(md, /\| \*\*Total\*\* \| 9 \| 4 \| 5 \|/);
  assert.match(md, /### Peito \(1\)\n\n\| Id \| Nome \| Seed \|\n\| --- \| --- \| --- \|\n\| seed-ex-100 \| Novo sem midia \| b\.json \|/);
  assert.match(md, /\| seed-ex-102 \| Chave morta \| NAO\/existe\.gif \|/);
  assert.match(md, /- `ORFAO\/x\.gif`/);
  assert.match(md, /\| seed-ex-045 \| Flexão {2}de Braço \| seed-ex-003 \| sim \|/);
  // Grupo sem pendência não vira seção vazia.
  assert.doesNotMatch(md, /### .*\(0\)/);
});

test('catálogo vazio não divide por zero', () => {
  const inv = montarInventario({ seeds: [], midiaMigrations: new Map(), chavesGif: [], chavesThumb: [] });
  assert.match(renderizarMarkdown(inv), /\| Com mídia \| 0 \(0,0%\) \|/);
});

test('docs/exercises/media-inventory.md está em dia com os seeds do repo', () => {
  const inv = gerarInventarioDoRepo();
  assert.equal(inv.total, inv.comMidia + inv.semMidia);
  assert.equal(inv.semMidiaLista.length, inv.semMidia);
  assert.equal(
    inv.grupos.reduce((s, g) => s + g.semMidia, 0),
    inv.semMidia,
  );
  const versionado = readFileSync(CAMINHOS.saida, 'utf8').replace(/\r\n/g, '\n');
  assert.equal(versionado, renderizarMarkdown(inv));
});
