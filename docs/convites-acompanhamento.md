# Convites de acompanhamento

Um personal com atendimento habilitado pelo CREF e liberação ativa no piloto abre **Perfil → Configurações → Cadastro profissional** e usa **Convidar aluno**. Informe o endereço exatamente como ele aparece na conta do aluno. Se o provedor não confirmar a entrega, o botão permite tentar novamente com o mesmo endereço.

No celular, abra o link do e-mail e toque em **Abrir no Projeto Academia**. Entre ou crie uma conta com o endereço que recebeu o convite. O app oferece a confirmação de e-mail na própria tela e retorna à etapa de aceite assim que a confirmação termina. Se a sessão for de outro endereço, use **Trocar de conta**. Cada convite vale 72 horas a partir da emissão. Se expirar, peça outro ao personal.

Quando o personal atingiu seu limite de alunos ativos, um aceite dentro das 72 horas fica aguardando vaga por até sete dias a partir do primeiro aceite. A tela mostra o prazo e permite **Verificar situação**. É possível fechar a tela e retomar a consulta pelo link original ou ao reabrir o app.

Ao encerrar um vínculo, a API confirma o encerramento e, depois do commit, reconcilia os aceites em espera por ordem de `aceiteAguardandoVagaEm` e ID. O reconciliador usa o lock de capacidade do personal, relê o convite e a conta, valida habilitação e liberação do piloto, depois bloqueia o par e relê o vínculo. Cada vaga é decidida em transação própria: com o lock de capacidade já obtido, a API confere a lotação e escolhe no PostgreSQL a primeira espera elegível da fila inteira (conta com o endereço do convite confirmado, dentro das 168 horas e sem vínculo ativo do par). Esperas que ainda podem recuperar a elegibilidade continuam na fila sem bloquear a seguinte, e quem a recupera volta a ser considerado na próxima decisão. Se a carteira estiver cheia ou a vaga estiver sob contenção, a passagem termina naquele personal, de modo que uma vaga aberta depois desse commit nunca é ocupada por uma espera posterior na mesma passagem. Esperas de um par que já tem vínculo ativo são associadas a ele numa etapa separada, sem consumir vaga e independentemente da lotação. Esperas vencidas são limpas em lotes antes da verificação de capacidade ou atendimento; a varredura visita no máximo 100 personals por ciclo, e cada passagem faz no máximo 100 decisões de vaga e 100 associações por personal. Um ciclo iniciado no boot e repetido periodicamente captura falhas da consulta inicial e recupera interrupções entre o commit do encerramento e a reconciliação. A resposta HTTP reflete o aceite ou encerramento já confirmado, mesmo se o processamento posterior falhar; o próximo ciclo retoma a fila. Mudanças de capacidade em #108, #110, #111 e #112 devem chamar a mesma operação após seus commits.

Uma promoção cria um aviso genérico para cada participante dentro da transação do vínculo, com unicidade por destinatário, evento e vínculo. A área de vínculos consulta avisos autenticados para o aluno e o personal. A #102 ampliou esse contrato com o evento `peca-divulgacao-revogada`, sem incluir conteúdo privado no aviso. O push de chat da #99 não usa `avisos_conta`: ele grava em `push_eventos`. A promoção de uma espera com retorno cria a autorização própria do vínculo novo, como descrito em [Retorno no aceite](#retorno-no-aceite). A #111 introduzirá prioridade para reativação por redução de capacidade e distinguirá, na contagem, vínculos em consulta por capacidade de vínculos ativos; a fila desta entrega considera apenas novos aceites.

## Retorno no aceite

Quando o par já teve um vínculo encerrado e não tem vínculo ativo, `POST /consultar` devolve, além do estado `disponivel`, a prévia `retorno`. A prévia traz a quantidade de sessões concluídas nas fichas dos vínculos encerrados do par, a primeira e a última data de conclusão e uma `impressao`. A impressão é um hash do convite, da conta e dos IDs das sessões exibidas. Sem histórico elegível, a prévia não aparece.

