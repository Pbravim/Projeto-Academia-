import { type FormEvent, useState } from 'react';

import type { ErroDeEntrada } from '../sessao/sessao';

const MENSAGENS: Record<ErroDeEntrada, string> = {
  credenciais: 'E-mail ou senha incorretos.',
  'sem-acesso': 'Esta conta não tem acesso ao painel.',
  rede: 'Sem resposta do servidor. Confira a conexão e tente de novo.',
  servidor: 'Não foi possível entrar agora. Tente de novo em instantes.',
};

export function Entrar({ erro, onEntrar, onRetomar, onDescartar }: {
  erro: ErroDeEntrada | null; onEntrar: (email: string, senha: string) => Promise<void>;
  /** Presente quando há uma sessão guardada que uma falha passageira não deixou retomar. */
  onRetomar?: () => Promise<void>;
  /** Apaga a sessão guardada. */
  onDescartar?: () => void;
}) {
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [retomando, setRetomando] = useState(false);

  const retomar = async () => {
    setRetomando(true);
    try { await onRetomar?.(); } finally { setRetomando(false); }
  };

  const enviar = async (evento: FormEvent) => {
    evento.preventDefault();
    if (enviando || retomando) return;
    setEnviando(true);
    try { await onEntrar(email, senha); } finally { setEnviando(false); }
  };

  return (
    <main className="entrar">
      <form className="cartao" onSubmit={(evento) => { void enviar(evento); }}>
        <p className="sobretitulo">Academia</p>
        <h1>Painel</h1>
        <p className="apoio">Entre com a conta do aplicativo. O acesso é de administradores, da equipe e de personal com cadastro aprovado e acesso liberado ao piloto profissional.</p>

        <label htmlFor="email">E-mail</label>
        <input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />

        <label htmlFor="senha">Senha</label>
        <input id="senha" type="password" autoComplete="current-password" required value={senha} onChange={(e) => setSenha(e.target.value)} />

        {erro ? <p className="erro" role="alert">{MENSAGENS[erro]}</p> : null}
        {onRetomar ? (
          <div className="aviso">
            <p>
              Há uma sessão guardada nesta aba, que não deu para retomar agora. Tentar de novo volta a ela sem pedir a senha; para
              entrar com e-mail e senha, use os campos acima.
            </p>
            <div className="confirmar">
              <button type="button" className="discreto" disabled={enviando || retomando} onClick={() => { void retomar(); }}>
                {retomando ? 'Tentando…' : 'Tentar de novo'}
              </button>
              <button type="button" className="discreto" disabled={enviando || retomando} onClick={onDescartar}>Usar outra conta</button>
            </div>
          </div>
        ) : null}
        <button type="submit" disabled={enviando || retomando}>{enviando ? 'Entrando…' : 'Entrar'}</button>
      </form>
    </main>
  );
}
