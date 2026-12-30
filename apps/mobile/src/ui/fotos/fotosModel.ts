import { type FotoDeProgresso, type Pose, POSES } from '../../domain/fotos/fotosDeProgresso';

export interface DiaDeFotos {
  data: string;
  fotos: Partial<Record<Pose, FotoDeProgresso>>;
}

/** Dias com foto, do mais recente para o mais antigo. */
export function agruparPorDia(fotos: readonly FotoDeProgresso[]): DiaDeFotos[] {
  const dias = new Map<string, DiaDeFotos>();
  for (const foto of fotos) {
    const dia = dias.get(foto.data) ?? { data: foto.data, fotos: {} };
    dia.fotos[foto.pose] = foto;
    dias.set(foto.data, dia);
  }
  return [...dias.values()].sort((a, b) => b.data.localeCompare(a.data));
}

/** Dias que têm a pose, do mais antigo para o mais recente. */
export function diasComPose(fotos: readonly FotoDeProgresso[], pose: Pose): string[] {
  return fotos.filter((f) => f.pose === pose).map((f) => f.data).sort();
}

/** Poses que dá para comparar: fotografadas em pelo menos dois dias. */
export function posesComparaveis(fotos: readonly FotoDeProgresso[]): Pose[] {
  return POSES.filter((pose) => diasComPose(fotos, pose).length >= 2);
}

export interface Comparacao {
  pose: Pose;
  dias: string[];
  antes: FotoDeProgresso;
  depois: FotoDeProgresso;
}

/**
 * Par a comparar numa pose. Sem escolha (ou com escolha que não existe mais), vai do primeiro
 * dia ao último; devolve `null` quando a pose não tem dois dias.
 */
export function montarComparacao(
  fotos: readonly FotoDeProgresso[],
  pose: Pose,
  escolha: { antes?: string | null; depois?: string | null } = {},
): Comparacao | null {
  const dias = diasComPose(fotos, pose);
  if (dias.length < 2) return null;
  const daPose = new Map(fotos.filter((f) => f.pose === pose).map((f) => [f.data, f]));
  const antes = daPose.get(escolha.antes ?? '') ?? daPose.get(dias[0]);
  const depois = daPose.get(escolha.depois ?? '') ?? daPose.get(dias[dias.length - 1]);
  if (!antes || !depois) return null;
  return { pose, dias, antes, depois };
}
