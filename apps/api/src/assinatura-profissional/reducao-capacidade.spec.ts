import type { Prisma } from '@prisma/client';

import { OFERTA_ASSINATURA_PROFISSIONAL } from './oferta-assinatura-profissional';
import {
  ajustarVinculosAoLimite, type CapacidadeDaConta, capacidadeFutura, contasComReativacaoPendente, lerCapacidadeDaConta,
  reativarVinculosEmConsulta, VinculoEmConsultaException, vinculoEmConsultaPorReducao,
} from './reducao-capacidade';

const { assinatura: { vagas }, blocoAdicional: { vagas: vagasDoBloco } } = OFERTA_ASSINATURA_PROFISSIONAL;
const personal = 'personal-1';
const fimDoBloco = new Date('2027-04-01T12:00:00.000Z');

/** Transação falsa: guarda o SQL e os parâmetros, e responde cada consulta pelo que o teste definiu. */
function transacao(respostas: unknown[][] = []) {
  const fila = [...respostas];
  const sql: { texto: string; valores: unknown[] }[] = [];
  const registrar = (partes: TemplateStringsArray, valores: unknown[]) => { sql.push({ texto: partes.join('?'), valores }); };
  const tx = {
    $queryRaw: jest.fn((partes: TemplateStringsArray, ...valores: unknown[]) => { registrar(partes, valores); return Promise.resolve(fila.shift() ?? []); }),
    $executeRaw: jest.fn((partes: TemplateStringsArray, ...valores: unknown[]) => { registrar(partes, valores); return Promise.resolve(1); }),
  };
  const db = { ...tx, $transaction: jest.fn((fn: (t: typeof tx) => Promise<unknown>) => fn(tx)) };
  return { tx, db, sql, cliente: tx as unknown as Prisma.TransactionClient };
}

const conta = (parcial: Partial<CapacidadeDaConta> = {}): CapacidadeDaConta => ({
  limite: vagas + vagasDoBloco, capacidadeAplicada: vagas + vagasDoBloco, limiteAnterior: 1, blocosMantidos: 1, proximoFimDeBloco: null, ...parcial,
});

describe('capacidadeFutura', () => {
  it('sem bloco com a renovação cancelada, o limite futuro é o limite em vigor e não há redução programada', () => {
    expect(capacidadeFutura(conta())).toEqual({ limiteFuturo: vagas + vagasDoBloco, reducaoEm: null });
  });

  it('com a renovação do bloco cancelada, o limite futuro perde as vagas do bloco na data em que ele termina', () => {
    expect(capacidadeFutura(conta({ blocosMantidos: 0, proximoFimDeBloco: fimDoBloco }))).toEqual({ limiteFuturo: vagas, reducaoEm: fimDoBloco });
  });

  it('a redução não desce abaixo do limite que o cadastro tinha antes da assinatura', () => {
    expect(capacidadeFutura(conta({ blocosMantidos: 0, proximoFimDeBloco: fimDoBloco, limiteAnterior: vagas + 2 })))
      .toEqual({ limiteFuturo: vagas + 2, reducaoEm: fimDoBloco });
    // O limite anterior já cobre toda a capacidade atual: nada reduz, e não há data a mostrar.
    expect(capacidadeFutura(conta({ blocosMantidos: 0, proximoFimDeBloco: fimDoBloco, limiteAnterior: vagas + vagasDoBloco })))
      .toEqual({ limiteFuturo: vagas + vagasDoBloco, reducaoEm: null });
  });

  it('limite que não veio da assinatura (ajustado à mão, ou assinatura que nunca aplicou capacidade) não tem redução programada', () => {
    expect(capacidadeFutura(conta({ limite: 40, blocosMantidos: 0, proximoFimDeBloco: fimDoBloco }))).toEqual({ limiteFuturo: 40, reducaoEm: null });
    expect(capacidadeFutura(conta({ capacidadeAplicada: null, blocosMantidos: 0, proximoFimDeBloco: fimDoBloco })))
      .toEqual({ limiteFuturo: vagas + vagasDoBloco, reducaoEm: null });
  });
});

