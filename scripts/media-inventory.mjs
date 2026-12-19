#!/usr/bin/env node
// Inventário de mídia do catálogo de exercícios (#30).
//
// Uso: node scripts/media-inventory.mjs [--check]
//   (sem flag) regrava docs/exercises/media-inventory.md e imprime o resumo.
//   --check    não grava; sai com 1 se o arquivo versionado estiver desatualizado.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  extrairChavesDeAssets,
  extrairMidiaDasMigrations,
  montarInventario,
  renderizarMarkdown,
} from './media-inventory-lib.mjs';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MOBILE = join(RAIZ, 'apps/mobile/src');
export const CAMINHOS = {
  seeds: join(MOBILE, 'infrastructure/exercises/seeds'),
  migrations: join(MOBILE, 'infrastructure/persistence/sqlite/migrations.ts'),
  gifAssets: join(MOBILE, 'ui/exercises/components/gifAssets.ts'),
  thumbAssets: join(MOBILE, 'ui/exercises/components/thumbAssets.ts'),
  saida: join(RAIZ, 'docs/exercises/media-inventory.md'),
};

const ler = (caminho) => readFileSync(caminho, 'utf8');

/** Lê os arquivos do repo e devolve o inventário (arquivos de seed em ordem alfabética). */
export function gerarInventarioDoRepo(caminhos = CAMINHOS) {
  const seeds = readdirSync(caminhos.seeds)
    .filter((nome) => nome.endsWith('.json') && !nome.startsWith('_'))
    .sort()
    .map((arquivo) => ({
      arquivo,
      exercises: JSON.parse(ler(join(caminhos.seeds, arquivo))).exercises,
    }));
  return montarInventario({
    seeds,
    midiaMigrations: extrairMidiaDasMigrations(ler(caminhos.migrations)),
    chavesGif: extrairChavesDeAssets(ler(caminhos.gifAssets)),
    chavesThumb: extrairChavesDeAssets(ler(caminhos.thumbAssets)),
  });
}

function resumo(inv) {
  return [
    `Exercícios (seeds): ${inv.total}`,
    `Com mídia: ${inv.comMidia}`,
    `Sem mídia: ${inv.semMidia}`,
    `GIFs no pacote: ${inv.totalGifs} (sem exercício apontando: ${inv.gifsOrfaos.length})`,
    `Thumbs no pacote: ${inv.totalThumbs}`,
    `Ponteiros mortos: ${inv.ponteirosMortos.length}`,
    `Com GIF mas sem thumb: ${inv.semThumb.length}`,
    'Por grupo (total / com / sem):',
    ...inv.grupos.map((g) => `  ${g.grupo}: ${g.total} / ${g.comMidia} / ${g.semMidia}`),
  ].join('\n');
}

function main(argv) {
  const inv = gerarInventarioDoRepo();
  const markdown = renderizarMarkdown(inv);
  console.log(resumo(inv));
  if (argv.includes('--check')) {
    let atual = null;
    try {
      atual = ler(CAMINHOS.saida).replace(/\r\n/g, '\n');
    } catch (erro) {
      if (erro.code !== 'ENOENT') throw erro;
    }
    if (atual !== markdown) {
      console.error('docs/exercises/media-inventory.md desatualizado — rode node scripts/media-inventory.mjs');
      return 1;
    }
    console.log('docs/exercises/media-inventory.md em dia.');
    return 0;
  }
  writeFileSync(CAMINHOS.saida, markdown, 'utf8');
  console.log('Gravado: docs/exercises/media-inventory.md');
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main(process.argv.slice(2)));
}
