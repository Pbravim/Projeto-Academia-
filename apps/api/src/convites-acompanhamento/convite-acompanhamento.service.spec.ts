import { createHash, randomBytes } from 'node:crypto';

import { ForbiddenException } from '@nestjs/common';

import type { CadastroProfissionalService } from '../cadastro-profissional/cadastro-profissional.service';
import type { PilotoProfissionalService } from '../piloto-profissional/piloto-profissional.service';
import type { PrismaService } from '../prisma/prisma.service';

import type { ConviteAcompanhamentoMailer } from './convite-acompanhamento.mailer';
import { ConviteAcompanhamentoService } from './convite-acompanhamento.service';

const token = randomBytes(32).toString('hex');
const conta = { id: 'aluno', email: 'aluno@example.test', emailVerifiedAt: new Date() };
const convite = {
  id: 'convite', personalId: 'personal', email: conta.email, expiraEm: new Date(Date.now() + 60_000), vinculo: null,
};

function fixture() {
  let anterior = false;
  let lotado = false;
  const conviteAcompanhamento = {
    findUnique: jest.fn().mockResolvedValue(convite),
    findUniqueOrThrow: jest.fn().mockResolvedValue(convite),
    update: jest.fn().mockResolvedValue(convite),
  };
  const $queryRaw = jest.fn().mockResolvedValue([{ anterior: false }]);
  const tx = {
    $queryRaw: jest.fn((strings: TemplateStringsArray) => {
      const sql = strings.join('');
      if (sql.includes('pg_advisory_xact_lock')) return Promise.resolve([{ locked: 1 }]);
      if (sql.includes('SELECT id FROM convites_acompanhamento')) return Promise.resolve([{ id: convite.id }]);
      if (sql.includes('email_verified_at')) return Promise.resolve([conta]);
      if (sql.includes('AS vigente')) return Promise.resolve([{ vigente: true }]);
      if (sql.includes('clock_timestamp')) return Promise.resolve([{ agora: new Date() }]);
      if (sql.includes('AS pendente')) return Promise.resolve([{ pendente: false }]);
      if (sql.includes('AS lotado')) return Promise.resolve([{ lotado }]);
      if (sql.includes('SELECT EXISTS')) return Promise.resolve([{ anterior }]);
      return Promise.resolve([{ anterior: false }]);
    }),
    $executeRaw: jest.fn().mockResolvedValue(1),
    conviteAcompanhamento,
    vinculoAcompanhamento: {
      findFirst: jest.fn().mockResolvedValue(null),
      findFirstOrThrow: jest.fn().mockResolvedValue({ id: 'vinculo' }),
    },
  };
  const prisma = { $queryRaw, conviteAcompanhamento, $transaction: (callback: (client: typeof tx) => unknown) => callback(tx) };
  const profissionais = {
    consultar: jest.fn().mockResolvedValue({ pedido: { acessoProfissional: 'ATENDIMENTO', nome: 'Personal' } }),
  };
  const piloto = {
    exigirAtendimento: jest.fn().mockResolvedValue(undefined),
    podeAtender: jest.fn().mockResolvedValue(true),
  };
  const mailer = { send: jest.fn().mockResolvedValue(true) };
  const service = new ConviteAcompanhamentoService(
    prisma as unknown as PrismaService,
    profissionais as unknown as CadastroProfissionalService,
    piloto as unknown as PilotoProfissionalService,
    mailer as unknown as ConviteAcompanhamentoMailer,
  );
  return {
    service, tx, $queryRaw, conviteAcompanhamento, profissionais, piloto, mailer,
    setLotado: (value: boolean) => { lotado = value; },
    setAnterior: (value: boolean) => { anterior = value; },
  };
}

