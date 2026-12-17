# Integração operacional Paper Bot + Telegram Cloud

## Objetivo desta etapa

Esta etapa cria visibilidade bidirecional das posições abertas para os limites de exposição dos dois motores, sem substituir os mecanismos atuais de entrada, saída ou gestão de risco.

## O que passa a ser compartilhado

- O painel do navegador publica um snapshot compacto das posições abertas do Paper Radar e Paper Terminal em `paperbot_local_open_state`.
- O worker Telegram lê esse snapshot e considera as posições locais ao verificar símbolo duplicado, limite total e limites LONG/SHORT.
- O worker exige um snapshot local inicial válido, mas conserva o último livro local publicado quando o navegador fica offline; posições que estavam abertas continuam consumindo exposição até uma nova publicação atualizar o estado.
- O worker exige um snapshot local inicial válido, mas conserva o último livro local publicado quando o navegador fica offline; posições que estavam abertas continuam consumindo exposição até uma nova publicação atualizar o estado.
- O painel publica o instante da última leitura bem-sucedida de `telegram_cloud_state`.
- O Paper local inclui posições abertas do Cloud no snapshot consolidado e as considera nos limites de posições e lado.
- Se o snapshot do Cloud estiver indisponível ou tiver mais de 90 segundos, o Paper local bloqueia novas entradas para não decidir com estado desconhecido.

## Integridade financeira

As posições Cloud disponíveis hoje são percentuais/ROE, sem quantidade executada verificável, notional, margem e PnL líquido USD por perna. Por isso elas entram na contagem de exposição, mas não fabricam USD: enquanto houver posição Cloud aberta sem esses dados, `totalEquity` e `unrealizedPnl` consolidados ficam indisponíveis. O patrimônio realizado em USD dos livros locais não é alterado por esse snapshot.

## O que esta etapa NÃO faz

- Não unifica atomicamente as reservas: dois motores ainda podem, em uma janela curta de concorrência, ler snapshots anteriores um do outro.
- Não troca os filtros, classificadores E1/E2/E3, agentes, ML, alavancagem, stops, parciais ou Surf.
- Não transforma ROE do Cloud em PnL USD real.
- Não replica posições locais no livro Cloud nem faz o Cloud gerenciar posições locais.

## Próxima etapa necessária para uma unificação completa

Introduzir um serviço único de reserva/identidade de posição com operação atômica (ou um único executor canônico), versionamento de estado, idempotência e reconciliação de abertura/fechamento. Só depois disso é seguro aproximar os dois ciclos de execução e avaliar a extração de um gestor de posição comum.

## Critérios de validação

1. Cloud aberta impede Paper local de abrir o mesmo símbolo.
2. Cloud aberta consome limite total e limite LONG/SHORT do Paper local.
3. Paper local aberto aparece no Firebase e consome limite total/LONG/SHORT do Cloud.
4. Snapshot ausente impede o Cloud de presumir que o livro local está vazio.
5. Falha ou atraso do snapshot Cloud impede o Paper local de operar automaticamente com estado desconhecido.
6. Posições Cloud sem quantidade/PnL USD não alteram equity realizada nem produzem PnL USD inventado.
7. Testes de contrato e smoke passam sem mudanças nos critérios E1/E2/E3 ou nas saídas existentes.
