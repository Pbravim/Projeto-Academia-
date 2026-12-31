import { describe, expect, it } from 'vitest';

import { type BlocoPlano, type Plano, posicaoNoPlano } from './entities/Plano';
import { inicioParaPosicao } from './posicaoDoAluno';

const bloco = (nome: string, ordem: number, semanas: number | null = 4): BlocoPlano =>
  ({ id: nome, nome, ordem, objetivo: 'livre', regra: 'livre', semanas });
const dia = (iso: string) => { const [a, m, d] = iso.split('-').map(Number); return new Date(a, m - 1, d, 12); };
const posicao = (blocos: BlocoPlano[], dataInicio: string, hoje: Date) => {
  const p = posicaoNoPlano({ id: 'p', nome: 'p', dataInicio, blocoAplicadoId: null, blocos } as Plano, hoje)!;
  return [p.bloco.nome, p.semanaNoBloco];
};

describe('inicioParaPosicao', () => {
  // O exemplo da issue: A, B, C de 4 semanas, aluno na semana 6 (B, semana 2); o personal tira o A.
  const semA = [bloco('B', 1), bloco('C', 2)];
  const hoje = dia('2027-02-10');
  const inicio = '2027-01-04';

  it('sem posição o aluno cairia no C; com ela continua no B, semana 2', () => {
    expect(posicao(semA, inicio, hoje)).toEqual(['C', 2]);
    const novo = inicioParaPosicao(semA, { bloco: 0, semana: 2 }, inicio, hoje)!;
    expect(novo).toBe('2027-02-01');
    expect(posicao(semA, novo, hoje)).toEqual(['B', 2]);
  });

  it('mantém o dia em que as semanas viram e o dia dentro da semana', () => {
    // Início numa quarta; hoje é o 7º dia da semana (terça): amanhã vira a semana, como antes.
    const novo = inicioParaPosicao(semA, { bloco: 1, semana: 3 }, '2027-01-06', dia('2027-02-09'))!;
    expect(new Date(`${novo}T12:00:00Z`).getUTCDay()).toBe(3);
    expect(posicao(semA, novo, dia('2027-02-09'))).toEqual(['C', 3]);
    expect(posicao(semA, novo, dia('2027-02-10'))).toEqual(['C', 4]);
  });

  it('bloco sem fim aceita qualquer semana até o teto', () => {
    const blocos = [bloco('B', 1), bloco('Livre', 2, null)];
    const novo = inicioParaPosicao(blocos, { bloco: 1, semana: 30 }, inicio, hoje)!;
    expect(posicao(blocos, novo, hoje)).toEqual(['Livre', 30]);
    expect(inicioParaPosicao(blocos, { bloco: 1, semana: 521 }, inicio, hoje)).toBeNull();
  });

  it('quem passou do fim do plano volta para a posição escolhida', () => {
    const novo = inicioParaPosicao(semA, { bloco: 1, semana: 4 }, '2026-01-05', hoje)!;
    expect(posicao(semA, novo, hoje)).toEqual(['C', 4]);
  });

  it('o dia do começo conta como começado', () => {
    expect(inicioParaPosicao(semA, { bloco: 0, semana: 2 }, '2027-02-10', hoje)).toBe('2027-02-03');
  });

  it.each([
    ['sem data de início', null],
    ['data que não é data', 'ontem'],
    ['começo no futuro', '2027-02-11'],
  ])('ignora: %s', (_caso, dataInicio) => {
    expect(inicioParaPosicao(semA, { bloco: 0, semana: 2 }, dataInicio, hoje)).toBeNull();
  });

  it.each([
    [{ bloco: 2, semana: 1 }], [{ bloco: -1, semana: 1 }], [{ bloco: 0.5, semana: 1 }],
    [{ bloco: 0, semana: 0 }], [{ bloco: 0, semana: 5 }], [{ bloco: 0, semana: 1.5 }],
  ])('ignora posição que não existe nos blocos: %j', (fora) => {
    expect(inicioParaPosicao(semA, fora, inicio, hoje)).toBeNull();
  });

  it('nada é alcançado depois de um bloco sem fim', () => {
    expect(inicioParaPosicao([bloco('Livre', 1, null), bloco('B', 2)], { bloco: 1, semana: 1 }, inicio, hoje)).toBeNull();
  });

  it('conta dias de calendário, sem se perder na virada de ano ou de horário', () => {
    for (const data of ['2027-03-15', '2027-03-29', '2027-10-25', '2027-11-08', '2028-03-01']) {
      const agora = new Date(`${data}T00:30:00`);
      const novo = inicioParaPosicao(semA, { bloco: 1, semana: 1 }, inicio, agora)!;
      expect(posicao(semA, novo, agora)).toEqual(['C', 1]);
      expect(posicao(semA, novo, new Date(`${data}T23:30:00`))).toEqual(['C', 1]);
    }
  });
});