describe('ajustarVinculosAoLimite', () => {
  it('conta quem foi para consulta e quem voltou, e consome a escolha prévia quando houve redução', async () => {
    const { cliente, tx, sql } = transacao([[{ emConsulta: true }, { emConsulta: true }, { emConsulta: false }]]);

    await expect(ajustarVinculosAoLimite(cliente, personal, { capacidadeVigente: vagas })).resolves.toEqual({ emConsulta: 2, reativados: 1 });

    // Limite mínimo e modo (reduz e reativa) chegam ao SQL; a ordem é ativo, escolhido, mais antigo.
    expect(sql[0].valores).toEqual([vagas, false, vagas, personal, expect.anything(), personal, personal]);
    expect(sql[0].texto).toContain('ON CONFLICT (vinculo_id) DO NOTHING');
    expect(sql[0].texto).toContain('GREATEST(a.capacidade_aplicada, COALESCE(a.limite_alunos_ativos_anterior, 0))');
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(sql[1]).toEqual({ texto: expect.stringContaining('DELETE FROM escolhas_vinculos_ativos'), valores: [personal] });
  });

  it('sem ninguém indo para consulta, mantém a escolha prévia; por padrão não soma capacidade e reduz', async () => {
    const { cliente, tx, sql } = transacao([[{ emConsulta: false }]]);
    await expect(ajustarVinculosAoLimite(cliente, personal)).resolves.toEqual({ emConsulta: 0, reativados: 1 });
    expect(sql[0].valores.slice(0, 3)).toEqual([0, false, 0]);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it('linhas que não são do ajuste (fakes antigos) não contam nem apagam a escolha', async () => {
    const { cliente, tx } = transacao([[{ locked: 1 }]]);
    await expect(ajustarVinculosAoLimite(cliente, personal, { somenteReativar: true })).resolves.toEqual({ emConsulta: 0, reativados: 0 });
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });
});

describe('reativarVinculosEmConsulta', () => {
  it('sem vínculo em consulta, não abre transação nem disputa o lock de capacidade', async () => {
    const { db } = transacao([[{ pendente: false }]]);
    await expect(reativarVinculosEmConsulta(db as never, personal)).resolves.toBe(0);
    expect(db.$transaction).not.toHaveBeenCalled();
    // Resposta que não é a da consulta (fake antigo) também não abre transação.
    const antigo = transacao([[{ locked: 1 }]]);
    await expect(reativarVinculosEmConsulta(antigo.db as never, personal)).resolves.toBe(0);
    expect(antigo.db.$transaction).not.toHaveBeenCalled();
  });

  it('com vínculo em consulta, segura o lock de capacidade e só reativa', async () => {
    const { db, sql } = transacao([[{ pendente: true }], [{ locked: 1 }], [{ emConsulta: false }, { emConsulta: false }]]);

    await expect(reativarVinculosEmConsulta(db as never, personal)).resolves.toBe(2);

    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'ReadCommitted' });
    expect(sql[1].texto).toContain('pg_advisory_xact_lock(hashtextextended(');
    expect(sql[2].texto).toContain('DELETE FROM vinculos_em_consulta');
    expect(sql[2].valores.slice(0, 3)).toEqual([0, true, 0]);
  });
});

describe('leituras da redução de capacidade', () => {
  it('vinculoEmConsultaPorReducao só é verdadeiro para o vínculo não encerrado que está em consulta', async () => {
    await expect(vinculoEmConsultaPorReducao(transacao([[{ emConsulta: true }]]).cliente, 'vinculo')).resolves.toBe(true);
    await expect(vinculoEmConsultaPorReducao(transacao([[{ emConsulta: false }]]).cliente, 'vinculo')).resolves.toBe(false);
    await expect(vinculoEmConsultaPorReducao(transacao([[]]).cliente, 'vinculo')).resolves.toBe(false);
    await expect(vinculoEmConsultaPorReducao(transacao([[{ encerradoEm: null }]]).cliente, 'vinculo')).resolves.toBe(false);
    const { cliente, sql } = transacao([[]]);
    await vinculoEmConsultaPorReducao(cliente, 'vinculo');
    expect(sql[0]).toEqual({ texto: expect.stringContaining('encerrado_em IS NULL'), valores: ['vinculo'] });
  });

  it('lerCapacidadeDaConta devolve a linha da conta, ou nada sem cadastro profissional', async () => {
    const linha = conta();
    const { cliente, sql } = transacao([[linha]]);
    await expect(lerCapacidadeDaConta(cliente, personal)).resolves.toBe(linha);
    expect(sql[0].texto).toContain('b.cancelado_em IS NULL');
    expect(sql[0].texto).toContain('min(b.vigencia_fim)');
    await expect(lerCapacidadeDaConta(transacao([[]]).cliente, personal)).resolves.toBeUndefined();
  });

  it('contasComReativacaoPendente pagina a partir do cursor', async () => {
    const { cliente, sql } = transacao([[{ userId: 'b' }, { userId: 'c' }]]);
    await expect(contasComReativacaoPendente(cliente, { aposUserId: 'a', limite: 2 })).resolves.toEqual(['b', 'c']);
    expect(sql[0].valores).toEqual(['a', 2]);
    expect(sql[0].texto).toContain('FROM vinculos_em_consulta q');
  });

  it('o erro do vínculo em consulta é um 403 tipado, sem falar da assinatura', () => {
    const erro = new VinculoEmConsultaException();
    expect(erro.getStatus()).toBe(403);
    expect(erro.code).toBe('VINCULO_EM_CONSULTA');
    expect(erro.getResponse()).toEqual({ statusCode: 403, code: 'VINCULO_EM_CONSULTA', message: expect.stringMatching(/modo de consulta/i) });
  });
});
