import { type FormEvent, useEffect, useState, useSyncExternalStore } from 'react';

import type { ApiDeSenha } from '../../api/senha';
import { useFocoAoAparecer } from '../foco';

import { type EstadoDaRecuperacao, RecuperacaoDeSenha, SENHA_MAXIMA, SENHA_MINIMA } from './recuperacao';

export function RecuperarSenha({ api, emailInicial, onRedefinida, onVoltar }: {
  api: ApiDeSenha; emailInicial: string; onRedefinida: (email: string) => void; onVoltar: () => void;
}) {
  const [recuperacao] = useState(() => new RecuperacaoDeSenha(api));
  const estado = useSyncExternalStore(recuperacao.acompanhar, () => recuperacao.estado);
  useEffect(() => () => recuperacao.encerrar(), [recuperacao]);

  const redefinir = async (codigo: string, senha: string) => {
    if (await recuperacao.redefinir(codigo, senha)) onRedefinida(recuperacao.estado.email);
  };
  return (
    <TelaDeRecuperacao estado={estado} emailInicial={emailInicial} onVoltar={onVoltar}
      onPedir={(email) => { void recuperacao.pedir(email); }} onRedefinir={(codigo, senha) => { void redefinir(codigo, senha); }} />
  );
}

export function TelaDeRecuperacao({ estado, emailInicial, onPedir, onRedefinir, onVoltar }: {
  estado: EstadoDaRecuperacao; emailInicial: string;
  onPedir: (email: string) => void; onRedefinir: (codigo: string, senha: string) => void; onVoltar: () => void;
}) {
  const [email, setEmail] = useState(emailInicial);
  const [codigo, setCodigo] = useState('');
  const [senha, setSenha] = useState('');
  const { passo, enviando, falha, esperando } = estado;
  const noCodigo = passo === 'codigo';
  const campoEmail = useFocoAoAparecer<HTMLInputElement>(!noCodigo);
  const campoCodigo = useFocoAoAparecer<HTMLInputElement>(noCodigo);

  const enviar = (evento: FormEvent) => {
    evento.preventDefault();
    if (noCodigo) onRedefinir(codigo, senha);
    else onPedir(email);
  };

  return (
    <main className="entrar">
      <form className="cartao" onSubmit={enviar}>
        <p className="sobretitulo">Academia</p>
        <h1>Redefinir senha</h1>
        {noCodigo ? (
          <>
            <p id="codigo-apoio" className="apoio" role="status">
              {`Se ${estado.email} estiver cadastrado, o código chega em instantes e vale por 15 minutos. Um novo pedido só vale depois de 1 minuto, até 5 por hora: se você acabou de pedir, use o último código recebido.`}
            </p>
            {/* Para o gerenciador de senhas saber de qual conta é a senha nova. */}
            <input type="email" autoComplete="username" value={estado.email} readOnly hidden />
            <label htmlFor="codigo">Código recebido</label>
            <input ref={campoCodigo} id="codigo" type="text" autoComplete="one-time-code" autoCapitalize="none" spellCheck={false}
              aria-describedby="codigo-apoio" required value={codigo} onChange={(e) => setCodigo(e.target.value)} />
            <label htmlFor="senha-nova">Senha nova</label>
            <input id="senha-nova" type="password" autoComplete="new-password" aria-describedby="senha-nova-apoio" required
              value={senha} onChange={(e) => setSenha(e.target.value)} />
            <p id="senha-nova-apoio" className="apoio">De {SENHA_MINIMA} a {SENHA_MAXIMA} caracteres; acentos e emojis contam mais de um.</p>
          </>
        ) : (
          <>
            <p id="email-apoio" className="apoio">Informe o e-mail da conta para receber um código.</p>
            <label htmlFor="email">E-mail</label>
            <input ref={campoEmail} id="email" type="email" autoComplete="username" aria-describedby="email-apoio" required
              value={email} onChange={(e) => setEmail(e.target.value)} />
          </>
        )}
        {falha ? <p className="erro" role="alert">{falha}</p> : null}
        <button type="submit" disabled={enviando}>{enviando ? 'Aguarde…' : noCodigo ? 'Salvar senha nova' : 'Enviar código'}</button>
        <div className="confirmar">
          {noCodigo ? (
            <button type="button" className="discreto" disabled={enviando || esperando} onClick={() => onPedir(estado.email)}>Reenviar código</button>
          ) : null}
          <button type="button" className="discreto" disabled={enviando} onClick={onVoltar}>Voltar para entrar</button>
        </div>
        {noCodigo && esperando ? <p className="apoio">O reenvio ficará disponível em até um minuto.</p> : null}
      </form>
    </main>
  );
}
