import { createHash, randomBytes } from 'node:crypto';

import { NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { gravarPartesFoto, lerPartesFoto } from './partes-foto';

const MIB = 1_048_576;
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

/** Armazena as partes num Map, como a tabela faria, para gravar e ler de volta. */
function criarTx() {
  const tabela = new Map<string, Buffer>();
  const chave = (fotoId: string, ordem: number) => `${fotoId}:${ordem}`;
  const parteFotoAvaliacao = {
    create: jest.fn(async ({ data }: { data: { fotoId: string; ordem: number; conteudo: Buffer } }) => {
      tabela.set(chave(data.fotoId, data.ordem), Buffer.from(data.conteudo));
      return { ordem: data.ordem };
    }),
    findUnique: jest.fn(async ({ where }: { where: { fotoId_ordem: { fotoId: string; ordem: number } } }) => {
      const conteudo = tabela.get(chave(where.fotoId_ordem.fotoId, where.fotoId_ordem.ordem));
      return conteudo ? { conteudo } : null;
    }),
  };
  return { tabela, chave, parteFotoAvaliacao, tx: { parteFotoAvaliacao } as unknown as Prisma.TransactionClient };
}

describe('partes da foto de avaliação (#122)', () => {
  it('grava em partes de até 1 MiB e remonta os mesmos bytes', async () => {
    const { tx, parteFotoAvaliacao } = criarTx();
    const foto = randomBytes(Math.floor(2.5 * MIB));

    await gravarPartesFoto(tx, 'f-1', foto);

    expect(parteFotoAvaliacao.create.mock.calls.map(([{ data }]) => [data.ordem, data.conteudo.length]))
      .toEqual([[0, MIB], [1, MIB], [2, foto.length - 2 * MIB]]);
    const lida = await lerPartesFoto(tx, { id: 'f-1', tamanho: foto.length, hash: sha(foto) }, 'sumiu');
    expect(lida.equals(foto)).toBe(true);
    expect(parteFotoAvaliacao.findUnique).toHaveBeenCalledTimes(3);
  });

  it('lê uma foto de exatamente 1 MiB numa parte só', async () => {
    const { tx, parteFotoAvaliacao } = criarTx();
    const foto = randomBytes(MIB);
    await gravarPartesFoto(tx, 'f-1', foto);
    await expect(lerPartesFoto(tx, { id: 'f-1', tamanho: MIB, hash: sha(foto) }, 'sumiu')).resolves.toEqual(foto);
    expect(parteFotoAvaliacao.findUnique).toHaveBeenCalledTimes(1);
  });

  it('parte ausente é 404 com a mensagem do chamador', async () => {
    const { tx, tabela, chave } = criarTx();
    const foto = randomBytes(MIB + 1);
    await gravarPartesFoto(tx, 'f-1', foto);
    tabela.delete(chave('f-1', 1));

    const erro = lerPartesFoto(tx, { id: 'f-1', tamanho: foto.length, hash: sha(foto) }, 'Foto sumiu.');
    await expect(erro).rejects.toBeInstanceOf(NotFoundException);
    await expect(lerPartesFoto(tx, { id: 'f-1', tamanho: foto.length, hash: sha(foto) }, 'Foto sumiu.')).rejects.toThrow('Foto sumiu.');
  });

  it('recusa parte de tamanho errado e bytes que não batem com o hash', async () => {
    const { tx, tabela, chave } = criarTx();
    const foto = randomBytes(MIB + 5);
    await gravarPartesFoto(tx, 'f-1', foto);

    tabela.set(chave('f-1', 1), Buffer.alloc(4));
    await expect(lerPartesFoto(tx, { id: 'f-1', tamanho: foto.length, hash: sha(foto) }, 'x')).rejects.toThrow('incompleta');

    tabela.set(chave('f-1', 1), Buffer.alloc(5));
    await expect(lerPartesFoto(tx, { id: 'f-1', tamanho: foto.length, hash: sha(foto) }, 'x')).rejects.toThrow('divergente');
  });
});
