// Montagem e gravação do catálogo global no servidor, separadas do script para testar sem banco.
import { readdir, readFile } from 'node:fs/promises';

const FONTE = new URL('../apps/mobile/src/infrastructure/exercises/seeds/', import.meta.url);
const DATA_DO_CATALOGO = '2024-01-01T00:00:00.000Z';

export function montarLinhas(arquivos) {
  const catalogo = new Map();
  for (const { catalog_version: catalogVersion, exercises } of arquivos) {
    for (const item of exercises) {
      if (catalogo.has(item.id)) throw new Error(`ID duplicado nos seeds: ${item.id}`);
      catalogo.set(item.id, {
        id: item.id,
        name: item.name,
        normalizedName: item.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().replace(/\s+/g, ' ').toLowerCase(),
        groupMuscle: item.group_muscles.join(', '),
        category: item.category,
        equipment: item.equipment,
        mediaOnline: item.media_online,
        mediaLocal: item.media_local,
        musculoAlvo: JSON.stringify(item.musculo_alvo),
        movementPattern: item.movement_pattern,
        stabilizers: JSON.stringify(item.stabilizers),
        executionType: item.execution_type,
        nameVariations: JSON.stringify(item.name_variations),
        primaryEquipment: item.primary_equipment,
        secondaryEquipment: item.secondary_equipment,
        trackingType: item.tracking_type ?? 'reps_load',
        catalogVersion,
        createdAt: DATA_DO_CATALOGO,
        updatedAt: DATA_DO_CATALOGO,
        isCustom: false,
        dirty: false,
      });
    }
  }
  return [...catalogo.values()];
}

export async function lerCatalogoDoRepo() {
  const nomes = (await readdir(FONTE)).filter((nome) => nome.endsWith('.json') && !nome.startsWith('_')).sort();
  return montarLinhas(await Promise.all(nomes.map(async (nome) => JSON.parse(await readFile(new URL(nome, FONTE), 'utf8')))));
}

/** Relógio acertado pela hora do banco: o da máquina que roda o script pode estar errado. */
export async function relogioDoBanco(prisma) {
  const [{ agora }] = await prisma.$queryRaw`SELECT now() AS agora`;
  const diferenca = agora.getTime() - Date.now();
  return () => new Date(Date.now() + diferenca);
}

/**
 * Cria o que falta e atualiza o que está numa versão menor. Todo filtro exige
 * `isCustom: false` e `userId: null`: exercício de usuário nunca é tocado.
 *
 * `serverUpdatedAt` é o que faz a linha chegar a um aparelho já sincronizado (o pull
 * incremental ignora nulos). É lido a cada gravação, não uma vez só: o cursor dos
 * aparelhos só cobre 10 segundos de atraso.
 * `updatedAt` fica como está: no aparelho ele decide contra a edição do usuário.
 */
export async function importarCatalogo(prisma, linhas, agora = () => new Date()) {
  const doCatalogo = { isCustom: false, userId: null };
  const { count: criados } = await prisma.exercise.createMany({
    data: linhas.map((linha) => ({ ...linha, serverUpdatedAt: agora() })),
    skipDuplicates: true,
  });

  let atualizados = 0;
  for (const { id, createdAt, updatedAt, mediaOnline, mediaLocal, ...campos } of linhas) {
    const { count } = await prisma.exercise.updateMany({
      where: { ...doCatalogo, id, catalogVersion: { lt: campos.catalogVersion } },
      data: {
        ...campos,
        // Seed sem mídia não apaga a que o servidor tiver.
        ...(mediaOnline ? { mediaOnline } : {}),
        ...(mediaLocal ? { mediaLocal } : {}),
        serverUpdatedAt: agora(),
      },
    });
    atualizados += count;
  }

  // Importados por uma versão antiga deste script, que não gravava o carimbo.
  const { count: carimbados } = await prisma.exercise.updateMany({
    where: { ...doCatalogo, id: { in: linhas.map((linha) => linha.id) }, serverUpdatedAt: null },
    data: { serverUpdatedAt: agora() },
  });
  return { criados, atualizados, carimbados };
}
