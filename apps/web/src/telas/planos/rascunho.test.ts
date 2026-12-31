import type { PlanoPrescritoRecebido } from '@academia/contracts';
import { describe, expect, it } from 'vitest';

import {
  adicionarBloco, alterarBloco, DIAS_DA_SEMANA, ehRascunhoDoPlano, errosDoPlano, escolherFicha, montarPlano, moverBloco, mudancasNosBlocos,
  planoVazio, type RascunhoDoPlano, rascunhoDoPlano, removerBloco, totalDeSemanas,
} from './rascunho';

const dois = (): RascunhoDoPlano => adicionarBloco({ ...planoVazio(), nome: ' Ciclo ' });
const nomes = (plano: RascunhoDoPlano) => plano.blocos.map((bloco) => bloco.nome);

describe('corpo do plano', () => {
  it('leva blocos, duração sem fim no último e os sete dias', () => {
    let plano = escolherFicha(dois(), 'b1', 'qua', 'f1');
    plano = alterarBloco(plano, 'b2', { nome: ' Alívio ', objetivo: 'deload', regra: 'deload', semanas: '' });
    expect(errosDoPlano(plano, ['f1'])).toEqual([]);
    const corpo = montarPlano(plano);
    expect(corpo.nome).toBe('Ciclo');
    expect(corpo.blocos.map(({ dias: _dias, ...bloco }) => bloco)).toEqual([
      { nome: 'Bloco 1', objetivo: 'livre', semanas: 4, regra: 'livre' },
      { nome: 'Alívio', objetivo: 'deload', semanas: null, regra: 'deload' },
    ]);
    expect(corpo.blocos[0].dias).toEqual(DIAS_DA_SEMANA.map((dia) => ({ dia, prescricaoId: dia === 'qua' ? 'f1' : null })));
    expect(DIAS_DA_SEMANA).toEqual(['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom']);
  });

  it('o plano publicado volta igual, inclusive a ficha que saiu do ar', () => {
    const publicado = {
      nome: 'Ciclo', versao: 3, blocos: [{
        nome: 'Base', objetivo: 'forca', semanas: null, regra: 'linear',
        dias: DIAS_DA_SEMANA.map((dia) => (dia === 'seg' ? { dia, prescricaoId: 'x', nome: 'A', indisponivel: true } : { dia, prescricaoId: null, nome: null })),
      }],
    } as PlanoPrescritoRecebido;
    const plano = rascunhoDoPlano(publicado);
    expect(plano.versaoBase).toBe(3);
    expect(plano.blocos[0].dias.seg).toBe('x');
    expect(errosDoPlano(plano, [])).toEqual(['Bloco 1 (Base), Seg: a ficha escolhida não está mais disponível. Escolha outra ou marque descanso.']);
  });
});

describe('formato dos campos', () => {
  it.each(['0', '53', '2,5', 'x'])('recusa a duração %s apontando o bloco', (semanas) => {
    const erros = errosDoPlano(alterarBloco(dois(), 'b2', { semanas }), []);
    expect(erros).toEqual(['Bloco 2: a duração é um número inteiro de 1 a 52 semanas, ou vazia.']);
  });

  it('nomes obrigatórios e bloco sem fim só no último', () => {
    const plano = alterarBloco({ ...dois(), nome: '' }, 'b1', { nome: ' ', semanas: '' });
    expect(errosDoPlano(plano, [])).toEqual([
      'Dê um nome ao plano.', 'Bloco 1: dê um nome ao bloco.', 'Bloco 1: só o último bloco pode ficar sem duração.',
    ]);
  });

  it('não publica antes de saber quais fichas existem', () => {
    expect(errosDoPlano(dois(), null)).toEqual(['Aguarde a lista de fichas do aluno.']);
  });
});

describe('nome do bloco no erro', () => {
  it('acompanha a posição quando diz algo a mais', () => {
    expect(errosDoPlano(alterarBloco(dois(), 'b2', { nome: 'Força', semanas: '0' }), [])).toEqual([
      'Bloco 2 (Força): a duração é um número inteiro de 1 a 52 semanas, ou vazia.',
    ]);
  });
});

