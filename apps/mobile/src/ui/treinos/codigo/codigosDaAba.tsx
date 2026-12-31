import { PerguntaDoLink } from './avisos';
import { CampoCodigoTreino } from './CampoCodigoTreino';
import { CompartilharPorCodigo } from './CompartilharPorCodigo';
import type { CodigosTreinoDaAba, CodigosTreinoDaTela } from './tipos';

/** As duas entradas do compartilhamento por código na aba Treinos, montadas por quem monta o app. */
export function codigosDaAba(deps: CodigosTreinoDaTela): CodigosTreinoDaAba {
  return {
    campo: (onDocumento, codigoInicial) => (
      <CampoCodigoTreino codigos={deps} onDocumento={onDocumento} codigoInicial={codigoInicial} />
    ),
    compartilhar: (treinoId, temPendencias) => (
      <CompartilharPorCodigo treinoId={treinoId} codigos={deps} temPendencias={temPendencias} />
    ),
    pergunta: (abrir, ficar) => <PerguntaDoLink onAbrir={abrir} onFicar={ficar} />,
  };
}
