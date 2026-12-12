import { reconhecerArquivoPrivado, reconhecerImagem } from './assinatura-arquivo';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/s2cAAAAASUVORK5CYII=', 'base64');
const jpeg = Buffer.from([
  0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00,
  0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x00, 0xff, 0xd9,
]);

function pdfInventado(total?: number): Buffer {
  const inicio = '%PDF-1.4\n%';
  const fim = '\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\nstartxref\n0\n%%EOF\n';
  const preenchimento = total === undefined ? 16 : total - inicio.length - fim.length;
  return Buffer.from(inicio + 'x'.repeat(preenchimento) + fim, 'latin1');
}

describe('Reconhecimento de arquivos privados', () => {
  it('reconhece PNG, JPEG e PDF pela estrutura e não pelo nome', () => {
    expect(reconhecerImagem(png)).toBe('image/png');
    expect(reconhecerArquivoPrivado(png)).toBe('image/png');
    expect(reconhecerArquivoPrivado(jpeg)).toBe('image/jpeg');
    expect(reconhecerArquivoPrivado(pdfInventado())).toBe('application/pdf');
    expect(reconhecerImagem(pdfInventado())).toBeUndefined();
  });

  it('recusa PDF truncado, cabeçalho falso e conteúdo após o %%EOF', () => {
    const pdf = pdfInventado();
    expect(reconhecerArquivoPrivado(pdf.subarray(0, pdf.length - 8))).toBeUndefined();
    expect(reconhecerArquivoPrivado(Buffer.concat([Buffer.from('%PDX-1.4'), pdf.subarray(8)]))).toBeUndefined();
    expect(reconhecerArquivoPrivado(Buffer.concat([pdf, Buffer.from('<script>')]))).toBeUndefined();
    expect(reconhecerArquivoPrivado(Buffer.from('%PDF-1.4\n%%EOF'))).toBeUndefined();
  });

  it('recusa imagem com assinatura válida e estrutura corrompida', () => {
    expect(reconhecerArquivoPrivado(png.subarray(0, png.length - 4))).toBeUndefined();
    expect(reconhecerArquivoPrivado(jpeg.subarray(0, jpeg.length - 1))).toBeUndefined();
    expect(reconhecerArquivoPrivado(Buffer.from('texto qualquer com mais de trinta e dois bytes'))).toBeUndefined();
  });

  it('percorre segmentos JPEG: exige quadro antes do SOS, dimensões e tamanhos coerentes', () => {
    const jpegCom = (...segmentos: number[][]) => Buffer.from([0xff, 0xd8, ...segmentos.flat(), 0xff, 0xd9]);
    const sof = (altura: number, largura: number, tamanho = 0x0b) => [0xff, 0xc0, 0x00, tamanho, 0x08, 0x00, altura, 0x00, largura, 0x01, 0x01, 0x11, 0x00];
    const sos = [0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x00];
    const app0 = [0xff, 0xe0, 0x00, 0x04, 0x00, 0x00];
    expect(reconhecerImagem(jpegCom(sof(1, 1), sos))).toBe('image/jpeg');
    expect(reconhecerImagem(jpegCom(app0, [0xff, 0xd0], [0xff, 0xff, 0x01], sof(2, 3), sos))).toBe('image/jpeg');
    expect(reconhecerImagem(jpegCom(app0, sos, sof(1, 1)))).toBeUndefined();
    expect(reconhecerImagem(jpegCom(sof(0, 1), sos))).toBeUndefined();
    expect(reconhecerImagem(jpegCom(sof(1, 0), sos))).toBeUndefined();
    expect(reconhecerImagem(jpegCom(sof(1, 1, 0x07), sos))).toBeUndefined();
    expect(reconhecerImagem(jpegCom([0xff, 0xe0, 0x00, 0x01, 0x00, 0x00], sof(1, 1), sos))).toBeUndefined();
    expect(reconhecerImagem(jpegCom([0xff, 0xe0, 0x7f, 0xff], sof(1, 1), sos))).toBeUndefined();
    expect(reconhecerImagem(jpegCom([0x00, 0xe0, 0x00, 0x04, 0x00, 0x00], sof(1, 1), sos))).toBeUndefined();
    expect(reconhecerImagem(jpegCom(app0, app0))).toBeUndefined();
  });

  it('gera PDF de teste com o tamanho exato pedido', () => {
    expect(pdfInventado(20_000_000)).toHaveLength(20_000_000);
    expect(reconhecerArquivoPrivado(pdfInventado(20_000_000))).toBe('application/pdf');
  });
});
