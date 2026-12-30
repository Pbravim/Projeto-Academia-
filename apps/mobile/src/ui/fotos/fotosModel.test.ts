import { describe, expect, it } from 'vitest';

import type { FotoDeProgresso, Pose } from '../../domain/fotos/fotosDeProgresso';

import { agruparPorDia, diasComPose, montarComparacao, posesComparaveis } from './fotosModel';

const foto = (data: string, pose: Pose): FotoDeProgresso => ({ data, pose, uri: `file:///${data}_${pose}.jpg` });

const FOTOS = [
  foto('2026-10-01', 'frente'), foto('2026-10-01', 'costas'),
  foto('2026-12-01', 'frente'),
  foto('2026-11-01', 'frente'), foto('2026-11-01', 'ladoDireito'),
];

describe('fotosModel', () => {
  it('agrupa por dia, do mais recente ao mais antigo', () => {
    const dias = agruparPorDia(FOTOS);
    expect(dias.map((d) => d.data)).toEqual(['2026-12-01', '2026-11-01', '2026-10-01']);
    expect(Object.keys(dias[2].fotos).sort()).toEqual(['costas', 'frente']);
    expect(dias[1].fotos.ladoDireito?.uri).toBe('file:///2026-11-01_ladoDireito.jpg');
    expect(agruparPorDia([])).toEqual([]);
  });

  it('lista os dias de uma pose em ordem crescente', () => {
    expect(diasComPose(FOTOS, 'frente')).toEqual(['2026-10-01', '2026-11-01', '2026-12-01']);
    expect(diasComPose(FOTOS, 'ladoEsquerdo')).toEqual([]);
  });

  it('só é comparável a pose com dois dias ou mais', () => {
    expect(posesComparaveis(FOTOS)).toEqual(['frente']);
    expect(posesComparaveis([foto('2026-10-01', 'costas')])).toEqual([]);
  });

  it('sem escolha, compara o primeiro dia com o último', () => {
    const c = montarComparacao(FOTOS, 'frente');
    expect(c?.antes.data).toBe('2026-10-01');
    expect(c?.depois.data).toBe('2026-12-01');
    expect(c?.dias).toHaveLength(3);
  });

  it('respeita a escolha e cai no padrão quando o dia escolhido não existe mais', () => {
    expect(montarComparacao(FOTOS, 'frente', { antes: '2026-11-01' })?.antes.data).toBe('2026-11-01');
    expect(montarComparacao(FOTOS, 'frente', { depois: '2026-11-01' })?.depois.data).toBe('2026-11-01');
    const c = montarComparacao(FOTOS, 'frente', { antes: '2025-01-01', depois: '2025-01-02' });
    expect([c?.antes.data, c?.depois.data]).toEqual(['2026-10-01', '2026-12-01']);
  });

  it('pose com menos de dois dias não tem comparação', () => {
    expect(montarComparacao(FOTOS, 'costas')).toBeNull();
    expect(montarComparacao(FOTOS, 'ladoEsquerdo')).toBeNull();
  });
});
