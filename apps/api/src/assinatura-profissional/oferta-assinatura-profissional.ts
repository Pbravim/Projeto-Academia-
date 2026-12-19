import type { OfertaAssinaturaProfissional } from '@academia/contracts';

/**
 * ÚNICA fonte do preço, da periodicidade e das vagas da Assinatura profissional.
 *
 * Para mudar a oferta, altere SOMENTE este objeto: a API devolve estes valores em
 * `GET /assinatura-profissional`, o app os lê de lá, e nenhum teste, tela ou tradução
 * repete os números. A vigência de cada assinatura NÃO sai daqui — vem das datas que o
 * evento do provedor de cobrança traz; `periodicidade` apenas descreve o que a oferta anuncia.
 */
export const OFERTA_ASSINATURA_PROFISSIONAL: OfertaAssinaturaProfissional = {
  moeda: 'BRL',
  periodicidade: 'mensal',
  assinatura: { precoCentavos: 4990, vagas: 10 },
  blocoAdicional: { precoCentavos: 1990, vagas: 5 },
};
