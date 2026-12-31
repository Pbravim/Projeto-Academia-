# Exclusão da conta e exportação dos dados

Direitos de eliminação e de portabilidade da LGPD. Código: `apps/api/src/conta/` e, no app, `apps/mobile/src/application/auth/contaNaNuvem.ts` (Perfil → Backup e sincronização).

| Rota | Corpo | Resposta | Limite |
| --- | --- | --- | --- |
| `POST /api/v1/conta/excluir` | `{ senhaAtual }` | 204; senha errada: 400 `SENHA_ATUAL_INCORRETA` | 5 por minuto, por conta e por IP |
| `GET /api/v1/conta/exportacao` | — | JSON, `no-store`; em curso na conta: 429 `EXPORTACAO_EM_CURSO`; processo ocupado: 503 `EXPORTACOES_OCUPADAS` (ambos com `Retry-After`) | 5 a cada 10 minutos, por conta e por IP; uma de cada vez no processo |

As duas exigem o token de acesso e ficam fora do documento OpenAPI, como as rotas de senha.

## Exclusão

É imediata e não tem volta. Tudo acontece numa transação: ou a conta sai inteira, ou nada muda. Depois dela, os tokens antigos respondem 401 (o guard procura a conta a cada pedido) e o e-mail pode ser usado em outro cadastro.

**A regra é apagar tudo.** A linha de `users` é apagada e a cascata do banco leva o resto. O que fica é escolhido um a um.

| Dado | Quando a conta sai |
| --- | --- |
| Perfil, senha, sessões, códigos pendentes, aparelhos de notificação, avisos | apagado |
| Treinos, sessões, peso, medidas, planos, exercícios próprios, ajustes, códigos de treino | apagado |
| Cadastro profissional, imagem da CIP, revisões, liberações do piloto | apagado |
| Assinatura, blocos, eventos de cobrança, usos e resultados de IA | apagado |
| Convites enviados, em espera e, se o e-mail da conta é confirmado, os endereçados a ele | apagado |
| Peças de divulgação | apagado, seja quem for que saia |
| **Conta de aluno:** vínculos, fichas, avaliações, fotos, conversas e consentimentos | apagado também para o personal: são dados do aluno |
| **Conta de personal:** fichas, planos, propostas e avaliações publicadas, com fotos e mídias usadas nelas | **preservado** para o aluno que recebeu |
| **Conta de personal:** rascunhos de avaliação, mídias que nenhuma ficha usa, concessões feitas a ele | apagado |
| **Conta de personal:** conversa com o aluno | **preservado** para o aluno, só leitura |

### Como o material publicado fica sem identificar o personal

Fichas e avaliações dependem do vínculo, e o vínculo exige uma conta de personal. O vínculo é encerrado e passa para uma linha nova de `users`, sem nome, com e-mail `conta-excluida-<uuid>@conta-excluida.invalid` e uma senha que não é um hash (ninguém entra com ela). Nada nessa linha leva à conta apagada. Resta o nome que já estava no documento, no vínculo encerrado e na conversa.

- Há uma linha anônima por personal excluído. Quando um aluno dela exclui a conta, saem as mídias que só ele usava; quando sai o último, some a linha. As linhas anônimas são travadas antes de a conta do aluno ser apagada, para dois alunos que saem juntos não deixarem a linha para trás.
- Um vínculo em que nada foi publicado é apagado. A conversa continua em "históricos" do aluno.
- O aluno deixa de ver no app o que já deixava de ver num vínculo encerrado: planos recebidos e propostas de semana. Os dados continuam no banco e na exportação dele, e a cópia do plano em uso fica no aparelho.
- Uma tabela nova presa ao vínculo derruba `apps/api/test/conta.e2e-spec.ts` até alguém decidir se ela fica ou sai.

### O que não impede a exclusão

Assinatura vigente e papel de administrador não bloqueiam. A assinatura **não é cancelada** no provedor nem na loja; o app avisa antes. Um evento de cobrança que chegue depois é ignorado com um aviso no log.

Depois da exclusão de um aluno, a fila de espera do personal anda na hora; se falhar, a varredura periódica retoma.

### Exclusão ao mesmo tempo que um sync

O sync e a exclusão travam a conta antes de tocar nas linhas dela. Quem chega depois espera: a exclusão aguarda o sync terminar e apaga também o que ele gravou; o sync que esperou uma exclusão recebe 401 e não grava nada. Se outra gravação ainda causar um impasse no banco, a exclusão recomeça, até três tentativas. Se a terceira falhar, a resposta é 500 e a conta fica inteira.

### No aparelho

Depois da resposta da API, o app encerra a sessão e apaga o que era da conta: histórico, peso, medidas, sexo e nascimento, fichas e sessões do personal, plano do personal adotado, fotos de progresso, anexos temporários do chat e a cópia do banco deixada por uma importação. O que é de outra conta do aparelho não é tocado, nem o de uma conta nova com o mesmo e-mail: a limpeza se guia pelo id.

Continuam no aparelho, porque o app não os separa por conta: treinos, planos e exercícios criados pela pessoa, nome e foto do perfil. A tela diz isso.

O app anota a intenção de excluir antes de enviar o pedido (ajuste `conta.limpeza_pendente`). O que acontece em cada falha:

