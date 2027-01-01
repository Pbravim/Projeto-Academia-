import { Exercise } from '../../domain/exercises/entities/Exercise';
import type { ExerciseRepository } from '../../domain/exercises/repositories/ExerciseRepository';
import { normalizeText } from '../../shared/utils/normalizeText';

export interface SeedExerciseEntry {
  id: string;
  name: string;
  name_variations: string[];
  group_muscles: string[];
  category: string;
  equipment: string | null;
  primary_equipment: string | null;
  secondary_equipment: string | null;
  movement_pattern: string | null;
  musculo_alvo: string[];
  stabilizers: string[];
  execution_type: 'Unilateral' | 'Bilateral' | 'Can Be Both' | null;
  equivalent_alternatives: string[];
  muscle_group_alternatives: string[];
  media_local?: string | null;
  media_online?: string | null;
  tracking_type?: 'reps_load' | 'cardio' | 'hold' | 'reps_only';
}

export interface SeedFile {
  catalog_version: number;
  exercises: SeedExerciseEntry[];
}

export class ExerciseSeedLoader {
  constructor(private readonly repository: ExerciseRepository) {}

  async loadSeedFile(seed: SeedFile): Promise<void> {
    await this.loadSeedFiles([seed]);
  }

  /**
   * Carrega em duas fases: primeiro TODOS os exercícios, depois TODAS as
   * alternativas. As alternativas têm FK para exercises(id) e referenciam
   * exercícios adiante no mesmo arquivo e em outros arquivos — em fase única
   * a primeira referência "para frente" derruba o seeding inteiro.
   *
   * Instalações antigas podem ter o mesmo nome sob OUTRO id. Se for de um catálogo
   * legado, o seed reaproveita essa linha e as alternativas são remapeadas para ela.
   * Se for um exercício do usuário, o repositório grava o do catálogo com outro nome.
   */
  async loadSeedFiles(seeds: SeedFile[]): Promise<void> {
    // id do seed -> id efetivo no banco (difere quando o nome já existe sob outro id)
    const idMap = new Map<string, string>();
    // entries cujo alvo é um exercício custom: não recebem alternativas do seed
    const customBlocked = new Set<string>();
    const doCatalogo = new Map<string, { entry: SeedExerciseEntry; versao: number }>();
    for (const seed of seeds) {
      for (const entry of seed.exercises) doCatalogo.set(entry.id, { entry, versao: seed.catalog_version });
    }

    const carregar = async (entry: SeedExerciseEntry, versao: number): Promise<void> => {
      if (idMap.has(entry.id)) return;
      const existing = await this.repository.findById(entry.id);
      if (existing && existing.toPrimitives().isCustom) {
        idMap.set(entry.id, entry.id);
        customBlocked.add(entry.id);
        return;
      }

      let donoDoNome = existing ? null : await this.repository.findByNormalizedName(normalizeText(entry.name));
      const outroDoCatalogo = donoDoNome && doCatalogo.get(donoDoNome.toPrimitives().id);
      if (outroDoCatalogo && !donoDoNome?.toPrimitives().isCustom) {
        // O usuário deu a outro exercício do catálogo o nome deste, que é novo:
        // carregar o outro primeiro devolve o nome dele e libera este.
        await carregar(outroDoCatalogo.entry, outroDoCatalogo.versao);
        donoDoNome = await this.repository.findByNormalizedName(normalizeText(entry.name));
      }
      const dono = donoDoNome?.toPrimitives();
      const targetId = dono && !dono.isCustom ? dono.id : entry.id;

      await this.repository.upsertCatalogExercise(paraExercicio(entry, targetId, versao), [], []);
      if (dono?.isCustom && !(await this.repository.findById(entry.id))) {
        idMap.set(entry.id, dono.id);
        customBlocked.add(entry.id);
        return;
      }
      idMap.set(entry.id, targetId);
    };

    for (const { entry, versao } of doCatalogo.values()) await carregar(entry, versao);

    // Referência pendurada (id fora de todos os seeds e ausente no banco)
    // é ignorada em vez de derrubar o seeding — já houve exercícios removidos
    // do catálogo cujas referências ficaram para trás.
    const resolveRef = async (id: string): Promise<string | null> => {
      const mapped = idMap.get(id);
      if (mapped) return mapped;
      return (await this.repository.findById(id)) !== null ? id : null;
    };

    for (const seed of seeds) {
      for (const entry of seed.exercises) {
        if (customBlocked.has(entry.id)) continue;
        const sourceId = idMap.get(entry.id);
        if (!sourceId) continue;
        for (const altId of entry.equivalent_alternatives) {
          const target = await resolveRef(altId);
          if (target && target !== sourceId) {
            await this.repository.addEquivalentAlternativa(sourceId, target);
          }
        }
        for (const altId of entry.muscle_group_alternatives) {
          const target = await resolveRef(altId);
          if (target && target !== sourceId) {
            await this.repository.addMuscleGroupAlternativa(sourceId, target);
          }
        }
      }
    }
  }
}

function paraExercicio(entry: SeedExerciseEntry, id: string, catalogVersion: number): Exercise {
  return Exercise.restore({
    id,
    name: entry.name,
    normalizedName: normalizeText(entry.name),
    groupMuscles: entry.group_muscles,
    category: entry.category,
    equipment: entry.equipment,
    loadUnit: 'kg',
    isCustom: false,
    createdAt: '2024-01-01T00:00:00.000Z',
    updatedAt: new Date().toISOString(),
    mediaOnline: entry.media_online ?? null,
    mediaLocal: entry.media_local ?? null,
    musculoAlvo: entry.musculo_alvo,
    movementPattern: entry.movement_pattern,
    stabilizers: entry.stabilizers,
    executionType: entry.execution_type,
    nameVariations: entry.name_variations,
    primaryEquipment: entry.primary_equipment,
    secondaryEquipment: entry.secondary_equipment,
    catalogVersion,
    trackingType: entry.tracking_type ?? 'reps_load',
  });
}
