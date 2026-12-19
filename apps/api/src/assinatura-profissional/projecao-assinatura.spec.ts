import { estadoDaAssinatura, type EventoCobranca, projetarAssinatura, type TipoEventoCobranca } from './projecao-assinatura';

const dia = (n: number) => new Date(Date.UTC(2027, 0, n));
let sequencia = 0;

function evento(
  tipo: TipoEventoCobranca, ocorridoEm: Date, vigencia: [Date, Date] | [null, Date] | [] = [], eventoId?: string,
): EventoCobranca {
  sequencia += 1;
  return {
    provedor: 'teste', eventoId: eventoId ?? `evt-${sequencia}`, userId: 'personal', tipo, ocorridoEm,
    vigenciaInicio: vigencia[0] ?? null, vigenciaFim: vigencia[1] ?? null,
  };
}

function permutacoes<T>(itens: T[]): T[][] {
  if (itens.length <= 1) return [itens];
  return itens.flatMap((item, i) => permutacoes([...itens.slice(0, i), ...itens.slice(i + 1)]).map((resto) => [item, ...resto]));
}

describe('projetarAssinatura', () => {
  it('não projeta assinatura sem eventos', () => {
    expect(projetarAssinatura([])).toBeNull();
    expect(estadoDaAssinatura(null, dia(1))).toBe('sem-assinatura');
  });

  it('a ativação define a vigência trazida pelo evento, sem supor a duração do período', () => {
    const projecao = projetarAssinatura([evento('ATIVACAO', dia(1), [dia(1), dia(18)])]);
    expect(projecao).toMatchObject({ vigenciaInicio: dia(1), vigenciaFim: dia(18), canceladaEm: null, provedor: 'teste' });
    expect(estadoDaAssinatura(projecao, dia(17))).toBe('ativa');
    expect(estadoDaAssinatura(projecao, dia(18))).toBe('expirada');
  });

  it('chega à mesma vigência em qualquer ordem de chegada, com eventos repetidos', () => {
    const ativacao = evento('ATIVACAO', dia(1), [dia(1), dia(31)]);
    const renovacao = evento('RENOVACAO', dia(31), [dia(31), dia(59)]);
    const cancelamento = evento('CANCELAMENTO', dia(40));
    const expiracao = evento('EXPIRACAO', dia(59));
    const restauracao = evento('RESTAURACAO', dia(70), [dia(70), dia(98)]);
    const historia = [ativacao, renovacao, cancelamento, expiracao, restauracao];
    const esperado = projetarAssinatura(historia);
    expect(esperado).toMatchObject({ vigenciaInicio: dia(70), vigenciaFim: dia(98), canceladaEm: null, ultimoEventoEm: dia(70) });

    for (const ordem of permutacoes(historia)) {
      expect(projetarAssinatura([...ordem, ordem[0], ordem[3]])).toEqual(esperado);
    }
  });

  it('uma expiração atrasada não derruba a renovação que ocorreu depois dela', () => {
    const renovacao = evento('RENOVACAO', dia(32), [dia(31), dia(59)]);
    const expiracaoAtrasada = evento('EXPIRACAO', dia(31));
    const ativacao = evento('ATIVACAO', dia(1), [dia(1), dia(31)]);
    const projecao = projetarAssinatura([renovacao, ativacao, expiracaoAtrasada]);
    expect(projecao).toMatchObject({ vigenciaInicio: dia(31), vigenciaFim: dia(59) });
    expect(estadoDaAssinatura(projecao, dia(40))).toBe('ativa');
  });

  it('uma ativação atrasada não reabre a assinatura que expirou depois dela', () => {
    const expiracao = evento('EXPIRACAO', dia(31));
    const ativacaoAtrasada = evento('ATIVACAO', dia(1), [dia(1), dia(31)]);
    const projecao = projetarAssinatura([expiracao, ativacaoAtrasada]);
    expect(projecao).toMatchObject({ vigenciaInicio: dia(1), vigenciaFim: dia(31) });
    expect(estadoDaAssinatura(projecao, dia(31))).toBe('expirada');
  });

  it('o cancelamento mantém o acesso até o fim da vigência adquirida', () => {
    const projecao = projetarAssinatura([
      evento('CANCELAMENTO', dia(10)),
      evento('ATIVACAO', dia(1), [dia(1), dia(31)]),
    ]);
    expect(projecao).toMatchObject({ vigenciaFim: dia(31), canceladaEm: dia(10) });
    expect(estadoDaAssinatura(projecao, dia(20))).toBe('cancelada');
    expect(estadoDaAssinatura(projecao, dia(31))).toBe('expirada');
  });

  it('o cancelamento que traz fim de vigência (estorno) encerra o acesso nessa data', () => {
    const projecao = projetarAssinatura([
      evento('ATIVACAO', dia(1), [dia(1), dia(31)]),
      evento('CANCELAMENTO', dia(10), [null, dia(10)]),
    ]);
    expect(projecao).toMatchObject({ vigenciaFim: dia(10) });
    expect(estadoDaAssinatura(projecao, dia(11))).toBe('expirada');
  });

  it('a renovação depois do cancelamento volta a ser ativa', () => {
    const projecao = projetarAssinatura([
      evento('RENOVACAO', dia(31), [dia(31), dia(59)]),
      evento('CANCELAMENTO', dia(10)),
      evento('ATIVACAO', dia(1), [dia(1), dia(31)]),
    ]);
    expect(projecao?.canceladaEm).toBeNull();
    expect(estadoDaAssinatura(projecao, dia(40))).toBe('ativa');
  });

  it('a expiração usa o fim informado pelo evento e, sem ele, o instante em que ocorreu', () => {
    const base = evento('ATIVACAO', dia(1), [dia(1), dia(31)]);
    expect(projetarAssinatura([base, evento('EXPIRACAO', dia(20), [null, dia(15)])])?.vigenciaFim).toEqual(dia(15));
    expect(projetarAssinatura([base, evento('EXPIRACAO', dia(20))])?.vigenciaFim).toEqual(dia(20));
  });

  it('no mesmo instante, o evento que concede acesso prevalece sobre o que encerra', () => {
    const renovacao = evento('RENOVACAO', dia(31), [dia(31), dia(59)], 'a');
    const expiracao = evento('EXPIRACAO', dia(31), [], 'z');
    const esperado = { vigenciaInicio: dia(31), vigenciaFim: dia(59) };
    expect(projetarAssinatura([renovacao, expiracao])).toMatchObject(esperado);
    expect(projetarAssinatura([expiracao, renovacao])).toMatchObject(esperado);
  });

  it('desempata eventos de mesmo instante e tipo pelo identificador, não pela chegada', () => {
    const primeira = evento('RENOVACAO', dia(31), [dia(31), dia(45)], 'a');
    const segunda = evento('RENOVACAO', dia(31), [dia(31), dia(59)], 'b');
    expect(projetarAssinatura([primeira, segunda])?.vigenciaFim).toEqual(dia(59));
    expect(projetarAssinatura([segunda, primeira])?.vigenciaFim).toEqual(dia(59));
  });

  describe('a expiração nunca alonga a vigência', () => {
    const hora = (n: number, h: number) => new Date(Date.UTC(2027, 0, n, h));

    it('sem fim explícito, não passa do fim antecipado por um cancelamento com estorno', () => {
      const historia = [
        evento('ATIVACAO', dia(1), [dia(1), dia(32)]),
        evento('CANCELAMENTO', dia(5), [null, dia(5)]),
        evento('EXPIRACAO', dia(32)),
      ];
      for (const ordem of permutacoes(historia)) {
        expect(projetarAssinatura(ordem)).toMatchObject({ vigenciaFim: dia(5), canceladaEm: dia(5) });
      }
    });

    it('registrada horas depois do fim da renovação, não concede essas horas', () => {
      const renovacao = evento('RENOVACAO', dia(1), [dia(1), hora(32, 0)]);
      const expiracao = evento('EXPIRACAO', hora(32, 3));
      expect(projetarAssinatura([expiracao, renovacao])?.vigenciaFim).toEqual(hora(32, 0));
      expect(estadoDaAssinatura(projetarAssinatura([renovacao, expiracao]), hora(32, 1))).toBe('expirada');
    });

    it('com fim explícito posterior ao já conhecido, mantém o fim menor', () => {
      const projecao = projetarAssinatura([
        evento('ATIVACAO', dia(1), [dia(1), dia(10)]),
        evento('EXPIRACAO', dia(12), [null, dia(20)]),
      ]);
      expect(projecao?.vigenciaFim).toEqual(dia(10));
    });

    it('ainda antecipa o fim quando ocorre antes dele', () => {
      const projecao = projetarAssinatura([
        evento('ATIVACAO', dia(1), [dia(1), dia(31)]),
        evento('EXPIRACAO', dia(12)),
      ]);
      expect(projecao?.vigenciaFim).toEqual(dia(12));
    });
  });

  describe('ocorridoEm é o instante original do fato', () => {
    const compra = evento('ATIVACAO', dia(1), [dia(1), dia(31)]);
    const cancelamento = evento('CANCELAMENTO', dia(10));

    it('a restauração que traz o instante original da compra preserva o cancelamento posterior', () => {
      const restauracao = evento('RESTAURACAO', dia(1), [dia(1), dia(31)]);
      for (const ordem of permutacoes([compra, cancelamento, restauracao])) {
        const projecao = projetarAssinatura(ordem);
        expect(projecao).toMatchObject({ canceladaEm: dia(10), vigenciaFim: dia(31) });
        expect(estadoDaAssinatura(projecao, dia(20))).toBe('cancelada');
      }
    });

    it('a restauração carimbada com o instante da consulta apagaria o cancelamento — por isso o contrato a proíbe', () => {
      const carimbadaAgora = evento('RESTAURACAO', dia(20), [dia(1), dia(31)]);
      const projecao = projetarAssinatura([compra, cancelamento, carimbadaAgora]);
      expect(projecao?.canceladaEm).toBeNull();
      expect(estadoDaAssinatura(projecao, dia(20))).toBe('ativa');
    });
  });

  it('entre eventos que concedem acesso no mesmo instante, prevalece o de maior fim de vigência', () => {
    const maior = evento('RENOVACAO', dia(31), [dia(31), dia(59)], 'a');
    const menor = evento('RESTAURACAO', dia(31), [dia(31), dia(45)], 'b');
    const outroProvedor = { ...evento('RENOVACAO', dia(31), [dia(31), dia(50)], 'c'), provedor: 'aaa' };
    for (const ordem of permutacoes([maior, menor, outroProvedor])) {
      expect(projetarAssinatura(ordem)).toMatchObject({ vigenciaFim: dia(59), provedor: 'teste' });
    }
  });

  it('sem vigência conhecida, a assinatura conta como expirada', () => {
    const projecao = projetarAssinatura([evento('CANCELAMENTO', dia(10))]);
    expect(projecao).toMatchObject({ vigenciaInicio: null, vigenciaFim: null });
    expect(estadoDaAssinatura(projecao, dia(1))).toBe('expirada');
  });
});
