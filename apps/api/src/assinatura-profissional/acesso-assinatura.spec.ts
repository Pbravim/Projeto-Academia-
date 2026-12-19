import {
  acessoDaAssinaturaDaConta, acessoDaAssinaturaDoVinculo, AssinaturaSuspensaException, atendimentoSuspenso,
  exigirAssinaturaParaAtender, exigirAssinaturaParaNovosVinculos, novosVinculosSuspensos,
} from './acesso-assinatura';
import { PRAZO_TOLERANCIA_DIAS } from './oferta-assinatura-profissional';
import { acessoDaAssinatura, fimDaTolerancia } from './projecao-assinatura';

const DIA = 24 * 60 * 60 * 1_000;
const vigenciaInicio = new Date('2027-02-01T12:00:00.000Z');
const vigenciaFim = new Date('2027-03-01T12:00:00.000Z');
const assinatura = { vigenciaInicio, vigenciaFim };
/** Instante a `dias` do fim da vigência, deslocado em `ms`. */
const apos = (dias: number, ms = 0) => new Date(vigenciaFim.getTime() + dias * DIA + ms);

type Linha = Partial<typeof assinatura> | { vigenciaInicio: null; vigenciaFim: Date };
/** Cliente falso: cada linha sai com `agora`, o relógio do BANCO lido na mesma consulta. */
function banco(linhasSemRelogio: Linha[], agora: Date = new Date()) {
  const linhas = linhasSemRelogio.map((linha) => ({ ...linha, agora }));
  const sql: string[] = [];
  const valores: unknown[] = [];
  const $queryRaw = jest.fn((partes: TemplateStringsArray, ...args: unknown[]) => {
    sql.push(partes.join('?'));
    valores.push(...args);
    return Promise.resolve(linhas);
  });
  return { db: { $queryRaw } as never, sql, valores };
}

describe('acesso derivado da Assinatura profissional', () => {
  it('lê o prazo de tolerância da configuração da oferta', () => {
    expect(fimDaTolerancia(vigenciaFim)).toEqual(apos(PRAZO_TOLERANCIA_DIAS));
    expect(PRAZO_TOLERANCIA_DIAS).toBe(7);
  });

  it('fica vigente até o instante anterior ao fim da vigência', () => {
    expect(acessoDaAssinatura(assinatura, apos(-10))).toBe('vigente');
    expect(acessoDaAssinatura(assinatura, apos(0, -1))).toBe('vigente');
  });

  it('entra em tolerância no fim da vigência e nela permanece durante todo o sétimo dia', () => {
    expect(acessoDaAssinatura(assinatura, apos(0))).toBe('em-tolerancia');
    expect(acessoDaAssinatura(assinatura, apos(6))).toBe('em-tolerancia');
    // Último instante do dia 7 da tolerância.
    expect(acessoDaAssinatura(assinatura, apos(PRAZO_TOLERANCIA_DIAS, -1))).toBe('em-tolerancia');
  });

  it('entra em consulta no primeiro instante do oitavo dia e ali fica até renovar', () => {
    expect(acessoDaAssinatura(assinatura, apos(PRAZO_TOLERANCIA_DIAS))).toBe('em-consulta');
    expect(acessoDaAssinatura(assinatura, apos(8))).toBe('em-consulta');
    expect(acessoDaAssinatura(assinatura, apos(400))).toBe('em-consulta');
  });

  it('a renovação (novo fim de vigência) restabelece o acesso vigente', () => {
    const renovada = { vigenciaInicio: apos(30), vigenciaFim: apos(60) };
    expect(acessoDaAssinatura(renovada, apos(31))).toBe('vigente');
  });

  it('quem nunca teve vigência concedida segue sem assinatura, mesmo com projeção de evento avulso', () => {
    expect(acessoDaAssinatura(null, apos(400))).toBe('sem-assinatura');
    expect(acessoDaAssinatura(undefined, apos(400))).toBe('sem-assinatura');
    // Expiração ou cancelamento sem ativação anterior: projeção existe, mas nunca houve vigência.
    expect(acessoDaAssinatura({ vigenciaInicio: null, vigenciaFim }, apos(400))).toBe('sem-assinatura');
    expect(acessoDaAssinatura({ vigenciaInicio, vigenciaFim: null }, apos(400))).toBe('sem-assinatura');
    // Linha de outra consulta devolvida por engano não vira assinatura.
    expect(acessoDaAssinatura({}, apos(400))).toBe('sem-assinatura');
  });

  it('suspende novos vínculos na tolerância e o atendimento só na consulta', () => {
    expect(['sem-assinatura', 'vigente', 'em-tolerancia', 'em-consulta'].map((a) => novosVinculosSuspensos(a as never)))
      .toEqual([false, false, true, true]);
    expect(['sem-assinatura', 'vigente', 'em-tolerancia', 'em-consulta'].map((a) => atendimentoSuspenso(a as never)))
      .toEqual([false, false, false, true]);
  });
});

