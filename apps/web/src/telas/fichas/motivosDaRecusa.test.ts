import { expect, it } from 'vitest';

import { criarChamada } from '../../api/chamada';
import { ErroDaApi } from '../../api/cliente';

import { mensagemDaRecusa } from './publicacaoBase';

const recusa = (message: unknown) => {
  const { json } = criarChamada('', async () => new Response(JSON.stringify({ message }), { status: 400 }));
  return json('/prescricoes').catch((erro: unknown) => erro as ErroDaApi);
};
const campo = (nome: string) => `property ${nome} should not exist`;

it('o erro guarda todos os motivos do 400, e a mensagem continua sendo o primeiro', async () => {
  expect(await recusa(['um', 'dois'])).toMatchObject({ message: 'um', motivos: ['um', 'dois'] });
  expect(await recusa('só um')).toMatchObject({ message: 'só um', motivos: ['só um'] });
  expect(await recusa(undefined)).toMatchObject({ message: 'A API respondeu 400.', motivos: [] });
});

it('só fala do servidor desatualizado quando a recusa é toda por objetivo e período', async () => {
  expect(mensagemDaRecusa(await recusa([campo('objetivo'), campo('vigenciaFim')]))).toMatch(/^O servidor ainda não aceita objetivo e período\./);
  expect(mensagemDaRecusa(await recusa([campo('objetivo'), 'O nome é obrigatório.']))).toBe('O nome é obrigatório.');
  expect(mensagemDaRecusa(await recusa(['O nome é obrigatório.', campo('objetivo')]))).toBe('O nome é obrigatório.');
});
