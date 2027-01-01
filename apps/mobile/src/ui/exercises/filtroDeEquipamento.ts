import { normalizeText } from '../../shared/utils/normalizeText';

// Grafias diferentes do mesmo equipamento no catálogo e no que o usuário digita.
const SINONIMOS: Record<string, string> = { halter: 'haltere', halteres: 'haltere' };

export interface OpcaoDeEquipamento {
  chave: string;
  /** Texto gravado mais usado entre as grafias; a tela o traduz com `metadataLabel`. */
  valor: string;
}

/**
 * Chave de comparação do equipamento. A junção é feita na leitura, e não nos
 * dados, para valer também nos exercícios que o usuário criou.
 */
export function chaveDeEquipamento(valor: string | null): string {
  const normalizado = normalizeText(valor ?? '');
  return SINONIMOS[normalizado] ?? normalizado;
}

export function opcoesDeEquipamento(valores: (string | null)[]): OpcaoDeEquipamento[] {
  const usos = new Map<string, number>();
  for (const valor of valores) if (valor) usos.set(valor, (usos.get(valor) ?? 0) + 1);

  const porChave = new Map<string, string>();
  const totais = new Map<string, number>();
  for (const [valor, total] of usos) {
    const chave = chaveDeEquipamento(valor);
    const atual = porChave.get(chave);
    totais.set(chave, (totais.get(chave) ?? 0) + total);
    if (chave && (atual === undefined || total > usos.get(atual)!)) porChave.set(chave, valor);
  }
  // Os mais usados primeiro: em ordem alfabética o filtro começava em "Air bike" (#273 B6).
  return [...porChave].map(([chave, valor]) => ({ chave, valor }))
    .sort((a, b) => totais.get(b.chave)! - totais.get(a.chave)! || a.chave.localeCompare(b.chave));
}
