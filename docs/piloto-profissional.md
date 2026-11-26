# Acesso ao piloto profissional

O piloto gratuito exige um cadastro profissional atualmente `APROVADO` e uma liberação ativa vinculada ao ID da mesma conta. Os recursos de praticante continuam disponíveis durante todo o processo.

## Configuração da equipe

Configure `PILOTO_PROFISSIONAL_EQUIPE` no ambiente da API com os IDs imutáveis das contas autorizadas, separados por vírgula. A equipe usa tokens Bearer das próprias contas. Uma configuração vazia desativa a administração. Para atualizar os operadores, altere a variável e reinicie os processos da API. A permissão de revisar cadastros profissionais é configurada separadamente.

Use o acesso administrativo existente à tabela `users` para localizar o ID da conta indicada para o piloto. Consulte a situação pelo ID antes de conceder acesso. A resposta do titular contém apenas o indicador de acesso da própria conta.

## API

Todos os métodos exigem autenticação e usam o prefixo `/api/v1`. Os contratos estão no OpenAPI e em `@academia/contracts`.

| Método e rota | Uso |
| --- | --- |
| `GET /piloto-profissional` | Retorna `{ "acessoLiberado": true }` ou `{ "acessoLiberado": false }` para a conta autenticada. |
| `GET /piloto-profissional/equipe/:userId` | A equipe consulta `userId`, `estadoCadastro`, `acessoLiberado` e `ultimaLiberacao` da conta indicada. |
| `PUT /piloto-profissional/equipe/:userId` | A equipe concede acesso a uma conta aprovada e recebe a situação administrativa atualizada. |
| `DELETE /piloto-profissional/equipe/:userId` | A equipe revoga uma liberação ativa e recebe a situação administrativa atualizada. |

`estadoCadastro` é `null` antes do primeiro pedido. `ultimaLiberacao` é `null` até a primeira concessão. Cada concessão registra `concedidoPor` e `concedidoEm`. Uma revogação preenche `revogadoPor` e `revogadoEm` na mesma liberação. O servidor obtém o operador do token e registra a data no instante da alteração. Repetir uma concessão ativa ou uma revogação preserva o registro existente. Uma nova concessão após revogação abre um novo registro, com o histórico anterior preservado no banco. Operadores recebem `404` para contas ausentes e `403` ao tentar conceder acesso sem aprovação atual.

## Uso por outros serviços

Importe `PilotoProfissionalModule` no módulo que oferece recursos do piloto e chame `PilotoProfissionalService.exigirAcesso(user.id)` com o ID da identidade autenticada antes de executar a operação. A consulta verifica a aprovação e a liberação ativa no banco a cada chamada e retorna `403` quando falta algum dos dois requisitos.

A assinatura profissional começa no lançamento público, conforme Q31. A transição de sete dias para o acompanhamento manual dos alunos atuais pertence à oferta pública descrita em Q40 e à issue #112.
