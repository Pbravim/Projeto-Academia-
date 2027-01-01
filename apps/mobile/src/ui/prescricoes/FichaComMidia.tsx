import type { ExercicioDePrescricao, PrescricaoRecebida } from '@academia/contracts';
import { File, Paths } from 'expo-file-system';
import { useEffect, useState } from 'react';

import type { PrescricoesApi } from '../../infrastructure/prescricoes/PrescricoesApi';
import { generateId } from '../../shared/utils/generateId';
import { ExerciseMediaViewer } from '../exercises/components/ExerciseMediaViewer';
import { SecondaryButton } from '../shared/components/SecondaryButton';

import { ItensDaFicha } from './FichaDoAluno';
import { CarregandoPrescricao, FalhaPrescricao, ResumoFicha, usePrescricaoUi } from './PrescricaoUi';

type Api = Partial<Pick<PrescricoesApi, 'midia'>>;
interface Origem {
  mediaLocal: string | null;
  mediaOnline: string | null;
}
const extensoes: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp',
  'video/mp4': 'mp4', 'video/quicktime': 'mov',
};

/** A ficha como o aluno a vê, com a mídia dos exercícios. `itens`: só a lista de exercícios, para a tela que já tem cabeçalho. */
export function FichaComMidia({ ficha, api, itens = false }: { ficha: PrescricaoRecebida; api: Api; itens?: boolean }) {
  const [selecionado, setSelecionado] = useState<ExercicioDePrescricao>();
  const abrirMidia = api.midia ? setSelecionado : undefined;
  return (
    <>
      {itens ? <ItensDaFicha ficha={ficha} abrirMidia={abrirMidia} /> : <ResumoFicha paraAluno ficha={ficha} abrirMidia={abrirMidia} />}
      {selecionado ? <VisualizarMidia key={`${ficha.id}/${ficha.versao}/${selecionado.id}`} api={api} ficha={ficha}
        item={selecionado} fechar={() => setSelecionado(undefined)} /> : null}
    </>
  );
}

function VisualizarMidia({ api, ficha, item, fechar }: { api: Api; ficha: PrescricaoRecebida; item: ExercicioDePrescricao; fechar: () => void }) {
  const { texto } = usePrescricaoUi();
  const [origem, setOrigem] = useState<Origem | 'erro'>();
  const [tentativa, setTentativa] = useState(0);
  const { id, versao } = ficha;
  useEffect(() => {
    let vigente = true;
    let arquivo: File | undefined;
    const carregar = async () => {
      const midia = await api.midia?.(id, versao, item.id);
      if (!vigente) return;
      if (!midia) throw new Error('Mídia indisponível');
      if ('url' in midia) {
        setOrigem({ mediaOnline: midia.url, mediaLocal: null });
        return;
      }
      const ext = extensoes[midia.tipo];
      if (!ext) throw new Error('Formato indisponível');
      arquivo = new File(Paths.cache, `prescricao-${generateId()}.${ext}`);
      arquivo.create();
      arquivo.write(midia.bytes);
      setOrigem({ mediaLocal: arquivo.uri, mediaOnline: null });
    };
    setOrigem(undefined);
    void carregar().catch(() => { if (vigente) setOrigem('erro'); });
    return () => {
      vigente = false;
      try { if (arquivo?.exists) arquivo.delete(); } catch { /* O cache do sistema é temporário. */ }
    };
  }, [api, id, item.id, tentativa, versao]);
  if (origem && origem !== 'erro') return <ExerciseMediaViewer visible inline temporaria exercicioNome={item.nome} {...origem} onClose={fechar} />;
  return (
    <>
      {origem === 'erro' ? <FalhaPrescricao repetir={() => setTentativa((valor) => valor + 1)} /> : <CarregandoPrescricao />}
      <SecondaryButton label={texto.fechar} onPress={fechar} />
    </>
  );
}
