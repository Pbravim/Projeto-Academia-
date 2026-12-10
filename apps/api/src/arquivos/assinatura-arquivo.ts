export type TipoImagem = 'image/jpeg' | 'image/png';
export type TipoArquivoPrivado = TipoImagem | 'application/pdf';

const assinaturaPng = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const marcadoresQuadroJpeg = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
const caudaPdf = 1024;

/** Reconhece JPEG ou PNG pela estrutura mínima, sem confiar no MIME declarado. */
export function reconhecerImagem(buffer: Buffer): TipoImagem | undefined {
  if (buffer.length >= 33 && buffer.subarray(0, 8).equals(assinaturaPng)) {
    return imagemPngValida(buffer) ? 'image/png' : undefined;
  }
  if (buffer.length >= 12 && buffer[0] === 0xff && buffer[1] === 0xd8) {
    return imagemJpegValida(buffer) ? 'image/jpeg' : undefined;
  }
  return undefined;
}

/** Reconhece imagem JPEG/PNG ou PDF pela assinatura e estrutura mínima. */
export function reconhecerArquivoPrivado(buffer: Buffer): TipoArquivoPrivado | undefined {
  return reconhecerImagem(buffer) ?? (pdfValido(buffer) ? 'application/pdf' : undefined);
}

function pdfValido(buffer: Buffer): boolean {
  if (buffer.length < 32 || !/^%PDF-[12]\.\d/.test(buffer.toString('latin1', 0, 8))) return false;
  const cauda = buffer.toString('latin1', Math.max(0, buffer.length - caudaPdf));
  const fim = cauda.lastIndexOf('%%EOF');
  const xref = cauda.lastIndexOf('startxref');
  return fim > 0 && xref >= 0 && xref < fim && /^startxref\s+\d+\s+%%EOF\s*$/.test(cauda.slice(xref));
}

function imagemPngValida(buffer: Buffer): boolean {
  if (buffer.readUInt32BE(8) !== 13 || buffer.toString('ascii', 12, 16) !== 'IHDR'
    || !buffer.readUInt32BE(16) || !buffer.readUInt32BE(20)) return false;
  let posicao = 8;
  let encontrouImagem = false;
  while (posicao + 12 <= buffer.length) {
    const tamanho = buffer.readUInt32BE(posicao);
    const tipo = buffer.toString('ascii', posicao + 4, posicao + 8);
    const fim = posicao + 12 + tamanho;
    if (fim > buffer.length) return false;
    if (tipo === 'IDAT') encontrouImagem = true;
    if (tipo === 'IEND') return tamanho === 0 && encontrouImagem && fim === buffer.length;
    posicao = fim;
  }
  return false;
}

interface SegmentoJpeg { marcador: number; inicio: number; fim: number }

function imagemJpegValida(buffer: Buffer): boolean {
  if (buffer[buffer.length - 2] !== 0xff || buffer[buffer.length - 1] !== 0xd9) return false;
  let posicao = 2;
  let encontrouQuadro = false;
  while (posicao + 4 <= buffer.length - 2) {
    const segmento = lerSegmentoJpeg(buffer, posicao);
    if (!segmento) return false;
    if (segmento.marcador === 0xda) return encontrouQuadro;
    if (marcadoresQuadroJpeg.has(segmento.marcador)) {
      if (!quadroJpegValido(buffer, segmento)) return false;
      encontrouQuadro = true;
    }
    posicao = segmento.fim;
  }
  return false;
}

/** Lê um marcador e, quando houver, o tamanho do segmento. `inicio` aponta para o campo de tamanho. */
function lerSegmentoJpeg(buffer: Buffer, posicaoInicial: number): SegmentoJpeg | null {
  if (buffer[posicaoInicial] !== 0xff) return null;
  let posicao = posicaoInicial;
  while (buffer[posicao] === 0xff) posicao += 1;
  const marcador = buffer[posicao++];
  if (marcador === 0xda || marcadorSemTamanho(marcador)) return { marcador, inicio: posicao, fim: posicao };
  if (posicao + 2 > buffer.length) return null;
  const tamanho = buffer.readUInt16BE(posicao);
  if (tamanho < 2 || posicao + tamanho > buffer.length) return null;
  return { marcador, inicio: posicao, fim: posicao + tamanho };
}

function marcadorSemTamanho(marcador: number) {
  return marcador === 0xd8 || marcador === 0x01 || (marcador >= 0xd0 && marcador <= 0xd7);
}

function quadroJpegValido(buffer: Buffer, { inicio, fim }: SegmentoJpeg) {
  return fim - inicio >= 8 && buffer.readUInt16BE(inicio + 3) > 0 && buffer.readUInt16BE(inicio + 5) > 0;
}
