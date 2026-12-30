import { useCallback, useEffect, useState } from 'react';

import type { ApiDoPiloto, ContaDoPiloto } from '../../api/piloto';

import { acaoPossivel, aplicarEstado, mensagemDeFalha, situacao } from './situacao';

export function Piloto({ api }: { api: ApiDoPiloto }) {
  const [contas, setContas] = useState<ContaDoPiloto[] | null>(null);
  const [cursor, setCursor] = useState<string | undefined>();
  const [falha, setFalha] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [emCurso, setEmCurso] = useState<string | null>(null);
  const [confirmando, setConfirmando] = useState<string | null>(null);

  const carregar = useCallback(async (de?: string) => {
    setFalha(null);
    try {
      const lista = await api.contas(de);
      setContas((atuais) => (de && atuais ? [...atuais, ...lista.contas] : lista.contas));
      setCursor(lista.proximoCursor);
    } catch (erro) {
      setFalha(mensagemDeFalha(erro));
    }
  }, [api]);
  useEffect(() => { void carregar(); }, [carregar]);

  const mudar = async (conta: ContaDoPiloto, acao: 'liberar' | 'revogar') => {
    setFalha(null);
    setAviso(null);
    setConfirmando(null);
    setEmCurso(conta.userId);
    try {
      const estado = await (acao === 'liberar' ? api.liberar(conta.userId) : api.revogar(conta.userId));
      setContas((atuais) => atuais && aplicarEstado(atuais, estado));
      setAviso(`${conta.nome}: acesso ao piloto ${acao === 'liberar' ? 'liberado' : 'revogado'}.`);
    } catch (erro) {
      setFalha(mensagemDeFalha(erro));
    } finally {
      setEmCurso(null);
    }
  };

  return (
    <section className="lista lista-larga" aria-label="Contas do piloto profissional">
      <div className="lista-topo">
        <h2>{contas ? `${contas.length} ${contas.length === 1 ? 'conta' : 'contas'}` : 'Contas'}</h2>
        <button type="button" className="discreto" onClick={() => void carregar()}>Atualizar</button>
      </div>
      <p className="apoio">Personais com cadastro aprovado, e quem ainda tem o acesso liberado. Revogar tira o acesso na hora.</p>
      {aviso && <p className="aviso" role="status">{aviso}</p>}
      {falha && <p className="erro" role="alert">{falha}</p>}
      {!contas && !falha && <p className="vazio">Carregando…</p>}
      {contas?.length === 0 && <p className="vazio">Nenhum cadastro aprovado ainda.</p>}
      <ul>
        {contas?.map((conta) => {
          const acao = acaoPossivel(conta);
          const ocupado = emCurso === conta.userId;
          return (
            <li key={conta.userId} className="linha linha-parada linha-com-acao">
              <div className="linha-texto">
                <span className="linha-nome">{conta.nome}</span>
                <span className="linha-apoio">CREF {conta.numeroRegistro} · {conta.conselhoRegional}</span>
                <span className="linha-apoio">{situacao(conta)}</span>
              </div>
              {acao === 'liberar' && (
                <button type="button" className="acao" disabled={ocupado} onClick={() => void mudar(conta, 'liberar')}>
                  {ocupado ? 'Liberando…' : 'Liberar'}
                </button>
              )}
              {acao === 'revogar' && confirmando !== conta.userId && (
                <button type="button" className="discreto" disabled={ocupado} onClick={() => setConfirmando(conta.userId)}>
                  {ocupado ? 'Revogando…' : 'Revogar'}
                </button>
              )}
              {acao === 'revogar' && confirmando === conta.userId && (
                <div className="confirmar">
                  <button type="button" className="acao perigo" onClick={() => void mudar(conta, 'revogar')}>Revogar o acesso</button>
                  <button type="button" className="discreto" onClick={() => setConfirmando(null)}>Manter</button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {cursor && <button type="button" className="discreto" onClick={() => void carregar(cursor)}>Carregar mais</button>}
    </section>
  );
}