describe('ConviteAcompanhamentoService', () => {
  it('emite credencial e expiração, persiste só o hash e reflete falha de entrega', async () => {
    const { service, tx, mailer, piloto } = fixture();
    mailer.send.mockResolvedValueOnce(false);
    expect(await service.enviar('personal', conta.email)).toEqual({ estado: 'falha-entrega' });
    expect(await service.enviar('personal', conta.email)).toEqual({ estado: 'enviado' });
    expect(piloto.exigirAtendimento).toHaveBeenCalledWith('personal', tx);
    const [[email, credencial]] = mailer.send.mock.calls;
    const [sql, , personal, registrado, hash, horas] = tx.$executeRaw.mock.calls[0];
    expect(email).toBe(conta.email);
    expect(personal).toBe('personal');
    expect(registrado).toBe(conta.email);
    expect(hash).toBe(createHash('sha256').update(credencial).digest('hex'));
    expect(horas).toBe(72);
    expect(sql.join('')).toContain("interval '1 hour'");
    expect(JSON.stringify(tx.$executeRaw.mock.calls)).not.toContain(credencial);
  });

  it('recusa emissão sem atendimento liberado antes de persistir ou enviar', async () => {
    const { service, tx, mailer, piloto } = fixture();
    piloto.exigirAtendimento.mockRejectedValueOnce(new ForbiddenException());
    await expect(service.enviar('personal', conta.email)).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(mailer.send).not.toHaveBeenCalled();
  });

  it.each([
    [null, conta, 'invalido'],
    [convite, { ...conta, id: 'personal' }, 'invalido'],
    [convite, { ...conta, email: 'outro@example.test' }, 'conta-incorreta'],
    [{ ...convite, vinculo: { id: 'vinculo', alunoId: 'outro' } }, conta, 'conta-incorreta'],
    [{ ...convite, expiraEm: new Date(0) }, conta, 'expirado'],
    [convite, { ...conta, emailVerifiedAt: null }, 'confirmar-email'],
  ] as const)('consulta e devolve a situação %s, %s, %s', async (registro, usuario, estado) => {
    const { service, conviteAcompanhamento, profissionais } = fixture();
    conviteAcompanhamento.findUnique.mockResolvedValueOnce(registro);
    expect(await service.consultar(usuario, token)).toEqual({ estado });
    expect(profissionais.consultar).not.toHaveBeenCalled();
  });

  it('consulta os dados do personal quando o convite está disponível', async () => {
    const { service, piloto, profissionais } = fixture();
    expect(await service.consultar(conta, token)).toEqual({
      estado: 'disponivel', expiraEm: convite.expiraEm.toISOString(), personal: 'Personal',
    });
    piloto.podeAtender.mockResolvedValueOnce(false);
    expect(await service.consultar(conta, token)).toEqual({ estado: 'personal-indisponivel' });
    profissionais.consultar.mockResolvedValueOnce({ pedido: { acessoProfissional: 'CONSULTA' } });
    expect(await service.consultar(conta, token)).toEqual({ estado: 'personal-indisponivel' });
  });

  it('retorna o resultado anterior sem consumir de novo', async () => {
    const { service, tx, conviteAcompanhamento } = fixture();
    conviteAcompanhamento.findUniqueOrThrow.mockResolvedValueOnce({
      ...convite, expiraEm: new Date(0), vinculo: { id: 'vinculo', alunoId: conta.id },
    });
    expect(await service.aceitar(conta.id, token)).toEqual({ estado: 'aceito', vinculoId: 'vinculo' });
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(conviteAcompanhamento.update).not.toHaveBeenCalled();
  });

  it('consome com a mesma transação que autoriza o atendimento e ativa o vínculo', async () => {
    const { service, tx, conviteAcompanhamento, piloto } = fixture();
    expect(await service.aceitar(conta.id, token)).toEqual({ estado: 'aceito', vinculoId: 'vinculo' });
    expect(piloto.podeAtender).toHaveBeenCalledWith('personal', tx);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(2);
    expect(conviteAcompanhamento.update).toHaveBeenCalledWith({
      where: { id: convite.id }, data: { aceitoEm: expect.any(Date), vinculoId: 'vinculo' },
    });
  });

  it('conserva o convite para outra tentativa quando o personal está sem acesso ao atendimento', async () => {
    const { service, tx, conviteAcompanhamento, piloto } = fixture();
    piloto.podeAtender.mockResolvedValueOnce(false);
    expect(await service.aceitar(conta.id, token)).toEqual({ estado: 'personal-indisponivel' });
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(conviteAcompanhamento.update).not.toHaveBeenCalled();
  });

  it('registra um aceite em espera, vinculado à conta, durante sete dias', async () => {
    const { service, tx, conviteAcompanhamento, setLotado } = fixture();
    setLotado(true);

    const resultado = await service.aceitar(conta.id, token);
    const [{ data }] = conviteAcompanhamento.update.mock.calls[0];
    expect(data).toEqual({ alunoAguardandoVagaId: conta.id, aceiteAguardandoVagaEm: expect.any(Date) });
    const expiraEm = new Date(data.aceiteAguardandoVagaEm.getTime() + 7 * 86_400_000).toISOString();
    expect(resultado).toEqual({ estado: 'aguardando-vaga', expiraEm });
    expect(tx.vinculoAcompanhamento.findFirstOrThrow).not.toHaveBeenCalled();
  });

  it.each([
    { diasEmEspera: 4, estado: 'aguardando-vaga' },
    { diasEmEspera: 8, estado: 'expirado' },
  ] as const)('consulta e repete o aceite após $diasEmEspera dias sem regravar a espera', async ({ diasEmEspera, estado }) => {
    const { service, tx, conviteAcompanhamento } = fixture();
    const dia = 86_400_000;
    const agora = Date.now();
    const registro = {
      ...convite, expiraEm: new Date(agora - dia),
      alunoAguardandoVagaId: conta.id, aceiteAguardandoVagaEm: new Date(agora - diasEmEspera * dia),
    };
    conviteAcompanhamento.findUnique.mockResolvedValueOnce(registro);
    conviteAcompanhamento.findUniqueOrThrow.mockResolvedValueOnce(registro);

    const resultado = estado === 'expirado'
      ? { estado }
      : { estado, expiraEm: new Date(agora + (7 - diasEmEspera) * dia).toISOString() };
    await expect(service.consultar(conta, token)).resolves.toEqual(resultado);
    await expect(service.aceitar(conta.id, token)).resolves.toEqual(resultado);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(conviteAcompanhamento.update).not.toHaveBeenCalled();
  });

  it('mantém o identificador de um aceite anterior quando o vínculo foi encerrado', async () => {
    const { service, tx, conviteAcompanhamento } = fixture();
    const registro = { ...convite, vinculo: { id: 'original', alunoId: conta.id, encerradoEm: new Date() } };
    conviteAcompanhamento.findUnique.mockResolvedValueOnce(registro);
    conviteAcompanhamento.findUniqueOrThrow.mockResolvedValueOnce(registro);
    const esperado = { estado: 'vinculo-encerrado', vinculoId: 'original' };
    await expect(service.consultar(conta, token)).resolves.toEqual(esperado);
    await expect(service.aceitar(conta.id, token)).resolves.toEqual(esperado);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(conviteAcompanhamento.update).not.toHaveBeenCalled();
  });

  it('rejeita convite pendente emitido antes do último encerramento', async () => {
    const { service, tx, $queryRaw, conviteAcompanhamento, setAnterior } = fixture();
    $queryRaw.mockResolvedValueOnce([{ anterior: true }]);
    setAnterior(true);
    await expect(service.consultar(conta, token)).resolves.toEqual({ estado: 'invalido' });
    await expect(service.aceitar(conta.id, token)).resolves.toEqual({ estado: 'invalido' });
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(conviteAcompanhamento.update).not.toHaveBeenCalled();
  });
});
