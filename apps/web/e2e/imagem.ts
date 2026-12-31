import { crc32, deflateSync } from 'node:zlib';

function bloco(tipo: string, dados: Buffer): Buffer {
  const corpo = Buffer.concat([Buffer.from(tipo), dados]);
  const tamanho = Buffer.alloc(4);
  const conferencia = Buffer.alloc(4);
  tamanho.writeUInt32BE(dados.length);
  conferencia.writeUInt32BE(crc32(corpo));
  return Buffer.concat([tamanho, corpo, conferencia]);
}

/** PNG RGB de uma cor só: uma imagem de verdade, que o navegador decodifica. */
export function png(largura = 64, altura = 96, cor: [number, number, number] = [30, 140, 90]): Buffer {
  const cabecalho = Buffer.alloc(13);
  cabecalho.writeUInt32BE(largura, 0);
  cabecalho.writeUInt32BE(altura, 4);
  cabecalho.set([8, 2, 0, 0, 0], 8);
  const linha = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: largura }, () => cor).flat())]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    bloco('IHDR', cabecalho),
    bloco('IDAT', deflateSync(Buffer.concat(Array.from({ length: altura }, () => linha)))),
    bloco('IEND', Buffer.alloc(0)),
  ]);
}
