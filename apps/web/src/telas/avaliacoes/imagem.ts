import { ErroDaApi } from '../../api/cliente';

/** Limite da API (`LIMITE_FOTO_AVALIACAO`). */
export const LIMITE_FOTO = 20 * 1024 * 1024;
/** Como o aplicativo prepara a foto (`useFotosAvaliacao.ts`): até 2400 px de largura, JPEG a 0,9. */
const LARGURA_MAXIMA = 2400;
const QUALIDADE = 0.9;
export const TIPOS_ACEITOS = ['image/jpeg', 'image/png'];

/** Recusa antes do envio; a mensagem vai direto para a tela. */
export class FotoRecusada extends Error {}

interface Imagem { width: number; height: number; close?: () => void }
export interface Desenhista {
  decodificar(arquivo: Blob): Promise<Imagem>;
  paraJpeg(imagem: Imagem, largura: number, altura: number, qualidade: number): Promise<Blob | null>;
}

const noNavegador: Desenhista = {
  decodificar: (arquivo) => createImageBitmap(arquivo, { imageOrientation: 'from-image' }),
  paraJpeg: (imagem, largura, altura, qualidade) => new Promise((resolver) => {
    const tela = document.createElement('canvas');
    tela.width = largura;
    tela.height = altura;
    const pincel = tela.getContext('2d');
    if (!pincel) return resolver(null);
    // JPEG não tem transparência: sem fundo, ela viraria preto.
    pincel.fillStyle = '#fff';
    pincel.fillRect(0, 0, largura, altura);
    pincel.drawImage(imagem as ImageBitmap, 0, 0, largura, altura);
    tela.toBlob(resolver, 'image/jpeg', qualidade);
  }),
};

/**
 * Redesenha a foto como o aplicativo faz. O arquivo original nunca é enviado: ele pode levar
 * local e aparelho nos metadados, que o redesenho descarta.
 */
export async function prepararFoto(arquivo: Blob, desenhista: Desenhista = noNavegador): Promise<Blob> {
  if (!TIPOS_ACEITOS.includes(arquivo.type)) throw new FotoRecusada('Use uma imagem JPEG ou PNG.');
  // O arquivo escolhido tem o mesmo teto: decodificar um maior pode esgotar a memória da aba.
  if (arquivo.size > LIMITE_FOTO) throw new FotoRecusada('A foto passa de 20 MiB. Escolha um arquivo menor.');
  let imagem: Imagem;
  try {
    imagem = await desenhista.decodificar(arquivo);
  } catch {
    throw new FotoRecusada('Não foi possível ler esta imagem.');
  }
  try {
    const largura = Math.min(LARGURA_MAXIMA, imagem.width);
    const altura = Math.max(1, Math.round((imagem.height * largura) / imagem.width));
    const jpeg = await desenhista.paraJpeg(imagem, largura, altura, QUALIDADE);
    if (!jpeg?.size) throw new FotoRecusada('Não foi possível preparar esta imagem.');
    if (jpeg.size > LIMITE_FOTO) throw new FotoRecusada('A foto passa de 20 MiB.');
    return jpeg;
  } finally {
    imagem.close?.();
  }
}

export type EstadoDaFoto = { tipo: 'fechada' | 'carregando' } | { tipo: 'aberta'; url: string } | { tipo: 'erro'; mensagem: string };

/** Uma foto privada na tela: baixada com o token, mostrada por um endereço local que é revogado ao sair. */
export class FotoAberta {
  private estadoAtual: EstadoDaFoto = { tipo: 'fechada' };
  private readonly ouvintes = new Set<() => void>();
  private pedido = 0;
  private desistencia: AbortController | null = null;

  constructor(
    private readonly ler: (desnecessaria: AbortSignal) => Promise<Blob>,
    private readonly enderecos: Pick<typeof URL, 'createObjectURL' | 'revokeObjectURL'> = URL,
  ) {}

  get estado(): EstadoDaFoto { return this.estadoAtual; }

  acompanhar = (ouvinte: () => void): (() => void) => {
    this.ouvintes.add(ouvinte);
    return () => { this.ouvintes.delete(ouvinte); };
  };

  abrir = async (): Promise<void> => {
    this.fechar();
    const atual = ++this.pedido;
    const desistencia = (this.desistencia = new AbortController());
    this.mudar({ tipo: 'carregando' });
    try {
      const conteudo = await this.ler(desistencia.signal);
      // Fechada ou fora da tela enquanto carregava: não cria endereço que ninguém revogaria.
      if (atual === this.pedido) this.mudar({ tipo: 'aberta', url: this.enderecos.createObjectURL(conteudo) });
    } catch (erro) {
      if (atual === this.pedido) {
        // Falta de resposta ou estouro de prazo chegam com texto técnico: usa o nosso.
        const mensagem = erro instanceof ErroDaApi && erro.status !== 0 ? erro.message
          : 'Não foi possível carregar esta foto. Confira a conexão e tente de novo.';
        this.mudar({ tipo: 'erro', mensagem });
      }
    }
  };

  fechar = (): void => {
    this.pedido += 1;
    this.desistencia?.abort();
    if (this.estadoAtual.tipo === 'aberta') this.enderecos.revokeObjectURL(this.estadoAtual.url);
    this.mudar({ tipo: 'fechada' });
  };

  private mudar(estado: EstadoDaFoto): void {
    this.estadoAtual = estado;
    for (const ouvinte of this.ouvintes) ouvinte();
  }
}
