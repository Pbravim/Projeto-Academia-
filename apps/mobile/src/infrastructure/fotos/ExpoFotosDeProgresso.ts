import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

import {
  type FotoDeProgresso, type FotosDeProgresso, FotoSemPermissaoError, lerNomeDoArquivo, nomeDoArquivo,
  type OrigemDaFoto, type Pose,
} from '../../domain/fotos/fotosDeProgresso';

/** Lado maior da foto guardada: nítida em tela cheia sem ocupar o aparelho com o original da câmera. */
export const LADO_MAXIMO_DA_FOTO = 1600;

function apagar(arquivo: File) {
  try { if (arquivo.exists) arquivo.delete(); } catch { /* Sobra de arquivo não impede o uso; a próxima troca tenta de novo. */ }
}

/**
 * Fotos de progresso na pasta privada de documentos do app, em `fotos-progresso/`.
 * A pasta é a única fonte: o nome do arquivo carrega dia e pose, então nada vai ao banco nem ao sync.
 */
export class ExpoFotosDeProgresso implements FotosDeProgresso {
  constructor(private readonly agora: () => number = Date.now, private readonly raizFixa?: Directory) {}

  listar(): Promise<FotoDeProgresso[]> {
    return Promise.resolve(this.lerPasta().map(({ data, pose, arquivo }) => ({ data, pose, uri: arquivo.uri })));
  }

  async adicionar(origem: OrigemDaFoto, data: string, pose: Pose): Promise<FotoDeProgresso | null> {
    const asset = await this.escolher(origem);
    if (!asset) return null;
    const original = new File(asset.uri);
    let temporario: File | null = null;
    try {
      const contexto = ImageManipulator.manipulate(asset.uri);
      if (Math.max(asset.width, asset.height) > LADO_MAXIMO_DA_FOTO) {
        contexto.resize(asset.width >= asset.height ? { width: LADO_MAXIMO_DA_FOTO } : { height: LADO_MAXIMO_DA_FOTO });
      }
      const imagem = await contexto.renderAsync();
      const salva = await imagem.saveAsync({ compress: 0.8, format: SaveFormat.JPEG });
      temporario = new File(salva.uri);

      const raiz = this.raiz();
      raiz.create({ intermediates: true, idempotent: true });
      const anteriores = this.lerPasta().filter((f) => f.data === data && f.pose === pose);
      // Carimbo sempre maior que o da foto trocada, mesmo com o relógio do aparelho atrasado.
      const carimbo = Math.max(this.agora(), ...anteriores.map((f) => f.carimbo + 1));
      const destino = new File(raiz, nomeDoArquivo(data, pose, carimbo));
      temporario.copySync(destino);
      for (const anterior of anteriores) apagar(anterior.arquivo);
      return { data, pose, uri: destino.uri };
    } finally {
      if (temporario) apagar(temporario);
      if (this.noCache(original)) apagar(original);
    }
  }

  remover(foto: FotoDeProgresso): Promise<void> {
    for (const item of this.lerPasta()) {
      if (item.data === foto.data && item.pose === foto.pose) apagar(item.arquivo);
    }
    return Promise.resolve();
  }

  private raiz() {
    return this.raizFixa ?? new Directory(Paths.document, 'fotos-progresso');
  }

  /** Um arquivo por dia e pose: o de maior carimbo vale, e sobra de troca interrompida é apagada. */
  private lerPasta() {
    const raiz = this.raiz();
    if (!raiz.exists) return [];
    const porChave = new Map<string, { data: string; pose: Pose; carimbo: number; arquivo: File }>();
    for (const item of raiz.list()) {
      if (!(item instanceof File)) continue;
      const lido = lerNomeDoArquivo(item.name);
      if (!lido) continue;
      const chave = `${lido.data}_${lido.pose}`;
      const atual = porChave.get(chave);
      if (!atual || lido.carimbo > atual.carimbo) {
        if (atual) apagar(atual.arquivo);
        porChave.set(chave, { ...lido, arquivo: item });
      } else {
        apagar(item);
      }
    }
    return [...porChave.values()];
  }

  private noCache(arquivo: File) {
    return arquivo.uri.startsWith(Paths.cache.uri);
  }

  private async escolher(origem: OrigemDaFoto) {
    if (origem === 'camera') {
      const permissao = await ImagePicker.requestCameraPermissionsAsync();
      if (!permissao.granted) throw new FotoSemPermissaoError();
    }
    const opcoes = { mediaTypes: ['images' as const], quality: 1, exif: false };
    const resultado = origem === 'camera'
      ? await ImagePicker.launchCameraAsync(opcoes)
      : await ImagePicker.launchImageLibraryAsync(opcoes);
    return resultado.canceled ? null : resultado.assets[0] ?? null;
  }
}
