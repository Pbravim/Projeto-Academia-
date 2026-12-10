import { randomBytes } from 'node:crypto';

import { ConviteAcompanhamentoController } from './convite-acompanhamento.controller';
import type { ConviteAcompanhamentoService } from './convite-acompanhamento.service';

it('usa a identidade autenticada nas operações de convites', async () => {
  const service = {
    enviar: jest.fn(), consultar: jest.fn().mockResolvedValue({ estado: 'disponivel' }),
    aceitarComTransicao: jest.fn().mockResolvedValue({ resultado: { estado: 'aceito', vinculoId: 'vinculo' }, entrouNaFila: false }),
  };
  const fila = { reconciliarPeloToken: jest.fn() };
  const controller = new ConviteAcompanhamentoController(service as unknown as ConviteAcompanhamentoService, fila as never);
  const conta = { id: 'id', email: 'aluno@example.test', emailVerifiedAt: null };
  const token = randomBytes(32).toString('hex');

  expect(controller.abrir()).toContain('Abrir no Projeto Academia');
  controller.enviar(conta, { email: 'convidado@example.test' });
  controller.consultar(conta, { token });
  await controller.aceitar(conta, { token });

  expect(service.enviar).toHaveBeenCalledWith(conta.id, 'convidado@example.test');
  expect(service.consultar).toHaveBeenCalledWith(conta, token);
  expect(service.aceitarComTransicao).toHaveBeenCalledWith(conta.id, token, { compartilhar: false, impressao: undefined });
});

it('repassa a escolha de retorno do aceite só quando o aluno confirma', async () => {
  const service = {
    aceitarComTransicao: jest.fn().mockResolvedValue({ resultado: { estado: 'aceito', vinculoId: 'vinculo' }, entrouNaFila: false }),
  };
  const controller = new ConviteAcompanhamentoController(service as never, { reconciliarPeloToken: jest.fn() } as never);
  const conta = { id: 'aluno', email: 'aluno@example.test', emailVerifiedAt: new Date() };
  const token = randomBytes(32).toString('hex');
  const impressao = 'a'.repeat(64);

  await controller.aceitar(conta, { token, compartilharSessoesAnteriores: true, impressaoSessoesAnteriores: impressao });
  await controller.aceitar(conta, { token, compartilharSessoesAnteriores: false, impressaoSessoesAnteriores: impressao });

  expect(service.aceitarComTransicao).toHaveBeenNthCalledWith(1, 'aluno', token, { compartilhar: true, impressao });
  expect(service.aceitarComTransicao).toHaveBeenNthCalledWith(2, 'aluno', token, { compartilhar: false, impressao });
});

it('preserva a resposta commitada quando a reconciliação posterior falha', async () => {
  const resultado = { estado: 'aguardando-vaga' as const, expiraEm: new Date(Date.now() + 60_000).toISOString() };
  const service = { aceitarComTransicao: jest.fn().mockResolvedValue({ resultado, entrouNaFila: true }) };
  const fila = { reconciliarPeloToken: jest.fn().mockRejectedValue(new Error('falha depois do commit')) };
  const controller = new ConviteAcompanhamentoController(service as never, fila as never);

  await expect(controller.aceitar(
    { id: 'aluno', email: 'aluno@example.test', emailVerifiedAt: new Date() },
    { token: randomBytes(32).toString('hex') },
  )).resolves.toEqual(resultado);
});
