import { type FormEvent, useCallback, useEffect, useState } from 'react';

import type { ApiDeCadastros, Pedido } from '../../api/cadastros';
import { ErroDaApi } from '../../api/cliente';

import {
  espera, formatarDia, hojeIso, mensagemDeFalha, montarDecisao, type Rascunho, RESULTADOS, rodadaDoPedido, rotuloDaRevalidacao,
} from './decisao';

type Aba = 'pendentes' | 'revalidacoes';

const RASCUNHO_VAZIO: Rascunho = { resultado: 'APROVADO', motivo: '', validadeCip: '' };

export function Cadastros({ api }: { api: ApiDeCadastros }) {
  const [aba, setAba] = useState<Aba>('pendentes');
  return (
    <div className="cadastros">
      <div className="abas" role="tablist" aria-label="Filas de cadastro">
        <button type="button" role="tab" aria-selected={aba === 'pendentes'} className="aba" onClick={() => setAba('pendentes')}>Pedidos pendentes</button>
        <button type="button" role="tab" aria-selected={aba === 'revalidacoes'} className="aba" onClick={() => setAba('revalidacoes')}>Revalidação de CREF</button>
      </div>
      {aba === 'pendentes' ? <Pendentes api={api} /> : <Revalidacoes api={api} />}
    </div>
  );
}

