import { createHash } from 'node:crypto';

import type { AnexoMensagemAcompanhamento, TipoAnexoMensagemAcompanhamento } from '@academia/contracts';
import { BadRequestException } from '@nestjs/common';

import { reconhecerArquivoPrivado } from '../arquivos/assinatura-arquivo';

/** Teto decimal, igual ao do app: 20.000.000 bytes. */
export const LIMITE_ANEXO_CHAT_BYTES = 20_000_000;
/**
 * O Prisma 5 leva `Bytes` em base64 dentro do JSON do motor e copia o valor várias vezes:
 * gravar 20 MB de uma vez custou ~260 MB de RSS, em partes de 1 MiB ~50 MB (medição da #100).
 */
export const TAMANHO_PARTE_ANEXO = 1_048_576;

/** Fatias sem cópia (subarray) do binário, na ordem de gravação. */
export function partesDoAnexo(conteudo: Buffer): Buffer[] {
  const partes: Buffer[] = [];
  for (let inicio = 0; inicio < conteudo.length; inicio += TAMANHO_PARTE_ANEXO) {
    partes.push(conteudo.subarray(inicio, inicio + TAMANHO_PARTE_ANEXO));
  }
  return partes;
}

export interface ArquivoRecebido { buffer: Buffer; mimetype?: string }
export interface AnexoValidado extends AnexoMensagemAcompanhamento { hash: string; conteudo: Buffer }

const descricoes: Record<TipoAnexoMensagemAcompanhamento, string> = {
  'image/jpeg': 'Foto',
  'image/png': 'Foto',
  'application/pdf': 'Documento PDF',
};

export function descricaoAnexo(tipo: string): string {
  return descricoes[tipo as TipoAnexoMensagemAcompanhamento] ?? 'Arquivo';
}

export function metadadoAnexo({ tipo, tamanho }: { tipo: string; tamanho: number }): AnexoMensagemAcompanhamento {
  if (!(tipo in descricoes)) throw new Error('Tipo de anexo inválido no armazenamento.');
  return { tipo: tipo as TipoAnexoMensagemAcompanhamento, tamanho };
}

/** Confere tamanho, assinatura/estrutura e o MIME declarado antes de qualquer escrita. */
export function validarAnexo(arquivo?: ArquivoRecebido): AnexoValidado {
  if (!arquivo?.buffer.length || arquivo.buffer.length > LIMITE_ANEXO_CHAT_BYTES) {
    throw new BadRequestException({ code: 'ANEXO_INVALIDO', message: 'Envie uma foto JPEG/PNG ou um PDF de até 20 MB.' });
  }
  const tipo = reconhecerArquivoPrivado(arquivo.buffer);
  if (!tipo || arquivo.mimetype?.toLowerCase() !== tipo) {
    throw new BadRequestException({ code: 'ANEXO_INVALIDO', message: 'Envie uma foto JPEG/PNG ou um PDF válido.' });
  }
  return {
    tipo,
    tamanho: arquivo.buffer.length,
    hash: createHash('sha256').update(arquivo.buffer).digest('hex'),
    conteudo: arquivo.buffer,
  };
}
