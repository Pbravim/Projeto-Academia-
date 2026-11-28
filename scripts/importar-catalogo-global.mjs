import { readdir, readFile } from 'node:fs/promises';

import { PrismaClient } from '@prisma/client';

const fonte = new URL('../apps/mobile/src/infrastructure/exercises/seeds/', import.meta.url);
const arquivos = (await readdir(fonte)).filter((nome) => nome.endsWith('.json') && !nome.startsWith('_')).sort();
const catalogo = new Map();
const data = '2024-01-01T00:00:00.000Z';

for (const arquivo of arquivos) {
  const { catalog_version: catalogVersion, exercises } = JSON.parse(await readFile(new URL(arquivo, fonte), 'utf8'));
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
      createdAt: data,
      updatedAt: data,
      isCustom: false,
      dirty: false,
    });
  }
}

if (!process.env.DATABASE_URL) throw new Error('Defina DATABASE_URL para a base que receberá o catálogo.');
const prisma = new PrismaClient();
try {
  const { count } = await prisma.exercise.createMany({ data: [...catalogo.values()], skipDuplicates: true });
  console.log(`${count} exercícios globais novos de ${catalogo.size} no catálogo.`);
} finally {
  await prisma.$disconnect();
}
