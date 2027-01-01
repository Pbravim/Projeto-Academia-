import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

import {
  type FotoDeProgresso, type FotosDeProgresso, FotoSemPermissaoError, lerNomeDoArquivo, nomeDoArquivo,
  type OrigemDaFoto, type Pose,
} from '../../domain/fotos/fotosDeProgresso';

/** Lado maior da foto guardada: nítida em tela cheia sem ocupar o aparelho com o original da câmera. */
export const LADO_MAXIMO_DA_FOTO = 1600;

const SUFIXO_PARCIAL = '.parcial';

function apagar(arquivo: File) {
  try { if (arquivo.exists) arquivo.delete(); } catch { /* Sobra de arquivo não impede o uso; a próxima troca tenta de novo. */ }
}

/**
 * Fotos de progresso na pasta privada de documentos do app, em `fotos-progresso/<conta>/`.
 * A pasta é a única fonte: o nome do arquivo carrega dia e pose, então nada vai ao banco nem ao sync.
 *
 * Cada conta só enxerga a própria pasta. Fotos tiradas sem conta ficam soltas em `fotos-progresso/`
 * e passam para a primeira conta que entrar no aparelho sem ter pasta ainda, para quem começou a
 * usar o app antes de criar a conta não perder o histórico.
 */
export class ExpoFotosDeProgresso implements FotosDeProgresso {
  constructor(
    private readonly agora: () => number = Date.now,
    private readonly raizFixa?: Directory,
    private readonly contaAtual: () => string | null | undefined = () => null,
  ) {}

  listar(): Promise<FotoDeProgresso[]> {
    return Promise.resolve(this.lerPasta(this.pasta()).map(({ data, pose, arquivo }) => ({ data, pose, uri: arquivo.uri })));
  }

  async adicionar(origem: OrigemDaFoto, data: string, pose: Pose): Promise<FotoDeProgresso | null> {
    // A pasta é a da conta de quando o aluno pediu a foto, mesmo que a sessão mude com a câmera aberta.
    const raiz = this.pasta();
    const asset = await this.escolher(origem);
    if (!asset) return null;
    const original = new File(asset.uri);
    let temporario: File | null = null;
    let parcial: File | null = null;
    try {
      const contexto = ImageManipulator.manipulate(asset.uri);
      if (Math.max(asset.width, asset.height) > LADO_MAXIMO_DA_FOTO) {
        contexto.resize(asset.width >= asset.height ? { width: LADO_MAXIMO_DA_FOTO } : { height: LADO_MAXIMO_DA_FOTO });
      }
      const imagem = await contexto.renderAsync();
      const salva = await imagem.saveAsync({ compress: 0.8, format: SaveFormat.JPEG });
      temporario = new File(salva.uri);

      raiz.create({ intermediates: true, idempotent: true });
      const anteriores = this.lerPasta(raiz).filter((f) => f.data === data && f.pose === pose);
      // Carimbo sempre maior que o da foto trocada, mesmo com o relógio do aparelho atrasado.
      const carimbo = Math.max(this.agora(), ...anteriores.map((f) => f.carimbo + 1));
      const nome = nomeDoArquivo(data, pose, carimbo);
      // Copia com nome provisório e só então renomeia: cópia interrompida nunca passa por foto válida.
      parcial = new File(raiz, `${nome}${SUFIXO_PARCIAL}`);
      apagar(parcial);
      temporario.copySync(parcial);
      parcial.rename(nome);
      parcial = null;
      for (const anterior of anteriores) apagar(anterior.arquivo);
      return { data, pose, uri: new File(raiz, nome).uri };
    } finally {
      if (parcial) apagar(parcial);
      if (temporario) apagar(temporario);
      if (this.noCache(original)) apagar(original);
    }
  }

  async remover(foto: FotoDeProgresso): Promise<void> {
    // Aqui a falha sobe: dizer que apagou uma foto que continua no aparelho seria mentira.
    // Pelo endereço, não só por dia e pose: uma foto de outra conta ainda na tela não apaga a desta.
    for (const item of this.lerPasta(this.pasta())) {
      if (item.arquivo.uri === foto.uri && item.arquivo.exists) item.arquivo.delete();
    }
  }

  /** A conta foi excluída: apaga a pasta dela. A falha sobe, para quem chamou tentar de novo depois. */
  esquecer(conta: string): void {
    const daConta = this.pastaDa(conta);
    if (daConta.exists) daConta.delete();
  }

  private base() {
    return this.raizFixa ?? new Directory(Paths.document, 'fotos-progresso');
  }

  private pastaDa(conta: string) {
    return new Directory(this.base(), `conta-${conta.replace(/[^\w-]/g, '_')}`);
  }

  private pasta() {
    const base = this.base();
    const conta = this.contaAtual();
    if (!conta) return base;
    const daConta = this.pastaDa(conta);
    if (!daConta.exists && base.exists) {
      const semConta = this.lerPasta(base);
      if (semConta.length > 0) {
        daConta.create({ intermediates: true, idempotent: true });
        for (const { arquivo } of semConta) {
          try { arquivo.moveSync(daConta); } catch { /* A que não mudou de pasta continua sem conta; nada se perde. */ }
        }
      }
    }
    return daConta;
  }

  /** Um arquivo por dia e pose: o de maior carimbo vale, e sobra de troca interrompida é apagada. */
  private lerPasta(raiz: Directory) {
    if (!raiz.exists) return [];
    const porChave = new Map<string, { data: string; pose: Pose; carimbo: number; arquivo: File }>();
    for (const item of raiz.list()) {
      if (!(item instanceof File)) continue;
      if (item.name.endsWith(SUFIXO_PARCIAL)) {
        apagar(item);
        continue;
      }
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
