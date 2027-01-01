# Confirmação do e-mail da conta

Contas novas e existentes podem solicitar um código em **Perfil → Configurações → Backup na nuvem**. O mesmo cartão mostra o endereço cadastrado, permite colar o código recebido e informa o resultado. A sessão e o treino continuam disponíveis durante a confirmação.

## Configuração da API

1. Verifique o domínio remetente no Resend e crie uma chave com permissão de envio. [Documentação do Resend](https://resend.com/docs/api-reference/emails/send-email)
2. Configure `EMAIL_VERIFICATION_FROM` com um endereço desse domínio e `EMAIL_VERIFICATION_RESEND_API_KEY` no gerenciador de segredos do backend. Em desenvolvimento com a API local, as duas variáveis podem ser definidas em `apps/api/.env`.
3. Aplique as migrations com `prisma migrate deploy` e reinicie a API. O backend precisa alcançar `https://api.resend.com` por HTTPS. Nenhuma variável de e-mail é necessária no app mobile.

Com configuração incompleta, rejeição do provedor ou falha de rede, o app exibe a falha e disponibiliza o reenvio após o intervalo. A resposta bem-sucedida do provedor significa aceitação da mensagem. Bounces posteriores não atualizam o cartão. O E2E usa um remetente em memória e a unidade testa a requisição HTTPS com `fetch` simulado. Os dois rodam sem credenciais do Resend.

## Contrato e persistência

- `GET /api/v1/account/email-verification` retorna o e-mail atual, o estado e `retryAt` quando há intervalo de reenvio.
- `POST /api/v1/account/email-verification/request` solicita envio para o e-mail atual e devolve o estado. Uma solicitação concorrente dentro do intervalo de 60 segundos reutiliza o estado da primeira sem emitir outro código.
- `POST /api/v1/account/email-verification/confirm` recebe `{ code }` no corpo e devolve `result` (`confirmed`, `invalid-code` ou `unavailable`) e o estado atualizado. As três rotas usam a sessão autenticada para determinar a conta.
- O código aleatório tem 96 bits, expira em 15 minutos e permite até cinco tentativas de confirmação. Apenas o hash é persistido. Um reenvio substitui o desafio anterior. A confirmação consome o desafio e grava `User.emailVerifiedAt` na mesma transação.
- `User.emailVerifiedAt` pode ser consultado no servidor com o endereço atual e o ID estável da conta. Um gatilho no PostgreSQL limpa a data e remove o desafio em toda alteração de `User.email`, inclusive quando o endereço volta a um valor anterior. O app atual usa o endereço cadastrado e não oferece edição de e-mail.

## Recuperação e troca de senha

Usa o mesmo remetente e as mesmas variáveis da confirmação de e-mail. O código também tem 96 bits, só o hash guardado, 15 minutos de validade, 60 segundos entre envios e uso único. Há duas diferenças:

- Não há limite de tentativas por código. Com 96 bits, adivinhar é inviável, e o limite só deixava um terceiro inutilizar o código de outra pessoa. O limite de pedidos por IP continua.
- Cada conta recebe no máximo cinco códigos em 60 minutos enquanto o último ainda vale. O pedido a mais recebe a mesma resposta 204, não envia nada e não troca o código vigente. Quando o último vence, um novo pedido é atendido mesmo com o teto atingido, o que dá no máximo um envio extra a cada 15 minutos.

- `POST /api/v1/auth/senha/esqueci` recebe `{ email }`, sem diferenciar maiúsculas quando só uma conta corresponde, e responde 204 com ou sem conta, sem esperar o banco nem o envio. A falha de envio aparece só no log da API, sem o endereço.
- `POST /api/v1/auth/senha/redefinir` recebe `{ email, codigo, novaSenha }`. Responde 204, ou 400 `CODIGO_SENHA_INVALIDO` para código errado, vencido, usado ou de conta inexistente.
- `POST /api/v1/auth/senha/trocar` exige sessão e recebe `{ senhaAtual, novaSenha }`. Devolve tokens novos, ou 400 `SENHA_ATUAL_INCORRETA`.

Redefinir e trocar apagam, na mesma transação, todos os tokens de renovação, o código pendente e os registros de push da conta. Os tokens de acesso já emitidos deixam de valer na hora: cada um leva o instante da última mudança de senha (`senhaEm`), que o `JwtAuthGuard` compara com `User.senhaAlteradaEm`. Login e renovação travam a conta antes de gravar tokens, então nenhuma sessão nasce no meio da mudança.

O login acha a conta pela mesma regra da recuperação: ignora espaços nas pontas, o endereço exato tem prioridade e, sem ele, vale o que só difere nas maiúsculas, se for um só. O cadastro continua diferenciando maiúsculas.

O que sobra: quem sabe só o e-mail ainda pode pedir códigos em nome da conta. Isso não tira o acesso do titular, mas incomoda:

- A caixa dele pode receber até oito mensagens numa hora (as cinco do teto e uma a cada 15 minutos depois disso).
- Cada pedido atendido troca o código vigente, e vale sempre o último recebido, não importa quem pediu.
- Com o teto atingido, um pedido do titular só gera mensagem nova quando o último código vencer, em até 15 minutos. Até lá ele pode usar o último recebido; se essa mensagem se perdeu, precisa esperar.

## Testar sem provedor (capturador local)

Fora de produção, a API pode entregar todos os e-mails (confirmação, redefinição de senha e convite de acompanhamento) a um [Mailpit](https://mailpit.axllent.org) nesta máquina, sem chave do Resend:

```
docker run -d --name academia-mailpit -p 127.0.0.1:8025:8025 -p 127.0.0.1:1025:1025 axllent/mailpit
EMAIL_CAPTURA_LOCAL_URL=http://localhost:8025
```

As mensagens aparecem em `http://localhost:8025`. A variável só aceita `http://` em `localhost`, `127.0.0.1` ou `[::1]`; com qualquer outro valor é ignorada. Em produção ela é ignorada e a API se recusa a subir enquanto estiver definida, para nenhum código de acesso sair por um caminho de teste. O convite ainda precisa de `CONVITE_ACOMPANHAMENTO_URL` (HTTPS) para montar o link.
