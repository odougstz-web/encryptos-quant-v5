# Conta Paper única e ledger canônico

## Objetivo e regra de autoridade

O caminho encryptos_v5/paper_execution_ledger é o único livro financeiro Paper. Ele é a fonte oficial de:
- identidade e status de posições abertas, em fechamento e fechadas;
- reservas e idempotência de entradas;
- equity realizada da conta e PnL realizado;
- contagem diária de entradas, drawdown realizado, sequência de perdas e pausa disciplinar;
- histórico canônico de fechamentos.

Cloud Worker, Paper Radar e Paper Terminal continuam mantendo estruturas locais necessárias aos seus gestores de ticks, WebSocket e saídas. Essas estruturas são caches de execução, reconstruíveis a partir do ledger; não são livros independentes e não definem saldo, exposição global, duplicidade ou histórico oficial.

O Telegram é apenas um canal de notificação. A disponibilidade do Telegram ou a idade de telegram_cloud_state não é pré-requisito para reservar uma entrada Paper.

A implementação não envia ordens a corretoras, não ativa execução financeira real e não altera os filtros de descoberta, classificação E1/E2/E3 ou regras de estratégia.

## Armazenamento e transações

- RTDB: encryptos_v5/paper_execution_ledger.
- Cada mutação lê com X-Firebase-ETag: true e grava com If-Match.
- HTTP 412 força nova leitura e repetição limitada. Falta de ETag, timeout, indisponibilidade ou conflito persistente bloqueia mutações que abrem ou alteram posições.
- reserveOpen verifica, na mesma transação condicional, chave idempotente, símbolo duplicado, reservas ativas, exposição global/direcional, margem, limite diário, drawdown, sequência de perdas e pausa.
- Reservas ainda ativas contam contra o limite diário. commitOpen repete as verificações diárias antes de confirmar, evitando ultrapassar limites quando várias instâncias reservam simultaneamente.
- commitOpen confirma a identidade e o tamanho da posição. updatePosition registra alterações relevantes e PnL de parciais sem creditar duas vezes o mesmo valor.
- closePosition muda a posição para CLOSED e lança somente o PnL ainda não realizado. É idempotente. attachCloseHistory anexa o registro completo do negócio ao mesmo registro canônico.

## Estados

```text
RESERVED --commitOpen--> OPEN --closePosition--> CLOSED
    |                       |
    +--release/expiry       +--setClosing--> CLOSING --closePosition--> CLOSED
```

Uma reserva expirada não pode ser confirmada. Posições OPEN/CLOSING e reservas RESERVED consomem exposição. Uma chave idempotente já encerrada não permite ressuscitar ou repetir a mesma ordem.

## Migração inicial — uma vez por livro legado

A migração é idempotente e marcada dentro do próprio ledger:
- browser_v1: posições e diários legados de Radar e Terminal;
- cloud_v1: posições e histórico legado do Cloud Worker.

O primeiro bootstrap da conta também inicializa account.equityUsd a partir do saldo Paper agregado que já existia. Não inventa um saldo padrão. Se o saldo legado não puder ser confirmado, a inicialização falha fechada e novas entradas ficam bloqueadas.

Cada marcador é gravado na mesma transação dos registros importados. Após a migração, os executores não reimportam os livros locais em cada ciclo. Estados locais passam a ser reconciliados e reconstruídos do ledger.

As antigas chaves paperbot_local_open_state e telegram_cloud_state.watching/history deixam de ser espelhos ativos. O Cloud não publica mais sua lista de posições nem seu histórico/saldo diário nessas chaves; o navegador não publica mais paperbot_local_open_state. Dados antigos do RTDB não são apagados automaticamente.

## PnL, saldo e limites diários

- account.equityUsd é a equity realizada compartilhada por Cloud, Radar e Terminal.
- PnL realizado em parciais é aplicado por diferença idempotente; o fechamento aplica apenas o restante.
- daily.startingEquityUsd, daily.netUsd e daily.tradesOpened alimentam drawdown e limite diário comuns.
- A sequência de perdas e pauseUntilTs também são mantidas no ledger.
- O comando de reset diário do Desk grava no ledger antes de limpar os caches locais.

PnL não realizado continua sendo calculado pelos gestores/feeds de preços e exibido como projeção; não altera a equity realizada canônica até que uma parcial ou fechamento seja confirmado.

## Reconciliação e recuperação

No boot ou sincronização:
- Cloud, Radar e Terminal leem posições OPEN/CLOSING e reconstroem seus caches de gestão;
- posições CLOSED removem cópias locais e recuperam o histórico sem creditar equity novamente;
- snapshots ausentes ou incompletos geram posição órfã/alerta, não fechamento inventado;
- IDs canônicos evitam duplicação entre executores e entre reinícios.

A reconciliação registra divergências sem fechar posições. Uma posição canônica sem snapshot não pode ser gerida com segurança; continua no ledger, consome exposição e requer reparo explícito.

## O que ainda não foi unificado

Há um único livro financeiro e uma única equity realizada, mas os gestores de ticks/saídas ainda são implementações distintas no Cloud, Radar e Terminal. Esta etapa não cria um único algoritmo de gestão de stop, parcial, alvo e timeout.

## Validação necessária antes de produção

1. Usar ambiente Firebase de demonstração, com regras, autenticação, CORS e ETag confirmados.
2. Confirmar que Cloud, Radar e Terminal apontam para o mesmo RTDB/path.
3. Testar reservas concorrentes de duas instâncias, inclusive símbolos diferentes com limite diário de uma entrada.
4. Testar parcial, stop, alvo, fechamento e PnL em cada executor, verificando que equity é creditada exatamente uma vez.
5. Reiniciar navegador e Worker com posições abertas/fechadas; comparar IDs, quantidade restante, stop, histórico e equity.
6. Simular falhas de rede entre reserva, commit, atualização parcial, fechamento e anexação do histórico.
7. Comparar reconciliação/shadow em amostra representativa antes de remover qualquer gestor local.

Testes com Firebase mock não substituem a validação real de ETag, CORS, regras e concorrência no RTDB. Não promover a PR nem ativar o rollout de produção enquanto essas verificações não forem concluídas.

## Rollback

Pausar novas entradas antes de reverter. Preservar o ledger; não apagar posições, eventos ou reservas. Reconciliar todas as posições OPEN/CLOSING antes de voltar a qualquer executor anterior. Nunca converter reservas ou posições abertas em CLOSED como parte do rollback.

## Arquivo de diagnósticos fechados (5.6.76)

O Worker verifica o tamanho operacional periodicamente. A partir de 8 MiB (estimativa
em caracteres), campos volumosos de diagnóstico de posições **CLOSED com histórico
confirmado** são arquivados em segmentos limitados de
`paper_execution_ledger_archive_v1`. O conteúdo original é uma string JSON
imutável; cada segmento é criado condicionalmente e lido de volta para comparar
todos os bytes antes da compactação canônica. Um conflito de ETag, erro de gravação
ou recibo divergente deixa o livro original intacto. Segmentos órfãos não têm
autoridade sobre o livro. Nenhum saldo, reserva, execução, parcial, histórico
financeiro, posição aberta, cursor ou prova de ML/estrutura é removido. O quadro
da caixa da onda permanece na projeção. Para auditoria profunda, use
`readFullPosition(id)` e `readArchivedDiagnostics(ref)` para recompor os campos
originais, sem inflar as leituras operacionais. A revisão cresce uma única vez na
compactação e as transações financeiras continuam com ETag.