No aceite, o app envia `compartilharSessoesAnteriores` e, quando é `true`, repete a `impressaoSessoesAnteriores` da prévia. A API recalcula a impressão na transação do aceite:

- Se o histórico mudou desde a prévia, o aceite responde `retorno-alterado` e não grava nada. O app consulta de novo e pede outra confirmação.
- Sem o campo, que é o caso de um app antigo, ou com `false`, nada é compartilhado.
- Com vaga, o vínculo novo é criado e a concessão de retorno é gravada no mesmo commit. A API reconfere ali que cada sessão ainda pertence ao par e a um vínculo encerrado.
- Sem vaga, a escolha e os IDs das sessões ficam guardados no convite em espera. Só `promover` transforma a escolha em concessão, no commit que cria o vínculo, com a mesma reconferência. Qualquer outra saída da espera, como vencimento, vínculo ativo do par ou perda de elegibilidade, descarta a escolha.
- Uma espera criada antes da #96 tem a escolha nula e é promovida sem retorno.

O aluno consulta e revoga o retorno em `GET` e `DELETE /api/v1/vinculos-acompanhamento/aluno/{id}/compartilhamentos/retorno`. O retorno vale só para o vínculo novo e não reabre os recursos do vínculo encerrado.

## Configuração do app e do backend

- Use um build Android ou iOS que inclua o esquema Expo `academia`, registrado em `apps/mobile/app.json`. Gere e instale um novo build nativo e defina `EXPO_PUBLIC_API_URL` com a URL da API até `/api/v1`. Para testar o roteamento sem envio de e-mail, aponte o build para a API de teste e abra `academia://convite#token=<token-do-transporte-fake>`.
- Configure `CONVITE_ACOMPANHAMENTO_URL` com a URL HTTPS pública e direta da página da API, por exemplo `https://api.example.com/api/v1/convites-acompanhamento/abrir`. A URL deve estar livre de consulta e fragmento. A página abre o scheme por ação explícita da pessoa. Evite reescrita de links de e-mail, rastreamento de cliques e scripts de terceiros nessa página.
- Configure `EMAIL_VERIFICATION_FROM` e `EMAIL_VERIFICATION_RESEND_API_KEY` como na [confirmação de e-mail](email-verification.md). A entrega bem-sucedida indica que o provedor aceitou a mensagem. Um timeout pode ocorrer após o provedor aceitar a mensagem, então uma nova tentativa envia outro convite sem invalidar o anterior.
- Aplique as migrações com `prisma migrate deploy`. Mantenha a captura de corpos de `/convites-acompanhamento/consultar`, `/convites-acompanhamento/aceitar` e das chamadas de envio ao provedor desabilitada no proxy e na observabilidade.

## Contrato

| Rota sob `/api/v1/convites-acompanhamento` | Entrada e resultado |
| --- | --- |
| `POST /` | `{ email }` com sessão do personal. Retorna `enviado` ou `falha-entrega`, e HTTP 403 se a habilitação estiver indisponível. |
| `GET /abrir` | HTML estático. O navegador recebe a credencial no fragmento e a usa para abrir o app. |
| `POST /consultar` | `{ token }` com sessão. Um convite disponível expõe o nome do personal e a data de expiração à conta confirmada. Um aceite aguardando vaga expõe o prazo da espera à conta que aceitou. |
| `POST /aceitar` | `{ token }` com sessão. Retorna a situação e o ID do vínculo quando ativado. Se não houver vaga, retorna `aguardando-vaga` com `expiraEm` e preserva esse prazo em repetições. A mesma conta confirmada recebe o mesmo ID de um vínculo já ativado e o estado `vinculo-encerrado` se ele terminou. |