describe('o que muda nos blocos publicados', () => {
  const bloco = (nome: string) => ({ nome, objetivo: 'livre', semanas: 4, regra: 'livre', dias: [] });
  const publicado = { nome: 'C', versao: 1, blocos: [bloco('Base'), bloco('Força'), bloco('Pico')] } as unknown as PlanoPrescritoRecebido;
  const igual = rascunhoDoPlano(publicado);

  it('nada quando só o conteúdo muda ou um bloco entra no fim', () => {
    expect(mudancasNosBlocos(publicado, adicionarBloco(alterarBloco(igual, 'b1', { nome: 'Outro', regra: 'linear' })))).toEqual([]);
  });

  it('aponta remoção, reordenação e duração', () => {
    expect(mudancasNosBlocos(publicado, removerBloco(igual, 'b1'))).toEqual([
      'Bloco 1 (Base): removido.', 'Bloco 2 (Força): passou da posição 2 para a 1.', 'Bloco 3 (Pico): passou da posição 3 para a 2.',
    ]);
    expect(mudancasNosBlocos(publicado, moverBloco(igual, 'b2', 1))).toHaveLength(2);
    expect(mudancasNosBlocos(publicado, alterarBloco(igual, 'b2', { semanas: '2' }))).toEqual([
      'Bloco 2 (Força): a duração passou de 4 sem. para 2 sem.',
    ]);
  });

  it('um bloco novo não se passa pelo removido', () => {
    expect(mudancasNosBlocos(publicado, adicionarBloco(removerBloco(igual, 'b3')))).toEqual(['Bloco 3 (Pico): removido.']);
  });
});

describe('blocos', () => {
  it('mover troca o bloco inteiro, sem mudar o conteúdo', () => {
    const plano = escolherFicha(dois(), 'b1', 'seg', 'f');
    const movido = moverBloco(plano, 'b1', 1);
    expect(movido.blocos).toEqual([plano.blocos[1], plano.blocos[0]]);
    expect(moverBloco(plano, 'b1', -1)).toBe(plano);
  });

  it('para em 20, não remove o único e não repete chave', () => {
    let plano = planoVazio();
    for (let i = 0; i < 25; i++) plano = adicionarBloco(plano);
    expect(plano.blocos).toHaveLength(20);
    const um = planoVazio();
    expect(removerBloco(um, 'b1')).toBe(um);
    const semOPrimeiro = adicionarBloco(removerBloco(dois(), 'b1'));
    expect(semOPrimeiro.blocos.map((bloco) => bloco.chave)).toEqual(['b2', 'b3']);
    expect(nomes(semOPrimeiro)).toEqual(['Bloco 2', 'Bloco 2']);
  });

  it('soma as semanas, ou nada quando há bloco sem fim', () => {
    expect(totalDeSemanas(dois().blocos)).toBe(8);
    expect(totalDeSemanas(alterarBloco(dois(), 'b2', { semanas: '' }).blocos)).toBeNull();
  });
});

describe('rascunho guardado', () => {
  const [bloco] = planoVazio().blocos;

  it('aceita o formato atual', () => {
    expect(ehRascunhoDoPlano(planoVazio())).toBe(true);
  });

  it.each([
    null, { nome: 1, blocos: [bloco] }, { nome: '', blocos: [] }, { nome: '', blocos: [null] }, { nome: '', blocos: [bloco, bloco] },
    { nome: '', blocos: [{ ...bloco, objetivo: 'x' }] }, { nome: '', blocos: [{ ...bloco, regra: 'x' }] },
    { nome: '', blocos: [{ ...bloco, semanas: 4 }] }, { nome: '', blocos: [{ ...bloco, dias: {} }] },
    { nome: '', blocos: [bloco], versaoBase: '1' }, { nome: '', blocos: [bloco], falha: 2 },
  ])('descarta o estragado %#', (valor) => {
    expect(ehRascunhoDoPlano(valor)).toBe(false);
  });
});
