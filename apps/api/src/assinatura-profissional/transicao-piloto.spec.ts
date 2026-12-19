import {
  acessoDaAssinaturaDaConta, acessoDaAssinaturaDoVinculo, exigirAssinaturaParaAtender, exigirAssinaturaParaNovosVinculos,
} from './acesso-assinatura';
import { PRAZO_TOLERANCIA_DIAS } from './oferta-assinatura-profissional';
import { fimDaTolerancia } from './projecao-assinatura';
import {
  lancamentoPublicoDoAmbiente, transicaoDoPiloto, transicaoPilotoDaConta, transicaoPilotoDoVinculo, VARIAVEL_LANCAMENTO_PUBLICO,
} from './transicao-piloto';

const DIA = 24 * 60 * 60 * 1_000;
const lancamento = new Date('2027-05-03T12:00:00.000Z');
/** Instante a `dias` do lançamento público, deslocado em `ms`. */
const apos = (dias: number, ms = 0) => new Date(lancamento.getTime() + dias * DIA + ms);
const limite = apos(PRAZO_TOLERANCIA_DIAS);

interface Cenario { assinatura?: { vigenciaInicio: Date | null; vigenciaFim: Date | null }; participante?: boolean; agora: Date }

/** Banco falso que responde por tabela: a linha (ou não) da assinatura e a participação no piloto, ambas com o relógio do BANCO. */
function banco({ assinatura, participante = true, agora }: Cenario) {
  const sql: string[] = [];
  const valores: unknown[] = [];
  const $queryRaw = jest.fn((partes: TemplateStringsArray, ...args: unknown[]) => {
    const texto = partes.join('?');
    sql.push(texto);
    valores.push(...args);
    if (texto.includes('liberacoes_piloto_profissional')) return Promise.resolve([{ participante, agora }]);
    return Promise.resolve(assinatura ? [{ ...assinatura, agora }] : []);
  });
  return { db: { $queryRaw } as never, sql, valores, $queryRaw };
}

describe('data do lançamento público', () => {
  it('ausente ou vazia, o piloto continua como está', () => {
    expect(lancamentoPublicoDoAmbiente(undefined)).toBeNull();
    expect(lancamentoPublicoDoAmbiente('')).toBeNull();
    expect(lancamentoPublicoDoAmbiente('   ')).toBeNull();
  });

  it('lê um instante ISO 8601 com fuso explícito', () => {
    expect(lancamentoPublicoDoAmbiente('2027-05-03T12:00:00.000Z')).toEqual(lancamento);
    expect(lancamentoPublicoDoAmbiente(' 2027-05-03T09:00:00-03:00 ')).toEqual(lancamento);
    expect(lancamentoPublicoDoAmbiente('2027-05-03T12:00Z')).toEqual(lancamento);
  });

  it.each(['2027-05-03', '2027-05-03T12:00:00', '03/05/2027', 'amanha', '2027-13-45T12:00:00Z'])(
    'recusa "%s": data sem fuso ou inválida não vira lançamento por engano', (valor) => {
      expect(() => lancamentoPublicoDoAmbiente(valor)).toThrow(VARIAVEL_LANCAMENTO_PUBLICO);
    },
  );

  it('lê a variável do ambiente quando nenhum valor é passado', () => {
    const anterior = process.env[VARIAVEL_LANCAMENTO_PUBLICO];
    try {
      process.env[VARIAVEL_LANCAMENTO_PUBLICO] = lancamento.toISOString();
      expect(lancamentoPublicoDoAmbiente()).toEqual(lancamento);
      delete process.env[VARIAVEL_LANCAMENTO_PUBLICO];
      expect(lancamentoPublicoDoAmbiente()).toBeNull();
    } finally {
      if (anterior === undefined) delete process.env[VARIAVEL_LANCAMENTO_PUBLICO];
      else process.env[VARIAVEL_LANCAMENTO_PUBLICO] = anterior;
    }
  });
});

