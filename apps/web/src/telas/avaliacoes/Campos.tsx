import type { GorduraAvaliacao, SexoAvaliacao } from '@academia/contracts';

import { gerarId } from '../fichas/id';

import {
  type CamposAvaliacao, camposMedida, camposTexto, dobras, type ErroDeCampo, limiteItens, lerData, ROTULOS, ROTULOS_DAS_DOBRAS,
} from './formulario';

type Alterar = (mudanca: (atual: CamposAvaliacao) => CamposAvaliacao) => void;

function CampoDeData({ id, rotulo, valor, incompleta, erro, onMudar }: {
  id: 'data' | 'nascimento'; rotulo: string; valor: string; incompleta?: boolean; erro?: string;
  onMudar: (valor: string, incompleta: boolean) => void;
}) {
  // Uma data pela metade não muda o valor do campo: por isso também se olha ao teclar e ao sair.
  const conferir = (campo: HTMLInputElement) => {
    const lido = lerData(campo);
    if (lido.valor !== valor || lido.incompleta !== Boolean(incompleta)) onMudar(lido.valor, lido.incompleta);
  };
  return (
    <div className="numero">
      <label htmlFor={`av-${id}`}>{rotulo}</label>
      <input id={`av-${id}`} type="date" value={valor} aria-invalid={Boolean(erro)} aria-describedby={`av-${id}-erro`}
        onChange={(evento) => conferir(evento.target)} onKeyUp={(evento) => conferir(evento.currentTarget)}
        onBlur={(evento) => conferir(evento.target)} />
      <span id={`av-${id}-erro`} className="erro-campo">{erro}</span>
    </div>
  );
}

function Campo({ id, rotulo, valor, onMudar, erro, numerico, max, area }: {
  id: string; rotulo: string; valor: string; onMudar: (valor: string) => void; erro?: string;
  numerico?: boolean; max?: number; area?: boolean;
}) {
  const props = {
    id: `av-${id}`, value: valor, maxLength: max, 'aria-invalid': Boolean(erro), 'aria-describedby': `av-${id}-erro`,
  };
  return (
    <div className="numero">
      <label htmlFor={props.id}>{rotulo}</label>
      {area ? <textarea {...props} rows={3} onChange={(evento) => onMudar(evento.target.value)} />
        : <input {...props} type="text" inputMode={numerico ? 'decimal' : undefined} onChange={(evento) => onMudar(evento.target.value)} />}
      <span id={`av-${id}-erro`} className="erro-campo">{erro}</span>
    </div>
  );
}

