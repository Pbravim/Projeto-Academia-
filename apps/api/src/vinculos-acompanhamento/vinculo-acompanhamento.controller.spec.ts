import type { RegistroVinculoAcompanhamento } from '@academia/contracts';

import type { FilaConviteAcompanhamentoService } from '../convites-acompanhamento/fila-convite-acompanhamento.service';

import { VinculoAcompanhamentoController } from './vinculo-acompanhamento.controller';
import type { VinculoAcompanhamentoService } from './vinculo-acompanhamento.service';

const encerrado: RegistroVinculoAcompanhamento = {
  id: '11111111-1111-4111-8111-111111111111', papel: 'aluno', nome: 'Personal', estado: 'encerrado',
  iniciadoEm: new Date(0).toISOString(), encerradoEm: new Date(1).toISOString(), encerradoPor: 'aluno',
};

it('retorna o encerramento commitado após falha do gatilho e não reconcilia um replay', async () => {
  const service = {
    encerrarComTransicao: jest.fn()
      .mockResolvedValueOnce({ registro: encerrado, personalId: 'personal', transicao: true })
      .mockResolvedValueOnce({ registro: encerrado, personalId: 'personal', transicao: false }),
  };
  const fila = { reconciliar: jest.fn().mockRejectedValue(new Error('falha pós-commit')) };
  const controller = new VinculoAcompanhamentoController(
    service as unknown as VinculoAcompanhamentoService,
    fila as unknown as FilaConviteAcompanhamentoService,
  );
  const sessao = { id: 'aluno' };
  const parametros = ['aluno', encerrado.id] as const;

  await expect(controller.encerrar(sessao, parametros[0], parametros[1])).resolves.toEqual(encerrado);
  await expect(controller.encerrar(sessao, parametros[0], parametros[1])).resolves.toEqual(encerrado);
  expect(fila.reconciliar).toHaveBeenCalledTimes(1);
});