| Falha | Consequência |
| --- | --- |
| Senha errada | Nada é apagado; a intenção é desfeita. |
| Resposta perdida (sem rede, 5xx, 2xx que não é o 204 da API, app fechado no meio) | Nada é apagado na hora e a sessão continua. A intenção fica anotada. |
| Depois disso, o servidor recusa a sessão (401 na renovação) | A exclusão pode ter sido concluída, ou o pedido nem chegou e a senha mudou. O app não apaga nada: encerra a sessão, guarda os dados e explica isso no Perfil, com a oferta "Apagar deste aparelho os dados dessa conta". Se a conta ainda existir, entrar de novo traz os dados de volta. |
| Depois disso, a pessoa entra de novo ou um backup dá certo | A conta existe: a intenção é desfeita e a oferta some. |
| App fechado depois da exclusão e antes de sair da conta | Na abertura, a sessão da conta excluída é encerrada e a limpeza termina. |
| Falha ao apagar no aparelho depois do 204 | A conta já saiu do servidor. A tela avisa, e a limpeza é retomada na próxima abertura ou mudança de sessão. |
| Conta excluída em outro aparelho | O servidor recusa a sessão, e o app não sabe se foi exclusão ou troca de senha. Os dados ficam guardados, e o Perfil oferece "Apagar deste aparelho os dados dessa conta", com confirmação. |
| Falha ao apagar pela oferta do Perfil | A tela diz que não apagou tudo e a oferta continua. Nada é retomado sozinho, e a conta pode entrar de novo normalmente, sem perder mais nada. |

**O app só apaga sozinho com a confirmação do servidor (204 recebido).** Em qualquer dúvida, os dados ficam guardados até a pessoa entrar de novo ou confirmar que quer apagá-los. A consequência: se a exclusão deu certo e a resposta se perdeu, os dados da conta continuam no aparelho até essa escolha.

A oferta do Perfil só aparece para sessões recusadas a partir desta versão, ou para quem tem uma exclusão sem resposta. Quem sai da conta por vontade própria antes de ela ser excluída em outro aparelho não a vê.

A oferta fica bloqueada enquanto alguém está entrando, e nunca encerra uma sessão nem apaga dados em uso.

**Pendências de envio.** Treinos, planos e exercícios não são separados por conta. Se a conta estava conectada na hora da limpeza, o que estava por enviar deixa de estar. Se ela já tinha saído, a limpeza não mexe nas pendências, que podem ser de quem usou o app sem conta. Nesse caso a marca do último backup (e-mail da conta, `@sync/account`) fica no aparelho até o próximo backup: é por ela que o backup de outra conta descarta o que não é dela.

A cópia do banco que o app exporta sai sem a lista `conta.limpeza_pendente`, que tem o e-mail de outras contas.

### Banco

A migração `20261231110000_indices_exclusao_conta` cria os índices que faltavam em 15 chaves estrangeiras. Sem eles, a cascata lê a tabela inteira para cada linha apagada. Com eles, uma conta com 2.000 sessões e 56.000 séries saiu em cerca de 0,5 s (PostgreSQL local, 2026-12-31).

## Exportação

Um JSON (`formato: academia-dados-da-conta`, `versao: 1`) com as seções:

| Seção | Conteúdo |
| --- | --- |
| `perfil`, `acesso` | cadastro; datas de sessões, aparelhos e códigos pendentes; avisos |
| `cadastroProfissional`, `assinaturaProfissional` | pedido, revisões e CIP; assinatura, blocos, eventos, piloto e usos de IA |
| `treino` | treinos, sessões até a série, peso, medidas, planos, exercícios próprios, ajustes; inclui o que foi apagado no app e ainda tem registro (`deletedAt`) |
| `vinculos`, `convites`, `consentimentos` | com o nome da outra pessoa e as datas |
| `recebidoDoPersonal` | fichas com as sessões feitas, planos, propostas, avaliações publicadas com revisões, peças |
| `enviadoAosAlunos` | o que a conta escreveu como personal |
| `conversas` | mensagens enviadas e recebidas |

- **Nunca saem:** hash de senha, tokens, códigos, e-mail de outra pessoa, quem revisou o cadastro ou liberou o piloto.
- **Dados de saúde do aluno** não vão na exportação do personal: avaliações aparecem só como referência (id e datas), e resultados de IA também.
- **Convite ainda não aceito** entra em `convites.recebidos` quando foi endereçado ao e-mail confirmado da conta. Com o e-mail não confirmado, não entra, e também não é apagado na exclusão.
- **Memória:** uma exportação de conta grande soma cerca de 300 MB ao processo. Ela divide o limite dos anexos e das fotos (`CHAT_ANEXOS_SIMULTANEOS`, padrão 6) ocupando 2 vagas, e só uma roda de cada vez no processo: sobram 4 para fotos e anexos de todos. As vagas ficam ocupadas até o download acabar ou cair; um download lento faz as outras exportações receberem 503. Enquanto exporta, a conta não transfere anexos nem fotos. O limite é por processo.
- **Rascunho de avaliação** não vai na exportação do aluno, porque o personal ainda não o publicou.
- **Vínculo encerrado:** o personal já não lê a conversa, então leva só as mensagens que ele escreveu.
- **Fotos, anexos e documentos** vêm com id, tipo, tamanho e a rota que os baixa com o mesmo token. A rota vem nula quando a conta já não pode abrir o arquivo: CIP de cadastro encerrado, mídia e anexo de vínculo encerrado (personal), peça revogada. As mídias próprias do personal têm tamanho em `midiasDeExercicio`, e a rota está em cada ficha que as usa.
- Uma tabela nova que não entre em nenhuma seção derruba `apps/api/src/conta/exportacao/exportacao.spec.ts`.