describe('leitura da assinatura para os gates', () => {
  it('consulta a assinatura da conta pelo cliente recebido', async () => {
    const { db, sql, valores } = banco([assinatura], apos(1));
    await expect(acessoDaAssinaturaDaConta(db, 'personal-1')).resolves.toBe('em-tolerancia');
    expect(sql[0]).toContain('FROM assinaturas_profissionais WHERE user_id = ?');
    // O prazo é contado pelo relógio do banco, lido na mesma consulta.
    expect(sql[0]).toContain('clock_timestamp() AS agora');
    expect(valores).toEqual(['personal-1']);
  });

  it('ignora o relógio do processo: vale o do banco', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] }).setSystemTime(apos(400));
    try {
      await expect(acessoDaAssinaturaDaConta(banco([assinatura], apos(0, -1)).db, 'p')).resolves.toBe('vigente');
      await expect(acessoDaAssinaturaDoVinculo(banco([assinatura], apos(1)).db, 'v')).resolves.toBe('em-tolerancia');
    } finally { jest.useRealTimers(); }
  });

  it('conta sem linha de assinatura não é restringida', async () => {
    await expect(acessoDaAssinaturaDaConta(banco([], apos(400)).db, 'personal-1')).resolves.toBe('sem-assinatura');
  });

  it('consulta a assinatura do personal a partir do vínculo', async () => {
    const { db, sql, valores } = banco([assinatura], apos(8));
    await expect(acessoDaAssinaturaDoVinculo(db, 'vinculo-1')).resolves.toBe('em-consulta');
    expect(sql[0]).toContain('JOIN assinaturas_profissionais a ON a.user_id = v.personal_id');
    expect(valores).toEqual(['vinculo-1']);
    expect(sql[0]).toContain('clock_timestamp() AS agora');
    await expect(acessoDaAssinaturaDoVinculo(banco([], apos(8)).db, 'vinculo-1')).resolves.toBe('sem-assinatura');
  });

  describe('nas fronteiras do prazo', () => {
    afterEach(() => jest.useRealTimers());
    const em = (agora: Date) => jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] }).setSystemTime(agora);

    it('o atendimento passa na tolerância e é recusado com erro tipado na consulta', async () => {
      em(apos(PRAZO_TOLERANCIA_DIAS, -1));
      await expect(exigirAssinaturaParaAtender(banco([assinatura]).db, 'p')).resolves.toBeUndefined();
      em(apos(PRAZO_TOLERANCIA_DIAS));
      const erro = await exigirAssinaturaParaAtender(banco([assinatura]).db, 'p').catch((e: unknown) => e);
      expect(erro).toBeInstanceOf(AssinaturaSuspensaException);
      expect((erro as AssinaturaSuspensaException).getStatus()).toBe(403);
      expect((erro as AssinaturaSuspensaException).getResponse()).toEqual({
        statusCode: 403, code: 'ASSINATURA_EM_CONSULTA', message: expect.stringContaining('modo de consulta'),
      });
    });

    it('novos vínculos passam com assinatura vigente ou sem assinatura e exigem renovação depois', async () => {
      em(apos(0, -1));
      await expect(exigirAssinaturaParaNovosVinculos(banco([assinatura]).db, 'p')).resolves.toBeUndefined();
      em(apos(400));
      await expect(exigirAssinaturaParaNovosVinculos(banco([]).db, 'p')).resolves.toBeUndefined();
      em(apos(0));
      await expect(exigirAssinaturaParaNovosVinculos(banco([assinatura]).db, 'p')).rejects.toMatchObject({
        code: 'ASSINATURA_EXIGE_RENOVACAO', status: 403,
      });
      em(apos(PRAZO_TOLERANCIA_DIAS));
      await expect(exigirAssinaturaParaNovosVinculos(banco([assinatura]).db, 'p')).rejects.toMatchObject({
        code: 'ASSINATURA_EM_CONSULTA', status: 403,
      });
    });
  });
});
