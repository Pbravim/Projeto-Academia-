import { useEffect } from 'react';

/**
 * Na tela de entrada, quando a sessão acabou com uma avaliação por salvar. Sem o nome do aluno: esta
 * tela pode ser vista por outra pessoa.
 */
export function SessaoInterrompida({ alunos }: { alunos: string[] }) {
  const ha = alunos.length > 0;
  useEffect(() => {
    if (!ha) return undefined;
    const segurar = (evento: BeforeUnloadEvent) => evento.preventDefault();
    window.addEventListener('beforeunload', segurar);
    return () => window.removeEventListener('beforeunload', segurar);
  }, [ha]);
  if (!ha) return null;
  return (
    <p className="aviso" role="alert">
      Sua sessão acabou com {alunos.length === 1 ? 'uma avaliação não salva' : `${alunos.length} avaliações não salvas`}. O que você digitou continua só nesta aba: entre de novo
      com a mesma conta para continuar, sem recarregar nem fechar.
    </p>
  );
}