export function CamposDaAvaliacao({ campos, erros, corrigindo, bloqueado, gordura, onAlterar }: {
  campos: CamposAvaliacao;
  /** Só os que já devem aparecer. */
  erros: ErroDeCampo[];
  /** Na correção a data da medição não muda. */
  corrigindo: boolean;
  bloqueado: boolean;
  /** Calculada pela API no último salvamento. */
  gordura?: GorduraAvaliacao;
  onAlterar: Alterar;
}) {
  const erro = (campo: string) => erros.find((item) => item.campo === campo)?.mensagem;
  const trocar = <K extends keyof CamposAvaliacao>(campo: K, valor: CamposAvaliacao[K]) =>
    onAlterar((atual) => ({ ...atual, [campo]: valor }));
  const trocarData = (campo: 'data' | 'nascimento') => (valor: string, incompleta: boolean) =>
    onAlterar((atual) => ({ ...atual, [campo]: valor, incompletas: { ...atual.incompletas, [campo]: incompleta } }));
  const mudarCircunferencia = (chave: string, campo: 'nome' | 'valor', valor: string) => onAlterar((atual) => ({
    ...atual, circunferencias: atual.circunferencias.map((linha) => (linha.chave === chave ? { ...linha, [campo]: valor } : linha)),
  }));
  const mudarTeste = (chave: string, campo: 'nome' | 'resultado' | 'unidade', valor: string) => onAlterar((atual) => ({
    ...atual, testes: atual.testes.map((linha) => (linha.chave === chave ? { ...linha, [campo]: valor } : linha)),
  }));

  return (
    <fieldset className="exercicio" disabled={bloqueado}>
      {!corrigindo && <CampoDeData id="data" rotulo={ROTULOS.data} valor={campos.data} incompleta={campos.incompletas?.data}
        erro={erro('data')} onMudar={trocarData('data')} />}
      {camposTexto.map((campo) => (
        <Campo key={campo} id={campo} rotulo={ROTULOS[campo]} area max={4000} valor={campos[campo]} onMudar={(valor) => trocar(campo, valor)} />
      ))}

      <h3>Medidas corporais</h3>
      <div className="numeros">
        {camposMedida.map((campo) => (
          <Campo key={campo} id={campo} rotulo={ROTULOS[campo]} numerico valor={campos[campo]} erro={erro(campo)}
            onMudar={(valor) => trocar(campo, valor)} />
        ))}
      </div>

      <h3>Circunferências</h3>
      {campos.circunferencias.map((linha, i) => (
        <div key={linha.chave} className="numeros">
          <Campo id={`circ-${linha.chave}-nome`} rotulo={`Região medida ${i + 1}`} max={100} valor={linha.nome}
            erro={erro(`circ-${linha.chave}-nome`)} onMudar={(valor) => mudarCircunferencia(linha.chave, 'nome', valor)} />
          <Campo id={`circ-${linha.chave}-valor`} rotulo={`Circunferência ${i + 1} (cm)`} numerico valor={linha.valor}
            erro={erro(`circ-${linha.chave}-valor`)} onMudar={(valor) => mudarCircunferencia(linha.chave, 'valor', valor)} />
          <button type="button" className="discreto" aria-label={`Remover circunferência ${i + 1}`}
            onClick={() => trocar('circunferencias', campos.circunferencias.filter((item) => item.chave !== linha.chave))}>Remover</button>
        </div>
      ))}
      <button type="button" className="discreto" disabled={campos.circunferencias.length >= limiteItens}
        onClick={() => trocar('circunferencias', [...campos.circunferencias, { chave: gerarId(), nome: '', valor: '' }])}>
        Adicionar circunferência
      </button>

      <h3>Dobras cutâneas</h3>
      <p className="apoio">
        Opcional. Com as sete dobras, ou as três do sexo, mais sexo e nascimento, o percentual de gordura é calculado ao salvar.
      </p>
      <div className="numeros">
        {dobras.map((dobra) => (
          <Campo key={dobra} id={`dobra-${dobra}`} rotulo={`${ROTULOS_DAS_DOBRAS[dobra]} (mm)`} numerico valor={campos.dobras[dobra]}
            erro={erro(`dobra-${dobra}`)} onMudar={(valor) => trocar('dobras', { ...campos.dobras, [dobra]: valor })} />
        ))}
      </div>
      <div className="numeros">
        <div className="numero">
          <label htmlFor="av-sexo">Sexo (para a conta do percentual de gordura)</label>
          <select id="av-sexo" value={campos.sexo} onChange={(evento) => trocar('sexo', evento.target.value as SexoAvaliacao | '')}>
            <option value="">Não informado</option>
            <option value="masculino">Masculino</option>
            <option value="feminino">Feminino</option>
          </select>
        </div>
        <CampoDeData id="nascimento" rotulo={ROTULOS.nascimento} valor={campos.nascimento} incompleta={campos.incompletas?.nascimento}
          erro={erro('nascimento')} onMudar={trocarData('nascimento')} />
      </div>
      {gordura && <p className="apoio">Gordura corporal no último salvamento: {gordura.percentual.toLocaleString('pt-BR')} %.</p>}

      <h3>Testes livres</h3>
      {campos.testes.map((linha, i) => (
        <div key={linha.chave} className="numeros">
          {([['nome', 'Nome do teste', 100], ['resultado', 'Resultado', 200], ['unidade', 'Unidade', 40]] as const).map(([campo, rotulo, max]) => (
            <Campo key={campo} id={`teste-${linha.chave}-${campo}`} rotulo={`${rotulo} ${i + 1}`} max={max} valor={linha[campo]}
              erro={erro(`teste-${linha.chave}-${campo}`)} onMudar={(valor) => mudarTeste(linha.chave, campo, valor)} />
          ))}
          <button type="button" className="discreto" aria-label={`Remover teste ${i + 1}`}
            onClick={() => trocar('testes', campos.testes.filter((item) => item.chave !== linha.chave))}>Remover</button>
        </div>
      ))}
      <button type="button" className="discreto" disabled={campos.testes.length >= limiteItens}
        onClick={() => trocar('testes', [...campos.testes, { chave: gerarId(), nome: '', resultado: '', unidade: '' }])}>
        Adicionar teste
      </button>
    </fieldset>
  );
}
