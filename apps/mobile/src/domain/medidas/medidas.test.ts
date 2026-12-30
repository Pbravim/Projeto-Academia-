import { describe, expect, it } from 'vitest';

import { gorduraCorporal, idadeEm } from './gorduraCorporal';
import { CHAVES_DE_MEDIDA, lerValores, MedidaCorporal, MedidaValidationError } from './medidas';

const DIA = new Date(2026, 11, 30, 10);
const homem = { sexo: 'masculino', nascimento: '1996-06-15' } as const;
const mulher = { sexo: 'feminino', nascimento: '1996-06-15' } as const;

describe('MedidaCorporal', () => {
  it('guarda só o que foi preenchido, com uma casa decimal', () => {
    const medida = MedidaCorporal.create({ id: 'm1', dataRegistro: DIA, valores: { 'circ.cintura': 82.46, 'dobra.triceps': 12 }, observacao: '  em   jejum ' });
    expect(medida.toPrimitives()).toEqual({
      id: 'm1', dataRegistro: DIA.toISOString(), valores: { 'circ.cintura': 82.5, 'dobra.triceps': 12 }, observacao: 'em jejum',
    });
  });

  it('todas as medidas são opcionais, mas ao menos uma é exigida', () => {
    expect(() => MedidaCorporal.create({ id: 'm1', dataRegistro: DIA, valores: {} })).toThrow(MedidaValidationError);
    expect(MedidaCorporal.create({ id: 'm1', dataRegistro: DIA, valores: { 'circ.pescoco': 38 } }).toPrimitives().valores).toEqual({ 'circ.pescoco': 38 });
  });

  it.each([0, -3, 500.1, Number.NaN, Infinity])('recusa valor %s', (valor) => {
    expect(() => MedidaCorporal.create({ id: 'm1', dataRegistro: DIA, valores: { 'circ.cintura': valor } })).toThrow(MedidaValidationError);
  });

  it('valor que arredonda para zero é recusado, em vez de guardado como 0', () => {
    expect(() => MedidaCorporal.create({ id: 'm1', dataRegistro: DIA, valores: { 'dobra.coxa': 0.04 } })).toThrow(MedidaValidationError);
    expect(MedidaCorporal.create({ id: 'm1', dataRegistro: DIA, valores: { 'dobra.coxa': 0.05 } }).toPrimitives().valores).toEqual({ 'dobra.coxa': 0.1 });
  });

  it('observação longa é cortada em 500 caracteres', () => {
    const medida = MedidaCorporal.create({ id: 'm1', dataRegistro: DIA, valores: { 'circ.cintura': 80 }, observacao: 'x'.repeat(900) });
    expect(medida.toPrimitives().observacao).toHaveLength(500);
  });

  it('recusa data futura quando sabe que horas são', () => {
    const amanha = new Date(DIA.getTime() + 86_400_000);
    expect(() => MedidaCorporal.create({ id: 'm1', dataRegistro: amanha, valores: { 'circ.cintura': 80 }, agora: DIA })).toThrow(MedidaValidationError);
  });

  it('tem 14 circunferências (membros dos dois lados) e 7 dobras', () => {
    expect(CHAVES_DE_MEDIDA).toHaveLength(21);
    expect(CHAVES_DE_MEDIDA).toContain('circ.braco_e');
    expect(CHAVES_DE_MEDIDA).toContain('dobra.supra_iliaca');
  });

  it('ao ler de fora, descarta chave desconhecida e valor inválido', () => {
    expect(lerValores({ 'circ.cintura': 80, 'circ.rabo': 10, 'dobra.coxa': '12', 'dobra.peito': -1 })).toEqual({ 'circ.cintura': 80 });
    expect(lerValores(null)).toEqual({});
    expect(lerValores('x')).toEqual({});
  });
});

describe('idade na data da medição', () => {
  it('conta anos completos', () => {
    expect(idadeEm('1996-06-15', DIA)).toBe(30);
    expect(idadeEm('1996-12-31', DIA)).toBe(29);
    expect(idadeEm('1996-12-30', DIA)).toBe(30);
  });

  it('data que não serve dá nulo', () => {
    expect(idadeEm('15/06/1996', DIA)).toBeNull();
    expect(idadeEm('2030-01-01', DIA)).toBeNull();
    expect(idadeEm('1800-01-01', DIA)).toBeNull();
  });
});

describe('percentual de gordura (Jackson-Pollock + Siri)', () => {
  // Valores de referência calculados à parte, com os coeficientes publicados.
  it('3 dobras, homem: peito, abdômen e coxa', () => {
    expect(gorduraCorporal({ 'dobra.peito': 20, 'dobra.abdomen': 20, 'dobra.coxa': 20 }, homem, DIA)).toEqual({ percentual: 17.9, protocolo: 'jp3' });
  });

  it('3 dobras, mulher: tríceps, supra-ilíaca e coxa', () => {
    expect(gorduraCorporal({ 'dobra.triceps': 20, 'dobra.supra_iliaca': 20, 'dobra.coxa': 20 }, mulher, DIA)).toEqual({ percentual: 24.1, protocolo: 'jp3' });
  });

  it('com as 7 dobras preenchidas, usa o protocolo de 7', () => {
    const sete = {
      'dobra.peito': 15, 'dobra.axilar_media': 15, 'dobra.triceps': 15, 'dobra.subescapular': 15,
      'dobra.abdomen': 15, 'dobra.supra_iliaca': 15, 'dobra.coxa': 15,
    };
    expect(gorduraCorporal(sete, homem, DIA)).toEqual({ percentual: 15.3, protocolo: 'jp7' });
    const vinte = Object.fromEntries(Object.keys(sete).map((k) => [k, 20]));
    expect(gorduraCorporal(vinte, { sexo: 'feminino', nascimento: '1986-06-15' }, DIA)).toEqual({ percentual: 27.3, protocolo: 'jp7' });
  });

  it('as dobras do outro sexo não bastam', () => {
    expect(gorduraCorporal({ 'dobra.triceps': 20, 'dobra.supra_iliaca': 20, 'dobra.coxa': 20 }, homem, DIA)).toBeNull();
  });

  it('sem perfil, sem idade válida ou sem dobras, não calcula', () => {
    const dobras = { 'dobra.peito': 20, 'dobra.abdomen': 20, 'dobra.coxa': 20 };
    expect(gorduraCorporal(dobras, null, DIA)).toBeNull();
    expect(gorduraCorporal(dobras, { sexo: 'masculino', nascimento: '' }, DIA)).toBeNull();
    expect(gorduraCorporal({ 'circ.cintura': 80 }, homem, DIA)).toBeNull();
  });

  it('resultado fora do plausível não aparece', () => {
    expect(gorduraCorporal({ 'dobra.peito': 1, 'dobra.abdomen': 1, 'dobra.coxa': 1 }, { sexo: 'masculino', nascimento: '2010-01-01' }, DIA)).toBeNull();
  });
});
