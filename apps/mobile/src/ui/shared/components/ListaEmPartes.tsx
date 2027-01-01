import { type ReactNode, useState } from 'react';

import { useT } from '../i18n';

import { SecondaryButton } from './SecondaryButton';

/** Medido no aparelho: 58 linhas de uma vez deixam a tela 0,35 s sem responder (#172). */
const POR_VEZ = 20;

interface Props<T> {
  itens: readonly T[];
  children: (item: T) => ReactNode;
}

/**
 * Lista longa dentro de uma tela que já rola, onde não cabe outra lista virtualizada: monta 20 itens e o resto a pedido.
 * Desmontar (fechar o grupo) ou trocar a `key` recomeça do início.
 */
export function ListaEmPartes<T>({ itens, children }: Props<T>) {
  const t = useT();
  const [limite, setLimite] = useState(POR_VEZ);
  const restantes = itens.length - limite;
  return (
    <>
      {itens.slice(0, limite).map(children)}
      {restantes > 0 ? (
        <SecondaryButton label={t('common.mostrarMais', { count: restantes })} onPress={() => setLimite((atual) => atual + POR_VEZ)} />
      ) : null}
    </>
  );
}