function Pendentes({ api }: { api: ApiDeCadastros }) {
  const [pedidos, setPedidos] = useState<Pedido[] | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [escolhidoId, setEscolhidoId] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    setFalha(null);
    try {
      setPedidos(await api.pendentes());
    } catch (erro) {
      setFalha(mensagemDeFalha(erro));
    }
  }, [api]);
  useEffect(() => { void carregar(); }, [carregar]);

  const escolhido = pedidos?.find((p) => p.id === escolhidoId) ?? null;

  const aoDecidir = (pedido: Pedido, rotulo: string) => {
    setPedidos((atuais) => atuais?.filter((p) => p.id !== pedido.id) ?? null);
    setEscolhidoId(null);
    setAviso(`${pedido.nome}: ${rotulo.toLowerCase()} registrado.`);
  };

  return (
    <div className="fila">
      <section className="lista" aria-label="Pedidos pendentes">
        <div className="lista-topo">
          <h2>{pedidos ? `${pedidos.length} na fila` : 'Fila'}</h2>
          <button type="button" className="discreto" onClick={() => void carregar()}>Atualizar</button>
        </div>
        {aviso && <p className="aviso" role="status">{aviso}</p>}
        {falha && <p className="erro" role="alert">{falha}</p>}
        {!pedidos && !falha && <p className="vazio">Carregando…</p>}
        {pedidos?.length === 0 && <p className="vazio">Nenhum pedido esperando revisão.</p>}
        <ul>
          {pedidos?.map((pedido) => (
            <li key={pedido.id}>
              <button
                type="button"
                className={pedido.id === escolhidoId ? 'linha linha-ativa' : 'linha'}
                aria-current={pedido.id === escolhidoId}
                onClick={() => { setEscolhidoId(pedido.id); setAviso(null); }}
              >
                <span className="linha-nome">{pedido.nome}</span>
                <span className="linha-apoio">CREF {pedido.numeroRegistro} · {pedido.conselhoRegional}</span>
                <span className="linha-apoio">
                  Pedido {espera(pedido.solicitadoEm)}
                  {rodadaDoPedido(pedido) > 1 && ` · ${rodadaDoPedido(pedido)}ª rodada`}
                  {!pedido.temCip && ' · sem CIP'}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="detalhe" aria-label="Pedido escolhido">
        {escolhido
          ? <Revisao key={escolhido.id} api={api} pedido={escolhido} onDecidido={aoDecidir} onMudou={(mensagem) => { setEscolhidoId(null); setAviso(mensagem); void carregar(); }} />
          : <p className="vazio">Escolha um pedido na fila para conferir.</p>}
      </section>
    </div>
  );
}

function Revisao({ api, pedido, onDecidido, onMudou }: {
  api: ApiDeCadastros; pedido: Pedido; onDecidido: (pedido: Pedido, rotulo: string) => void; onMudou: (mensagem: string) => void;
}) {
  const [rascunho, setRascunho] = useState<Rascunho>(RASCUNHO_VAZIO);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const enviar = async (evento: FormEvent) => {
    evento.preventDefault();
    const montada = montarDecisao(pedido, rascunho, hojeIso());
    if (!montada.ok) return setErro(montada.erro);
    setErro(null);
    setEnviando(true);
    try {
      await api.revisar(pedido.id, montada.decisao);
      onDecidido(pedido, RESULTADOS.find((r) => r.valor === rascunho.resultado)!.rotulo);
    } catch (falha) {
      // Pedido que sumiu ou mudou de rodada: volta para a fila já atualizada, com o aviso.
      if (falha instanceof ErroDaApi && (falha.status === 404 || falha.status === 409)) return onMudou(mensagemDeFalha(falha));
      setErro(mensagemDeFalha(falha));
      setEnviando(false);
    }
  };

  const escolhida = RESULTADOS.find((r) => r.valor === rascunho.resultado)!;

  return (
    <>
      <h2>{pedido.nome}</h2>
      <dl className="dados">
        <div><dt>Registro</dt><dd>CREF {pedido.numeroRegistro}</dd></div>
        <div><dt>Conselho</dt><dd>{pedido.conselhoRegional}</dd></div>
        <div><dt>Pedido em</dt><dd>{formatarDia(pedido.solicitadoEm)}</dd></div>
        <div><dt>Rodada</dt><dd>{rodadaDoPedido(pedido)}ª</dd></div>
      </dl>

      {pedido.temCip ? <Cip api={api} id={pedido.id} /> : <p className="vazio">Este pedido veio sem a foto da CIP.</p>}

      <form className="decisao" onSubmit={(e) => void enviar(e)}>
        <fieldset>
          <legend>Decisão</legend>
          {RESULTADOS.map((r) => (
            <label key={r.valor} className="opcao">
              <input
                type="radio" name="resultado" value={r.valor} checked={rascunho.resultado === r.valor}
                onChange={() => setRascunho({ ...rascunho, resultado: r.valor })}
              />
              <span><strong>{r.rotulo}</strong><small>{r.apoio}</small></span>
            </label>
          ))}
        </fieldset>

        {rascunho.resultado === 'APROVADO' && (
          <>
            <label htmlFor="validade">Validade que está na CIP</label>
            <input
              id="validade" type="date" min={hojeIso()} value={rascunho.validadeCip}
              onChange={(e) => setRascunho({ ...rascunho, validadeCip: e.target.value })}
            />
          </>
        )}

        <label htmlFor="motivo">{rascunho.resultado === 'APROVADO' || rascunho.resultado === 'RECUSADO' ? 'Motivo (opcional)' : 'Motivo'}</label>
        <textarea
          id="motivo" rows={3} maxLength={500} value={rascunho.motivo}
          onChange={(e) => setRascunho({ ...rascunho, motivo: e.target.value })}
        />

        {erro && <p className="erro" role="alert">{erro}</p>}
        <button type="submit" disabled={enviando}>{enviando ? 'Registrando…' : escolhida.rotulo}</button>
      </form>
    </>
  );
}

/** A CIP só é buscada quando a pessoa pede, e a imagem some da memória ao trocar de pedido. */
function Cip({ api, id }: { api: ApiDeCadastros; id: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [abrindo, setAbrindo] = useState(false);

  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const abrir = async () => {
    setFalha(null);
    setAbrindo(true);
    try {
      setUrl(URL.createObjectURL(await api.cip(id)));
    } catch (erro) {
      setFalha(mensagemDeFalha(erro));
    } finally {
      setAbrindo(false);
    }
  };

  if (url) return <img className="cip" src={url} alt="Foto da carteira profissional enviada no pedido" />;
  return (
    <div className="cip-fechada">
      <button type="button" className="discreto" disabled={abrindo} onClick={() => void abrir()}>{abrindo ? 'Abrindo…' : 'Ver a CIP'}</button>
      {falha && <p className="erro" role="alert">{falha}</p>}
    </div>
  );
}

function Revalidacoes({ api }: { api: ApiDeCadastros }) {
  const [pedidos, setPedidos] = useState<Pedido[] | null>(null);
  const [cursor, setCursor] = useState<string | undefined>();
  const [falha, setFalha] = useState<string | null>(null);

  const carregar = useCallback(async (de?: string) => {
    setFalha(null);
    try {
      const fila = await api.revalidacoes(de);
      setPedidos((atuais) => (de && atuais ? [...atuais, ...fila.pedidos] : fila.pedidos));
      setCursor(fila.proximoCursor);
    } catch (erro) {
      setFalha(mensagemDeFalha(erro));
    }
  }, [api]);
  useEffect(() => { void carregar(); }, [carregar]);

  return (
    <section className="lista lista-larga" aria-label="Cadastros a revalidar">
      <p className="apoio">Cadastros aprovados cuja CIP venceu, não tem validade registrada ou chegou à revisão anual. A revalidação começa quando a pessoa reapresenta o cadastro pelo app.</p>
      {falha && <p className="erro" role="alert">{falha}</p>}
      {!pedidos && !falha && <p className="vazio">Carregando…</p>}
      {pedidos?.length === 0 && <p className="vazio">Nenhum cadastro a revalidar.</p>}
      <ul>
        {pedidos?.map((pedido) => (
          <li key={pedido.id} className="linha linha-parada">
            <span className="linha-nome">{pedido.nome}</span>
            <span className="linha-apoio">CREF {pedido.numeroRegistro} · {pedido.conselhoRegional}</span>
            <span className="linha-apoio">
              {rotuloDaRevalidacao(pedido.motivoRevalidacao)}
              {pedido.validadeCip && ` · validade ${formatarDia(pedido.validadeCip)}`}
            </span>
          </li>
        ))}
      </ul>
      {cursor && <button type="button" className="discreto" onClick={() => void carregar(cursor)}>Carregar mais</button>}
    </section>
  );
}
