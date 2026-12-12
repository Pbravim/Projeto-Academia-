import { createHash } from 'node:crypto';

import { NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { partesDoAnexo, TAMANHO_PARTE_ANEXO } from '../chat-acompanhamento/anexo-mensagem';

/**
 * Binário das fotos de avaliação em partes de 1 MiB (#122), o mesmo mecanismo dos anexos do chat
 * (#100): o Prisma 5 leva `Bytes` em base64 no JSON do motor e copia o valor várias vezes, então
 * cada ida ao motor carrega no máximo uma parte.
 */
export async function gravarPartesFoto(tx: Prisma.TransactionClient, fotoId: string, conteudo: Buffer): Promise<void> {
  for (const [ordem, parte] of partesDoAnexo(conteudo).entries()) {
    await tx.parteFotoAvaliacao.create({ data: { fotoId, ordem, conteudo: parte }, select: { ordem: true } });
  }
}

/**
 * Remonta a foto parte a parte e confere contra o hash gravado no envio: nunca serve bytes
 * divergentes. Parte ausente é remoção concorrente já confirmada (404).
 */
export async function lerPartesFoto(
  tx: Prisma.TransactionClient, foto: { id: string; tamanho: number; hash: string }, naoEncontrado: string,
): Promise<Buffer> {
  const conteudo = Buffer.allocUnsafe(foto.tamanho);
  for (let ordem = 0; ordem * TAMANHO_PARTE_ANEXO < foto.tamanho; ordem += 1) {
    const parte = await tx.parteFotoAvaliacao.findUnique({
      where: { fotoId_ordem: { fotoId: foto.id, ordem } }, select: { conteudo: true },
    });
    if (!parte) throw new NotFoundException(naoEncontrado);
    const esperado = Math.min(TAMANHO_PARTE_ANEXO, foto.tamanho - ordem * TAMANHO_PARTE_ANEXO);
    if (parte.conteudo.length !== esperado) throw new Error('Foto de avaliação incompleta no armazenamento.');
    conteudo.set(parte.conteudo, ordem * TAMANHO_PARTE_ANEXO);
  }
  if (createHash('sha256').update(conteudo).digest('hex') !== foto.hash) {
    throw new Error('Foto de avaliação divergente no armazenamento.');
  }
  return conteudo;
}