describe('estado derivado do participante do piloto sem assinatura', () => {
  it('sem data de lançamento, ou antes dela, não há transição', () => {
    expect(transicaoDoPiloto(null, apos(400))).toBeNull();
    expect(transicaoDoPiloto(lancamento, apos(-30))).toBeNull();
    expect(transicaoDoPiloto(lancamento, apos(0, -1))).toBeNull();
  });

  it('do lançamento até o último instante do sétimo dia fica em tolerância, com a data-limite', () => {
    for (const agora of [apos(0), apos(3), apos(PRAZO_TOLERANCIA_DIAS, -1)]) {
      expect(transicaoDoPiloto(lancamento, agora)).toEqual({ acesso: 'em-tolerancia', toleranciaFim: limite });
    }
  });

  it('do oitavo dia em diante fica em consulta, com a mesma data-limite', () => {
    for (const agora of [apos(PRAZO_TOLERANCIA_DIAS), apos(8), apos(400)]) {
      expect(transicaoDoPiloto(lancamento, agora)).toEqual({ acesso: 'em-consulta', toleranciaFim: limite });
    }
  });

  it('o prazo é o mesmo Prazo de tolerância da assinatura vencida', () => {
    expect(transicaoDoPiloto(lancamento, apos(1))?.toleranciaFim).toEqual(fimDaTolerancia(lancamento));
  });
});