Os estados completos estão no OpenAPI e em `@academia/contracts`. O servidor compara o endereço indicado com o e-mail confirmado atual da conta. A comparação preserva a grafia usada pelo cadastro e login existentes. Um link encaminhado só funciona com a conta confirmada correspondente. A credencial de 256 bits fica no fragmento do link, no corpo das chamadas autenticadas que a usam e no armazenamento protegido local do app enquanto estiver pendente. O banco guarda seu hash. O app limpa a credencial quando o vínculo é ativado, quando detecta que o convite expirou ou é inválido, ou quando a pessoa descarta o convite ou abre um link mais recente. O armazenamento local dura 72 horas após a abertura inicial de um convite ainda sem aceite, ou até 72 horas após o fim de uma espera confirmada para permitir que o app consulte o resultado.

A emissão e o aceite de um convite pendente exigem liberação ativa no piloto e permissão de atendimento vigente. Se a CIP vencer entre essas etapas, o aceite fica indisponível até que a equipe aprove a revalidação. O mesmo convite funciona após a aprovação enquanto estiver dentro das 72 horas e a liberação do piloto estiver ativa. Um convite já aceito continua retornando o vínculo à mesma conta confirmada. O servidor verifica as permissões na transação que grava o convite ou ativa o vínculo.

O índice parcial do PostgreSQL garante um único vínculo ativo por par. Quando um par já tem vínculo ativo, um novo aceite para ele devolve o mesmo vínculo. Personals distintos geram vínculos independentes. Após o encerramento, o retorno exige um convite emitido depois dele e outro aceite. `CadastroProfissionalService` decide a permissão pelo CREF, e `PilotoProfissionalService` aplica a liberação da oferta atual.

O cadastro profissional traz `limiteAlunosAtivos` com padrão de dez vagas. O aceite serializa a contagem e a criação de vínculos por personal em uma transação. A contagem inclui apenas vínculos ativos. O teste `npm --prefix apps/api run test:e2e -- --runInBand convite-acompanhamento` controla o limite na preparação dos dados e verifica dois aceites concorrentes para uma única vaga usando o PostgreSQL.

## Consulta e encerramento

No app, entre na conta e abra **Perfil → Configurações → Vínculos de acompanhamento**. Consulte os vínculos como aluno ou personal. Cada parte pode encerrar um vínculo que integra, mesmo se o personal estiver em modo de consulta ou tiver perdido a habilitação. O encerramento preserva o nome da outra parte, as datas, o status e a autoria. Os dados já recebidos pelo aluno seguem as regras de cada recurso.

| Rota sob `/api/v1/vinculos-acompanhamento` | Resultado |
| --- | --- |
| `GET /{papel}` | Registros administrativos da conta no papel `aluno` ou `personal`. |
| `POST /{papel}/{id}/encerrar` | Registro administrativo atualizado. Repetir retorna a data e a autoria do primeiro encerramento. Um vínculo fora do papel e da conta da sessão retorna 404. |

Para consultar ou alterar dados de um acompanhamento como personal, importe `VinculoAcompanhamentoModule` e execute `VinculoAcompanhamentoPolicy.exigirAcompanhamentoDoPersonal(tx, personalId, vinculoId, operacao)` antes de acessar o recurso, na mesma transação `ReadCommitted`. A política verifica a habilitação na modalidade `consulta` ou `atendimento` e bloqueia para leitura a linha do vínculo ativo com `FOR SHARE`. Use o ID exato do vínculo e filtre o recurso pelo vínculo e pelo aluno retornado. O encerramento toma um lock exclusivo do par e usa `FOR NO KEY UPDATE` na linha. Assim, uma ação que já obteve o lock termina antes do encerramento, e uma ação seguinte perde acesso. O aceite toma os locks do convite e da conta, verifica a habilitação, depois bloqueia o mesmo par antes de ativar ou consumir o convite. Mantenha a ordem de habilitação, par quando aplicável e linha do vínculo. A leitura de dados recebidos pelo aluno segue a regra do próprio recurso e pode continuar no vínculo encerrado.
