import { randomBytes } from 'node:crypto';

import { ConviteAcompanhamentoController } from './convite-acompanhamento.controller';
import type { ConviteAcompanhamentoService } from './convite-acompanhamento.service';

it('usa a identidade autenticada nas operações de convites', () => {
  const service = { enviar: jest.fn(), consultar: jest.fn(), aceitar: jest.fn() };
  const controller = new ConviteAcompanhamentoController(service as unknown as ConviteAcompanhamentoService);
  const conta = { id: 'id', email: 'aluno@example.test', emailVerifiedAt: null };
  const token = randomBytes(32).toString('hex');

  expect(controller.abrir()).toContain('Abrir no Projeto Academia');
  controller.enviar(conta, { email: 'convidado@example.test' });
  controller.consultar(conta, { token });
  controller.aceitar(conta, { token });

  expect(service.enviar).toHaveBeenCalledWith(conta.id, 'convidado@example.test');
  expect(service.consultar).toHaveBeenCalledWith(conta, token);
  expect(service.aceitar).toHaveBeenCalledWith(conta.id, token);
});
