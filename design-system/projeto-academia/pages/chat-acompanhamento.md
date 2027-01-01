# Conversa do vínculo

- A conversa abre pelo cartão do vínculo, na janela padrão (`JanelaDoApp`): voltar, atualizar e o nome da outra pessoa no topo.
- A própria mensagem fica à direita em `bolhaPropria` com `bolhaPropriaTexto`; a da outra pessoa, à esquerda em `card` com borda. Largura máxima 82%, raio 16 com o canto do fim do grupo em 4, sem sombra.
- Texto 16 / 500 com entrelinha 22. Mensagens seguidas da mesma pessoa, no mesmo dia e com até 5 minutos entre elas, formam um grupo: 4 entre elas, 12 entre grupos, e a hora (12) só na última. Cada dia abre com um separador: Hoje, Ontem ou a data.
- O autor é dito pelo lado e pela cor na tela, e por extenso no nome acessível da bolha.
- A composição é uma linha assentada na faixa escura de baixo, no lugar da barra de abas: foto, PDF, campo e enviar. O rótulo "Mensagem" do campo aparece como placeholder em `textSecondary` sobre `card` (pelo menos 4,5:1) e continua no `accessibilityLabel`. Esta é a exceção à regra do rótulo sempre visível: há um só campo na tela. Durante a escrita, foto e PDF se recolhem num botão "+".
- A mensagem enviada aparece na hora, com "Enviando" embaixo. Após falha, fica na conversa com reenviar e descartar, e o campo continua livre. O reenvio mantém o identificador da tentativa.
- A primeira falha de confirmação tenta de novo sozinha, uma vez, depois de 3 segundos. Se a busca trouxer a mensagem já gravada, a pendente some. Sem resposta em 20 segundos, o pedido conta como falha.
- Com uma mensagem ainda não resolvida e texto novo no campo, "Enviar" espera e um aviso acima do campo diz o motivo. Quem envia lendo mensagens antigas é levado ao fim.
- Em segundo plano a janela inteira fica coberta, com a composição e o painel de ações. Na volta, atualiza sem recarregar: o lugar e as páginas antigas ficam, e um cartão avisa se a atualização falhar. O texto do campo só se perde com o acesso.
- Toque longo abre as ações: copiar ou enviar, e remover para todos nos primeiros 15 minutos, com confirmação. As mesmas ações existem como ações de acessibilidade, e a remoção também tem botão ao lado da bolha.
- Com a conversa aberta e em primeiro plano, mensagens novas chegam sozinhas a cada 15 segundos, sem apagar o que está na tela. Quem está lendo mensagens antigas não é puxado: aparece o botão "Novas mensagens".
- Carregamento, vazio, erro e somente leitura aparecem em cartão. Falha ao atualizar mantém as mensagens já carregadas.
- Após o encerramento, o aluno abre o histórico somente para leitura. O cartão do personal mantém o registro administrativo.
- Usar os controles compartilhados, os tokens dos temas claro e escuro e alvos de toque de pelo menos 48 pontos.
