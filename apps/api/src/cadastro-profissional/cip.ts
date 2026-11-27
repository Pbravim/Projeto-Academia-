import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';

export const LIMITE_CIP_BYTES = 5 * 1024 * 1024;

const assinaturasPng = {
  inicio: Buffer.from('89504e470d0a1a0a', 'hex'),
  fim: Buffer.from('0000000049454e44ae426082', 'hex'),
};
const assinaturasJpeg = {
  inicio: Buffer.from('ffd8ff', 'hex'),
  fim: Buffer.from('ffd9', 'hex'),
};

export interface ArquivoCip {
  mimetype: string;
  buffer: Buffer;
}

export function validarCip({ mimetype, buffer }: ArquivoCip) {
  if (buffer.length > LIMITE_CIP_BYTES) throw new PayloadTooLargeException('A CIP deve ter até 5 MiB.');
  const assinaturas = mimetype === 'image/png' ? assinaturasPng : mimetype === 'image/jpeg' ? assinaturasJpeg : null;
  if (assinaturas && buffer.length > assinaturas.inicio.length + assinaturas.fim.length
    && buffer.subarray(0, assinaturas.inicio.length).equals(assinaturas.inicio)
    && buffer.subarray(-assinaturas.fim.length).equals(assinaturas.fim)) {
    return { tipo: mimetype, conteudo: buffer };
  }
  throw new BadRequestException('Anexe uma imagem válida da CIP no formato JPEG ou PNG.');
}
