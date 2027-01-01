import { describe, expect, it, vi } from 'vitest';

import { ErroDaApi } from '../../api/cliente';

import { type Desenhista, FotoAberta, LIMITE_FOTO, prepararFoto } from './imagem';

const jpeg = (tipo = 'image/jpeg') => new Blob(['original'], { type: tipo });
function desenhista(largura: number, altura: number, saida: Blob | null = new Blob(['novo'], { type: 'image/jpeg' })) {
  const paraJpeg = vi.fn(async () => saida);
  const close = vi.fn();
  const d: Desenhista = { decodificar: async () => ({ width: largura, height: altura, close }), paraJpeg };
  return { d, paraJpeg, close, saida };
}

describe('preparar a foto', () => {
  it('redesenha em até 2400 px de largura, JPEG a 0,9, e não manda o original', async () => {
    const { d, paraJpeg, close, saida } = desenhista(4800, 3000);
    await expect(prepararFoto(jpeg('image/png'), d)).resolves.toBe(saida);
    expect(paraJpeg).toHaveBeenCalledWith(expect.anything(), 2400, 1500, 0.9);
    expect(close).toHaveBeenCalled();
  });

  it('não amplia a foto pequena', async () => {
    const { d, paraJpeg } = desenhista(800, 600);
    await prepararFoto(jpeg(), d);
    expect(paraJpeg).toHaveBeenCalledWith(expect.anything(), 800, 600, 0.9);
  });

  it('recusa outro tipo, imagem ilegível e resultado acima do limite', async () => {
    await expect(prepararFoto(jpeg('image/heic'), desenhista(1, 1).d)).rejects.toThrow('JPEG ou PNG');
    await expect(prepararFoto(jpeg(), { ...desenhista(1, 1).d, decodificar: async () => { throw new Error('x'); } })).rejects.toThrow('ler esta imagem');
    await expect(prepararFoto(jpeg(), desenhista(1, 1, null).d)).rejects.toThrow('preparar');
    const grande = { size: LIMITE_FOTO + 1 } as Blob;
    await expect(prepararFoto(jpeg(), desenhista(1, 1, grande).d)).rejects.toThrow('20 MiB');
  });
});

describe('foto privada na tela', () => {
  const enderecos = () => ({ createObjectURL: vi.fn(() => 'blob:1'), revokeObjectURL: vi.fn() });

  it('mostra por endereço local e o revoga ao sair', async () => {
    const urls = enderecos();
    const foto = new FotoAberta(async () => jpeg(), urls);
    await foto.abrir();
    expect(foto.estado).toEqual({ tipo: 'aberta', url: 'blob:1' });
    foto.fechar();
    expect(urls.revokeObjectURL).toHaveBeenCalledWith('blob:1');
  });

  it('saindo antes de chegar, não cria endereço', async () => {
    const urls = enderecos();
    let entregar!: (conteudo: Blob) => void;
    const foto = new FotoAberta(() => new Promise((ok) => { entregar = ok; }), urls);
    const carga = foto.abrir();
    foto.fechar();
    entregar(jpeg());
    await carga;
    expect(urls.createObjectURL).not.toHaveBeenCalled();
  });

  it('a recusa da API vira mensagem', async () => {
    const foto = new FotoAberta(async () => { throw new ErroDaApi(404, 'Foto não encontrada.'); }, enderecos());
    await foto.abrir();
    expect(foto.estado).toEqual({ tipo: 'erro', mensagem: 'Foto não encontrada.' });
  });
});

it('7: prazo estourado mostra texto nosso, não o técnico', async () => {
  const foto = new FotoAberta(async () => { throw new DOMException('signal timed out', 'TimeoutError'); });
  await foto.abrir();
  expect(foto.estado).toMatchObject({ tipo: 'erro', mensagem: expect.stringContaining('Não foi possível carregar esta foto.') });
});

it('13: recusa o arquivo grande antes de decodificar', async () => {
  const decodificar = vi.fn();
  const grande = { type: 'image/jpeg', size: LIMITE_FOTO + 1 } as Blob;
  await expect(prepararFoto(grande, { ...desenhista(1, 1).d, decodificar })).rejects.toThrow('20 MiB');
  expect(decodificar).not.toHaveBeenCalled();
});
