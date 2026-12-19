import { OFERTA_ASSINATURA_PROFISSIONAL } from './oferta-assinatura-profissional';
import {
  blocoVigente, capacidadeComBlocos, concedeVagas, type EventoBlocoAdicional, projetarBlocos, type TipoEventoBlocoAdicional,
} from './projecao-blocos-adicionais';

const DIA = 24 * 60 * 60 * 1_000;
const base = new Date('2027-03-01T12:00:00.000Z');
const dia = (n: number) => new Date(base.getTime() + n * DIA);
let sequencia = 0;

function evento(blocoId: string, tipo: TipoEventoBlocoAdicional, ocorridoEm: Date, vigencia: (Date | null)[] = []): EventoBlocoAdicional {
  sequencia += 1;
  return {
    provedor: 'teste', eventoId: `evento-${sequencia}`, userId: 'personal-1', blocoId, tipo, ocorridoEm,
    vigenciaInicio: vigencia[0] ?? null, vigenciaFim: vigencia[1] ?? null,
  };
}

const permutacoes = <T>(itens: T[]): T[][] => itens.length <= 1
  ? [itens]
  : itens.flatMap((item, i) => permutacoes([...itens.slice(0, i), ...itens.slice(i + 1)]).map((resto) => [item, ...resto]));

const vigentes = (eventos: EventoBlocoAdicional[], agora: Date) => projetarBlocos(eventos).filter((bloco) => blocoVigente(bloco, agora)).length;

describe('projeção dos blocos adicionais', () => {
  it('só contratação e renovação concedem vagas', () => {
    expect((['CONTRATACAO', 'RENOVACAO', 'CANCELAMENTO', 'EXPIRACAO'] as const).map(concedeVagas)).toEqual([true, true, false, false]);
  });

  it('cada bloco tem a sua projeção, com a vigência da última concessão', () => {
    const blocos = projetarBlocos([
      evento('bloco-a', 'CONTRATACAO', dia(0), [dia(0), dia(30)]),
      evento('bloco-b', 'CONTRATACAO', dia(5), [dia(5), dia(35)]),
      evento('bloco-a', 'RENOVACAO', dia(30), [dia(30), dia(60)]),
    ]);
    expect(blocos).toEqual([
      { provedor: 'teste', blocoId: 'bloco-a', vigenciaInicio: dia(30), vigenciaFim: dia(60), canceladoEm: null, ultimoEventoEm: dia(30) },
      { provedor: 'teste', blocoId: 'bloco-b', vigenciaInicio: dia(5), vigenciaFim: dia(35), canceladoEm: null, ultimoEventoEm: dia(5) },
    ]);
  });

  it('chega à mesma projeção em qualquer ordem de chegada e com eventos repetidos', () => {
    const historia = [
      evento('bloco-a', 'CONTRATACAO', dia(0), [dia(0), dia(30)]),
      evento('bloco-a', 'RENOVACAO', dia(30), [dia(30), dia(60)]),
      evento('bloco-a', 'CANCELAMENTO', dia(40)),
      evento('bloco-b', 'CONTRATACAO', dia(10), [dia(10), dia(40)]),
    ];
    const porBloco = (eventos: EventoBlocoAdicional[]) => Object.fromEntries(projetarBlocos(eventos).map((bloco) => [bloco.blocoId, bloco]));
    const esperado = porBloco(historia);
    expect(esperado['bloco-a']).toMatchObject({ vigenciaFim: dia(60), canceladoEm: dia(40) });
    for (const ordem of permutacoes(historia)) {
      expect(porBloco([...ordem, ordem[0], ordem[2]])).toEqual(esperado);
    }
  });

  it('duas confirmações distintas do mesmo bloco contam um bloco só', () => {
    const eventos = [
      evento('bloco-a', 'CONTRATACAO', dia(0), [dia(0), dia(30)]),
      evento('bloco-a', 'CONTRATACAO', dia(0), [dia(0), dia(30)]),
      evento('bloco-a', 'RENOVACAO', dia(1), [dia(0), dia(30)]),
    ];
    expect(projetarBlocos(eventos)).toHaveLength(1);
    expect(vigentes(eventos, dia(2))).toBe(1);
  });

  it('o mesmo identificador de bloco em provedores diferentes são blocos diferentes', () => {
    const outro = { ...evento('bloco-a', 'CONTRATACAO', dia(0), [dia(0), dia(30)]), provedor: 'outro' };
    expect(vigentes([evento('bloco-a', 'CONTRATACAO', dia(0), [dia(0), dia(30)]), outro], dia(2))).toBe(2);
  });

  it('o bloco vale do instante concedido até o fim da vigência, exclusive', () => {
    const eventos = [evento('bloco-a', 'CONTRATACAO', dia(0), [dia(0), dia(30)])];
    expect(vigentes(eventos, dia(1))).toBe(1);
    expect(vigentes(eventos, new Date(dia(30).getTime() - 1))).toBe(1);
    expect(vigentes(eventos, dia(30))).toBe(0);
  });

  it('cancelar a renovação mantém o bloco até o fim do período pago; o estorno o encerra na data informada', () => {
    const contratacao = evento('bloco-a', 'CONTRATACAO', dia(0), [dia(0), dia(30)]);
    const cancelado = [contratacao, evento('bloco-a', 'CANCELAMENTO', dia(10))];
    expect(vigentes(cancelado, dia(20))).toBe(1);
    expect(vigentes(cancelado, dia(30))).toBe(0);

    const estornado = [evento('bloco-a', 'CANCELAMENTO', dia(10), [null, dia(10)]), contratacao];
    expect(vigentes(estornado, dia(20))).toBe(0);
  });

  it('a expiração encerra o bloco; atrasada e anterior à renovação, não o derruba', () => {
    const contratacao = evento('bloco-a', 'CONTRATACAO', dia(0), [dia(0), dia(30)]);
    expect(vigentes([evento('bloco-a', 'EXPIRACAO', dia(15)), contratacao], dia(20))).toBe(0);

    const renovacao = evento('bloco-a', 'RENOVACAO', dia(30), [dia(30), dia(60)]);
    expect(vigentes([renovacao, evento('bloco-a', 'EXPIRACAO', dia(29)), contratacao], dia(45))).toBe(1);
  });

  it('cancelamento ou expiração avulsos, sem contratação conhecida, não criam bloco vigente', () => {
    const avulsos = [evento('bloco-a', 'CANCELAMENTO', dia(1), [null, dia(50)]), evento('bloco-b', 'EXPIRACAO', dia(1), [null, dia(50)])];
    expect(projetarBlocos(avulsos)).toHaveLength(2);
    expect(vigentes(avulsos, dia(2))).toBe(0);
  });

  it('a capacidade soma as vagas da oferta às de cada bloco vigente, sempre a partir da configuração', () => {
    const { assinatura, blocoAdicional } = OFERTA_ASSINATURA_PROFISSIONAL;
    expect(capacidadeComBlocos(0)).toBe(assinatura.vagas);
    expect(capacidadeComBlocos(3)).toBe(assinatura.vagas + 3 * blocoAdicional.vagas);
  });
});
