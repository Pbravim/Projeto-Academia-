/**
 * Por que as ações de atendimento de um vínculo estão suspensas para o personal: `true` é o Modo de
 * consulta da assinatura (conta toda); `'vinculo-em-consulta'` é só este vínculo, pela redução do
 * limite de alunos ativos (#111). Cada motivo tem o seu texto.
 */
export type Suspensao = boolean | 'vinculo-em-consulta';
