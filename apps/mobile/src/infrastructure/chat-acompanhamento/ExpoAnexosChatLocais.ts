import type { TipoAnexoMensagemAcompanhamento } from '@academia/contracts';
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths, UploadType } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import * as Sharing from 'expo-sharing';

import { NotAuthenticatedError } from '../../application/auth/AuthSession';
import { generateId } from '../../shared/utils/generateId';

import { AnexoInvalidoError, anexoPermitido, type AnexosChatLocais, type ArquivoAnexoLocal, LIMITE_ANEXO_CHAT_BYTES, type TransmissaoAnexo } from './AnexosChat';

const extensoes: Record<TipoAnexoMensagemAcompanhamento, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'application/pdf': 'pdf',
};

interface Selecao { uri: string; tipo?: string | null; tamanho?: number | null }

function segmento(valor: string) {
  return valor.replace(/[^\w-]/g, '_');
}

function apagar(arquivo: File | Directory) {
  try { if (arquivo.exists) arquivo.delete(); } catch { /* Cache do sistema: a limpeza seguinte remove o resto. */ }
}

/**
 * Anexos do chat no cache privado do app, em `chat-anexos/<conta>/<vínculo>/`.
 * Nada aqui entra no banco local nem no sync offline; o histórico de anexos é sempre online.
 */
export class ExpoAnexosChatLocais implements AnexosChatLocais {
  private readonly raiz: Directory;

  constructor(private readonly contaAtual: () => string | null | undefined, raiz?: Directory) {
    this.raiz = raiz ?? new Directory(Paths.cache, 'chat-anexos');
  }

  async escolher(origem: 'foto' | 'pdf', vinculoId: string): Promise<ArquivoAnexoLocal | null> {
    const selecao = origem === 'foto' ? await this.escolherFoto() : await this.escolherPdf();
    if (!selecao) return null;
    const original = new File(selecao.uri);
    try {
      const tipo = anexoPermitido(selecao.tipo, selecao.tamanho ?? original.size);
      const destino = new File(this.pasta(vinculoId), `${generateId()}.${extensoes[tipo]}`);
      original.copySync(destino);
      const tamanho = destino.size;
      if (!tamanho || tamanho > LIMITE_ANEXO_CHAT_BYTES) {
        apagar(destino);
        throw new AnexoInvalidoError('tamanho');
      }
      return { uri: destino.uri, tipo, tamanho };
    } finally {
      if (this.temporarioDoPicker(original)) apagar(original);
    }
  }

  descartar(arquivo: ArquivoAnexoLocal) {
    if (arquivo.uri.startsWith(this.raiz.uri)) apagar(new File(arquivo.uri));
  }

  async transmitir({ url, token, tentativaId, arquivo, aoProgredir }: TransmissaoAnexo) {
    const resultado = await new File(arquivo.uri).upload(url, {
      httpMethod: 'POST',
      uploadType: UploadType.MULTIPART,
      fieldName: 'arquivo',
      mimeType: arquivo.tipo,
      parameters: { tentativaId },
      headers: { Authorization: `Bearer ${token}` },
      onProgress: ({ bytesSent, totalBytes }) => {
        if (totalBytes > 0) aoProgredir?.(Math.min(1, bytesSent / totalBytes));
      },
    });
    return { status: resultado.status, corpo: resultado.body };
  }

  abrirTemporario(vinculoId: string, tipo: TipoAnexoMensagemAcompanhamento, bytes: Uint8Array) {
    const arquivo = new File(this.pasta(vinculoId), `${generateId()}.${extensoes[tipo]}`);
    arquivo.create();
    arquivo.write(bytes);
    return { uri: arquivo.uri, apagar: () => apagar(arquivo) };
  }

  /**
   * No Android o shareAsync resolve ao disparar o intent, antes do visualizador ler o arquivo:
   * o último PDF compartilhado fica no cache privado até o próximo compartilhamento, a próxima
   * partida do app ou a troca de conta. Falha apaga na hora.
   */
  async compartilharPdf(vinculoId: string, bytes: Uint8Array) {
    if (!(await Sharing.isAvailableAsync())) throw new Error('Visualizador indisponível neste dispositivo.');
    this.pdfCompartilhado?.apagar();
    this.pdfCompartilhado = null;
    const temporario = this.abrirTemporario(vinculoId, 'application/pdf', bytes);
    try {
      await Sharing.shareAsync(temporario.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' });
      this.pdfCompartilhado = temporario;
    } catch (erro) {
      temporario.apagar();
      throw erro;
    }
  }

  private pdfCompartilhado: { apagar(): void } | null = null;

  /**
   * Na partida nada está pendente (o pendente vive só na memória da tela), então tudo o que
   * sobrou de uma execução interrompida (envio, prévia ou PDF aberto) é órfão, inclusive da conta atual.
   */
  limparTudo() {
    apagar(this.raiz);
  }

  /** Remove anexos temporários de qualquer conta diferente da atual (ou de todas, sem sessão). */
  limparOutrasContas() {
    if (!this.raiz.exists) return;
    const atual = this.contaAtual();
    for (const item of this.raiz.list()) {
      if (!atual || item.name !== segmento(atual)) apagar(item);
    }
  }

  private pasta(vinculoId: string) {
    const conta = this.contaAtual();
    if (!conta) throw new NotAuthenticatedError();
    const pasta = new Directory(this.raiz, segmento(conta), segmento(vinculoId));
    pasta.create({ intermediates: true, idempotent: true });
    return pasta;
  }

  private temporarioDoPicker(arquivo: File) {
    return arquivo.uri.startsWith(Paths.cache.uri) && !arquivo.uri.startsWith(this.raiz.uri);
  }

  private async escolherFoto(): Promise<Selecao | null> {
    const resultado = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, exif: false });
    const asset = resultado.canceled ? undefined : resultado.assets[0];
    if (!asset) return null;
    const tipo = asset.mimeType?.toLowerCase();
    if (tipo === 'image/jpeg' || tipo === 'image/png') return { uri: asset.uri, tipo, tamanho: asset.fileSize };
    // HEIC/WebP e afins viram JPEG para o servidor reconhecer a estrutura.
    const imagem = await ImageManipulator.manipulate(asset.uri).renderAsync();
    const convertida = await imagem.saveAsync({ compress: 0.9, format: SaveFormat.JPEG });
    const origem = new File(asset.uri);
    if (this.temporarioDoPicker(origem)) apagar(origem);
    return { uri: convertida.uri, tipo: 'image/jpeg' };
  }

  private async escolherPdf(): Promise<Selecao | null> {
    const resultado = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true, multiple: false });
    const asset = resultado.canceled ? undefined : resultado.assets[0];
    if (!asset) return null;
    const tipo = asset.mimeType ?? (asset.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : null);
    return { uri: asset.uri, tipo, tamanho: asset.size };
  }
}

/**
 * Limpeza do cache de anexos ao montar a sessão: tudo na partida, as outras contas a cada
 * troca de conta ou logout. Falha de limpeza só é registrada; não impede o app de subir.
 */
export function iniciarLimpezaAnexosChat(
  locais: Pick<ExpoAnexosChatLocais, 'limparTudo' | 'limparOutrasContas'>,
  sessao: { subscribe(ouvinte: () => void): () => void },
  registrarErro: (erro: Error) => void,
) {
  const limpar = (acao: () => void) => {
    try { acao(); } catch (erro) { registrarErro(erro instanceof Error ? erro : new Error(String(erro))); }
  };
  limpar(() => locais.limparTudo());
  return sessao.subscribe(() => limpar(() => locais.limparOutrasContas()));
}