describe('leitura da transição do piloto no banco', () => {
  const anterior = process.env[VARIAVEL_LANCAMENTO_PUBLICO];
  const lancar = (em: Date | null) => {
    if (em) process.env[VARIAVEL_LANCAMENTO_PUBLICO] = em.toISOString();
    else delete process.env[VARIAVEL_LANCAMENTO_PUBLICO];
  };
  beforeEach(() => lancar(lancamento));
  afterAll(() => {
    if (anterior === undefined) delete process.env[VARIAVEL_LANCAMENTO_PUBLICO];
    else process.env[VARIAVEL_LANCAMENTO_PUBLICO] = anterior;
  });

  it('sem data de lançamento não consulta o banco e nada muda', async () => {
    lancar(null);
    const { db, $queryRaw } = banco({ agora: apos(400) });
    await expect(transicaoPilotoDaConta(db, 'personal-1')).resolves.toBeNull();
    await expect(transicaoPilotoDoVinculo(db, 'vinculo-1')).resolves.toBeNull();
    expect($queryRaw).not.toHaveBeenCalled();
    // O gate lê só a assinatura, como antes da transição existir.
    await expect(acessoDaAssinaturaDaConta(db, 'personal-1')).resolves.toBe('sem-assinatura');
    await expect(acessoDaAssinaturaDoVinculo(db, 'vinculo-1')).resolves.toBe('sem-assinatura');
    expect($queryRaw).toHaveBeenCalledTimes(2);
  });

  it('conta a transição pelo relógio do banco, só para quem tem liberação ativa do piloto', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] }).setSystemTime(apos(400));
    try {
      const { db, sql, valores } = banco({ agora: apos(2) });
      await expect(transicaoPilotoDaConta(db, 'personal-1')).resolves.toEqual({ acesso: 'em-tolerancia', toleranciaFim: limite });
      expect(sql[0]).toContain('clock_timestamp() AS agora');
      expect(sql[0]).toContain('liberacoes_piloto_profissional');
      expect(sql[0]).toContain('revogado_em IS NULL');
      expect(valores).toEqual(['personal-1']);
    } finally { jest.useRealTimers(); }
    await expect(transicaoPilotoDaConta(banco({ agora: apos(2), participante: false }).db, 'p')).resolves.toBeNull();
    await expect(transicaoPilotoDaConta(banco({ agora: apos(-1) }).db, 'p')).resolves.toBeNull();
  });

  it('aceita o relógio informado por quem já tem o instante da consulta', async () => {
    const { db } = banco({ agora: apos(400) });
    await expect(transicaoPilotoDaConta(db, 'p', apos(1))).resolves.toEqual({ acesso: 'em-tolerancia', toleranciaFim: limite });
  });

  it('lê a participação do personal a partir do vínculo', async () => {
    const { db, sql, valores } = banco({ agora: apos(9) });
    await expect(transicaoPilotoDoVinculo(db, 'vinculo-1')).resolves.toEqual({ acesso: 'em-consulta', toleranciaFim: limite });
    expect(sql[0]).toContain('vinculos_acompanhamento');
    expect(sql[0]).toContain('l.user_id = v.personal_id');
    expect(valores).toEqual(['vinculo-1']);
    await expect(transicaoPilotoDoVinculo(banco({ agora: apos(9), participante: false }).db, 'v')).resolves.toBeNull();
  });

  it('o gate da conta sem assinatura passa a refletir a transição', async () => {
    await expect(acessoDaAssinaturaDaConta(banco({ agora: apos(-1) }).db, 'p')).resolves.toBe('sem-assinatura');
    await expect(acessoDaAssinaturaDaConta(banco({ agora: apos(0) }).db, 'p')).resolves.toBe('em-tolerancia');
    await expect(acessoDaAssinaturaDaConta(banco({ agora: apos(PRAZO_TOLERANCIA_DIAS) }).db, 'p')).resolves.toBe('em-consulta');
    await expect(acessoDaAssinaturaDoVinculo(banco({ agora: apos(1) }).db, 'v')).resolves.toBe('em-tolerancia');
    await expect(acessoDaAssinaturaDoVinculo(banco({ agora: apos(8) }).db, 'v')).resolves.toBe('em-consulta');
    // Quem não participa do piloto não entra na transição.
    await expect(acessoDaAssinaturaDaConta(banco({ agora: apos(8), participante: false }).db, 'p')).resolves.toBe('sem-assinatura');
  });

  it('evento avulso sem vigência concedida não tira o participante da transição', async () => {
    const avulsa = { vigenciaInicio: null, vigenciaFim: apos(-100) };
    await expect(acessoDaAssinaturaDaConta(banco({ assinatura: avulsa, agora: apos(8) }).db, 'p')).resolves.toBe('em-consulta');
  });

  it('quem contratou segue a própria assinatura, sem consultar a transição', async () => {
    const vigente = { vigenciaInicio: apos(8), vigenciaFim: apos(38) };
    const { db, $queryRaw } = banco({ assinatura: vigente, agora: apos(9) });
    await expect(acessoDaAssinaturaDaConta(db, 'p')).resolves.toBe('vigente');
    await expect(acessoDaAssinaturaDoVinculo(db, 'v')).resolves.toBe('vigente');
    expect($queryRaw).toHaveBeenCalledTimes(2);
    // Vencida depois, vale a tolerância da assinatura, contada do fim da vigência dela.
    await expect(acessoDaAssinaturaDaConta(banco({ assinatura: vigente, agora: apos(39) }).db, 'p')).resolves.toBe('em-tolerancia');
  });

  it('na transição o atendimento passa e novos vínculos exigem a contratação', async () => {
    const naTransicao = () => banco({ agora: apos(PRAZO_TOLERANCIA_DIAS, -1) }).db;
    await expect(exigirAssinaturaParaAtender(naTransicao(), 'p')).resolves.toBeUndefined();
    const erro = await exigirAssinaturaParaNovosVinculos(naTransicao(), 'p').catch((e: unknown) => e);
    expect(erro).toMatchObject({ status: 403, code: 'ASSINATURA_EXIGE_RENOVACAO' });
    const { message } = (erro as { getResponse(): { message: string } }).getResponse();
    // O participante do piloto nunca assinou: o texto fala em contratar, não em vencimento ou renovação.
    expect(message).toContain('contrata');
    expect(message).not.toMatch(/venc|renov/i);
  });

  it('depois do prazo o atendimento é recusado em modo de consulta, com o texto da transição', async () => {
    const emConsulta = () => banco({ agora: limite }).db;
    for (const exigir of [exigirAssinaturaParaAtender, exigirAssinaturaParaNovosVinculos]) {
      const erro = await exigir(emConsulta(), 'p').catch((e: unknown) => e);
      expect(erro).toMatchObject({ status: 403, code: 'ASSINATURA_EM_CONSULTA' });
      const corpo = (erro as { getResponse(): { statusCode: number; message: string } }).getResponse();
      expect(corpo.statusCode).toBe(403);
      expect(corpo.message).toContain('modo de consulta');
      expect(corpo.message).not.toMatch(/venc|renov/i);
    }
  });

  it('a assinatura vencida mantém o próprio texto de vencimento', async () => {
    const vencida = { vigenciaInicio: apos(-60), vigenciaFim: apos(-30) };
    const erro = await exigirAssinaturaParaAtender(banco({ assinatura: vencida, agora: apos(1) }).db, 'p').catch((e: unknown) => e);
    expect((erro as { getResponse(): { message: string } }).getResponse().message).toContain('venceu');
  });
});
