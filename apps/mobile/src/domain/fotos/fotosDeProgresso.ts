export const POSES = ['frente', 'costas', 'ladoDireito', 'ladoEsquerdo'] as const;
export type Pose = (typeof POSES)[number];

export type OrigemDaFoto = 'camera' | 'galeria';

/** Uma foto por dia e pose; `data` é o dia local em `AAAA-MM-DD`. */
export interface FotoDeProgresso {
  data: string;
  pose: Pose;
  uri: string;
}

/** A câmera foi negada pelo aluno; a tela explica em vez de falhar calada. */
export class FotoSemPermissaoError extends Error {
  constructor() {
    super('Sem permissão para usar a câmera.');
    this.name = 'FotoSemPermissaoError';
  }
}

/** Fotos de progresso guardadas só no aparelho: nunca entram no backup da conta. */
export interface FotosDeProgresso {
  listar(): Promise<FotoDeProgresso[]>;
  /** Devolve `null` quando o aluno desiste na câmera ou na galeria. Substitui a foto do mesmo dia e pose. */
  adicionar(origem: OrigemDaFoto, data: string, pose: Pose): Promise<FotoDeProgresso | null>;
  remover(foto: FotoDeProgresso): Promise<void>;
}

const NOME = new RegExp(`^(\\d{4}-\\d{2}-\\d{2})_(${POSES.join('|')})_(\\d+)\\.jpg$`);

/** O carimbo muda a cada troca, para a imagem antiga não ficar presa no cache de quem exibe. */
export function nomeDoArquivo(data: string, pose: Pose, carimbo: number): string {
  return `${data}_${pose}_${Math.max(0, Math.trunc(carimbo))}.jpg`;
}

export function lerNomeDoArquivo(nome: string): { data: string; pose: Pose; carimbo: number } | null {
  const partes = NOME.exec(nome);
  if (!partes || !diaValido(partes[1])) return null;
  return { data: partes[1], pose: partes[2] as Pose, carimbo: Number(partes[3]) };
}

export function diaValido(data: string): boolean {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(data);
  if (!partes) return false;
  const [ano, mes, dia] = [Number(partes[1]), Number(partes[2]), Number(partes[3])];
  const d = new Date(ano, mes - 1, dia);
  return d.getFullYear() === ano && d.getMonth() === mes - 1 && d.getDate() === dia;
}

/** Dia local de um instante, em `AAAA-MM-DD`. */
export function diaDe(instante: Date): string {
  const dois = (n: number) => String(n).padStart(2, '0');
  return `${instante.getFullYear()}-${dois(instante.getMonth() + 1)}-${dois(instante.getDate())}`;
}

/** Meio-dia local do dia: seguro para formatar sem escorregar de data por fuso. */
export function instanteDoDia(data: string): Date {
  const [ano, mes, dia] = data.split('-').map(Number);
  return new Date(ano, mes - 1, dia, 12);
}
