import { formatarData } from '../alunos/formato';

import { type EscolhaDaPosicao, type SituacaoDoAluno } from './posicao';
import { type BlocoEmRascunho, MAXIMO_SEMANA_SEM_FIM } from './rascunho';

const DESCONHECIDA = {
  consultando: 'Consultando a posição atual do aluno…',
  falha: 'Posição atual desconhecida: não foi possível consultar o relatório do ciclo.',
  'nao-compartilha': 'Posição atual desconhecida: o aluno não compartilha o relatório do ciclo.',
  'sem-relatorio': 'Posição atual desconhecida: nenhum relatório do ciclo deste plano chegou ainda.',
  'nao-iniciado': 'Pelo relatório, o aluno ainda não começou o plano: se continuar assim, ele começa do início.',
  encerrado: 'Pelo relatório, o aluno já passou do fim do plano.',
};

/** O personal diz em que bloco e semana o aluno continua: parte da confirmação quando os blocos mudam. */
export function EscolhaDaPosicaoDoAluno({ situacao, blocos, escolha, desabilitado, onEscolher }: {
  situacao: SituacaoDoAluno; blocos: BlocoEmRascunho[]; escolha: EscolhaDaPosicao | null; desabilitado: boolean;
  onEscolher: (escolha: EscolhaDaPosicao) => void;
}) {
  const bloco = blocos.find((item) => item.chave === escolha?.chave);
  return (
    <fieldset className="campos">
      <legend>Onde o aluno continua</legend>
      <p>Escolha o bloco e a semana em que o aluno continua. Vale no dia em que ele aplicar a versão nova; quem ainda não começou o plano começa do início.</p>
      <p role="status">
        {situacao.tipo === 'posicao'
          ? `Posição atual do aluno: bloco ${situacao.nome}, semana ${situacao.semana ?? 'desconhecida'} (relatório de ${formatarData(situacao.atualizadoEm)}).`
          : DESCONHECIDA[situacao.tipo]}
      </p>
      <label htmlFor="posicao-bloco">Bloco em que o aluno continua</label>
      <select id="posicao-bloco" value={bloco?.chave ?? ''} disabled={desabilitado}
        onChange={(evento) => onEscolher({ chave: evento.target.value, semana: '' })}>
        <option value="" disabled>Escolha o bloco</option>
        {blocos.map((item, indice) => <option key={item.chave} value={item.chave}>{`Bloco ${indice + 1}: ${item.nome}`}</option>)}
      </select>
      <label htmlFor="posicao-semana">Semana no bloco</label>
      <input id="posicao-semana" type="number" inputMode="numeric" min={1} max={Number(bloco?.semanas) || MAXIMO_SEMANA_SEM_FIM}
        value={bloco ? escolha!.semana : ''} disabled={desabilitado || !bloco}
        onChange={(evento) => onEscolher({ chave: bloco!.chave, semana: evento.target.value })} />
    </fieldset>
  );
}
