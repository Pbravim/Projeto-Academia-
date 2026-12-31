import { describe, expect, it } from 'vitest';

import { copiaDoRelatorioDoCiclo } from '../../application/plano/copiaDoRelatorioDoCiclo';

import { lerNomeDoBloco } from './marcasDoRelatorio';
import type { BlocoDoRelatorio, RelatorioDoCiclo } from './relatorioDoCiclo';

const nada = { feitos: 0, previstos: 0, cumpridos: 0, percentual: null };
const bloco = (nome: string, extra: Partial<BlocoDoRelatorio> = {}): BlocoDoRelatorio => ({
  id: 'b', nome, objetivo: 'livre', semanaInicial: 1, semanaFinal: 4, series: 0, futuro: false, ...nada, ...extra,
});
const nomesNaCopia = (...blocos: BlocoDoRelatorio[]) => copiaDoRelatorioDoCiclo({
  nome: 'Ciclo', estado: 'em-andamento', inicio: '2027-01-04', fim: null, ate: '2027-01-10', semanasDecorridas: 1, totalSemanas: null,
  aderencia: nada, semanas: [], blocos, totalSeries: 0, volume: [], cargas: [], medidas: [], fotos: [],
} as RelatorioDoCiclo, 'p', 1)!.blocos.map((b) => b.nome);

describe('marcas no nome dos blocos da cópia', () => {
  it.each(['Força ↩', 'Força ↩?', 'Força ⤼', 'Força ⇤', 'Força ⇤3', 'Força ↩ ⤼'])('o nome "%s" do usuário não vira marca', (nome) => {
    expect(nomesNaCopia(bloco(nome))).toEqual(['Força']);
  });

  it('nomes comuns, e símbolos fora do fim com espaço, saem como estavam', () => {
    const nomes = ['Força', 'Semana 4', 'A↩', '↩', 'Ida ↩ volta', 'Pernas ⇤ 2'];
    expect(nomesNaCopia(...nomes.map((nome) => bloco(nome)))).toEqual(nomes);
  });

  it('o corte pelo teto de tamanho não deixa um símbolo virar marca', () => {
    expect(nomesNaCopia(bloco(`${'a'.repeat(253)} ↩resto`))).toEqual(['a'.repeat(253)]);
  });

  it('a marca do app vale por cima do nome já limpo e leva as semanas anteriores', () => {
    const [cortado, semDado] = nomesNaCopia(
      bloco('A ↩?', { comecouAntes: true, semanasAntes: 4 }), bloco('B', { comecouAntes: true }));
    expect([cortado, semDado]).toEqual(['A ⇤4', 'B ⇤']);
    expect(lerNomeDoBloco(cortado)).toEqual({ nome: 'A', marca: 'comecouAntes', semanasAntes: 4 });
    expect(lerNomeDoBloco(semDado)).toEqual({ nome: 'B', marca: 'comecouAntes' });
  });
});
