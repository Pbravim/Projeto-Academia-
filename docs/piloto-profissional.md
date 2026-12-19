# Acesso ao piloto profissional

O piloto gratuito exige aprovação profissional e uma liberação ativa vinculada ao ID da mesma conta. A primeira concessão exige o estado `APROVADO`. Durante a revalidação, a liberação ativa continua permitindo consulta enquanto o cadastro mantiver uma aprovação e estiver aberto. Recusa ou encerramento interrompem o acesso ao piloto. Os recursos de praticante continuam disponíveis durante todo o processo.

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

Importe `PilotoProfissionalModule` no módulo que oferece recursos do piloto. Use `PilotoProfissionalService.exigirAcesso(user.id)` para leitura. A consulta verifica a aprovação e a liberação ativa no banco a cada chamada e retorna `403` quando falta algum dos requisitos. Para nova ação, use `exigirAtendimento(user.id, tx)` na transação da operação. O servidor verifica a liberação e aplica a autorização do CREF. O indicador `acessoLiberado` mantém o formato booleano e representa a permissão de consulta ao piloto. O cadastro profissional informa se a CIP permite atendimento ou apenas consulta.

A assinatura profissional começa no lançamento público, conforme Q31.

## Transição para a oferta pública

Configure `LANCAMENTO_PUBLICO_EM` no ambiente da API com o instante do lançamento público, em ISO 8601 com hora e fuso explícitos (por exemplo `2027-05-03T09:00:00-03:00`), e reinicie os processos da API. Sem a variável, ou com ela vazia, o piloto continua como está. Um valor ilegível (data sem hora ou sem fuso, ou dia que não existe no calendário, como 30 de fevereiro) impede a subida da API.

A partir desse instante, o participante do piloto (conta com liberação ativa) que ainda não contratou a Assinatura profissional entra no Prazo de tolerância, contado do lançamento, conforme Q40. O prazo em dias é o mesmo da assinatura vencida e fica só em `oferta-assinatura-profissional.ts`.

| Período | Atendimento aos alunos já ativos | Novos vínculos e IA |
| --- | --- | --- |
| Antes do lançamento | Liberado | Liberados |
| Do lançamento ao fim do prazo | Liberado | Exigem a assinatura |
| Depois do prazo, sem assinatura | Modo de consulta | Exigem a assinatura |
| Assinatura ativada | Conforme a habilitação e a capacidade vigentes | Conforme a assinatura |

O estado é derivado da data configurada, do relógio do banco e da liberação ativa. Nenhum dado é gravado na transição: adiar ou retirar a data desfaz o efeito. `GET /assinatura-profissional` devolve `acesso`, `toleranciaFim` (a data-limite) e `transicaoPiloto: true` para essas contas. As operações suspensas respondem `403` com os mesmos códigos da assinatura vencida e texto próprio da transição. Na conversa em Modo de consulta, o personal recebe o motivo `TRANSICAO_PILOTO_EM_CONSULTA`. O aluno recebe apenas a recusa neutra da conversa. Quem contrata passa a seguir a própria assinatura, inclusive o Prazo de tolerância dela em um vencimento futuro.
