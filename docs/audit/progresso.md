# ENCRYPTOS | Registro de reengenharia

## Fase 0 · base main 6816190

Inventário textual dos 176 arquivos em inventario.md. HTML 422237 bytes, JS 3110558 bytes, CSS 37946 bytes incluindo fontes fora do caminho de produção. GitHub Pages estático sem bundle local. A leitura dirigida dos caminhos críticos ainda não certifica todo o repositório.

| Área preservada | Caminho e controle |
|---|---|
| eAssets, fluxo, BTC e liquidações | userscripts → collector → standardized_latest, market-feeds, live-stream, liquidity-book. Top 35 e mínimo inclusivo de 753 trades no último minuto no pré-filtro do painel Cloud. Auditar separadamente o Auto-Loop. |
| E1/E2/E3, C1–3, G1–8, F1–6, R1–5 | Super Painel, shared-e123-decision, curadoria, btc-regime-bots, phases, fractal-mtf-engine e notifier. Comparar entradas por replay antes de unificar filtros. |
| LTB/LTA, EMA, ATR, OI, LSR, CVD, HFT, traps, agentes | js/market, js/strategy e avaliação profunda do notifier. Preservar vetos e A10. |
| Stop, BE, parciais, surf | adaptive-leverage-risk, unified-paper-engine → paper-execution. Reserva com ETag e migrações browser_v1/cloud_v1 em paper-account-ledger. |
| Controle e execução | Desk → telegram_cloud_config → coletor/notifier → desk_live_radar. GitHub Actions de coleta, watchdog, treino e CI. Telegram é canal de entrega. Não testar envio real. |
| Diário e aprendizado | signals-db, Supabase, Firebase, ml-tracker, ml-trainer e js/ml. Log recente limita 140 decisões/24h e Radar publica 25. Não inferir 190 operações a partir desses recortes. |
| UI | index, chart, desk, backtest, signals-db e shell mobile com iframe. Dependências CDN, armazenamento local e pontes entre páginas. |

PR 41 (b4082aa) liberou contagem para validação. Na v1.4 o estado TRIGGERED, vencedor e escudo comandavam a prontidão. Hoje há decisão compartilhada, plano adaptativo e fluxo. Não restaurar limites nem eliminar filtros. PRs 98–105 introduziram adaptação, watchdog, unificação e controle. 106 já aguarda a abertura. 104 removeu a execução automática do Auto-Loop local. 107 incorporou A10 contextual e espera por pullback, sem commits posteriores na base. Nenhuma evidência estatística de superioridade de uma versão.

Linha de base Node 24.22.3, node --test tests/*.test.* com 289/294. Cinco contratos textuais esperam código anterior à delegação de transições, escudo, prioridade do painel e retirada do listener local. Chromium isolado, 1440×900, 1,3 s após commit, Desk 55 requisições tentadas, DOMContentLoaded 364 ms, TaskDuration 359 ms e heap 2,3 MB. CDN bloqueada causa erro de inicialização Tailwind em quatro páginas. Não confundir com desempenho de produção.

Riscos prioritários encontrados no código
- Radar perde identidade do Ledger e anuncia sucesso depois de falha. Reconciliação repete migrações concluídas.
- Preferência local Auto Paper diverge do worker. PATCH legado só na raiz ignora precedência de operational.
- Desk estima saldo com 25% da banca por ROE mesmo após remoção de watching/history pelo worker.
- Autenticação Firebase via URL, HTML dinâmico, listeners e timers precisam revisão. Não há regras RTDB versionadas que comprovem permissões de produção.

## Checkpoint de integração · fases 1–6 parciais

- 049aaf9 – js/core/paper-account-ledger, engine-control-config e js/ui/backtest-telegram-paper. Com migrações e saldo confirmados, o orquestrador passa de quatro leituras diretas para duas e evita duas chamadas de bootstrap. As leituras internas de restauração, reconciliação e transação continuam. Identidade, falha de rede e mensagem de veto têm testes. O motivo da falha de rede específica do iPhone continua indeterminado.
- c66a238 – Super Painel, bootstrap, desk-cloud-client e notifier. Retirados disparo automático local do painel e PATCH legado. Abertura manual permanece. Auto Paper controla a configuração do worker inteiro e não os filtros visuais locais. Heartbeat até 120 s, estado operacional conhecido, revisão e prontidão do livro condicionam a indicação de ativo. O worker 5.2 precisa chegar junto com o frontend. Com versão anterior, o botão só consulta. O comando usa PATCH e leitura de retorno, sem exclusão distribuída entre dois operadores.
- Os 12 pareceres voltam como auditoria baseada na versão anterior à PR 98. A10 registra reentrada e Taker contextual. Os pareceres não somam pontos nem criam veto novo. O Desk distingue análise local de parecer do worker por símbolo e período. Falta validar paridade por replay. O worker continua exigindo a primeira migração browser_v1.
- 72031b2 – páginas HTML e CSS compartilhado. Saldo realizado, margem e exposição proporcional ao nocional de entrada, sem marcar a mercado. O resumo usa cache do último estado confirmado no ciclo. A série sintética de ROE saiu do modo nuvem. Diário com o mesmo limite na tabela, cartões e seleção, padrão 190, opção Todos. Exportação limpa ainda usa todos os sinais filtrados elegíveis. Não recupera registros ausentes no Firebase.
- Gráfico mantém Lightweight Charts e atualizações incrementais. Formatação compartilhada abaixo de 0,01, limitada a 16 casas. Não há evidência que justifique trocar Canvas por WebGL ou licença Advanced Charts. Falta validar tickSize por ativo.

### Evidências e limitações

Node 24, node --test tests/*.test.* com 300/300. Contratos textuais atualizados para a arquitetura atual, remoção de ativação sem estado conhecido e novos tokens. Não executado envio externo. Chromium em 1440×900, 390×844 e 844×390 com HTTP local, CDN e serviços externos bloqueados, sockets interceptados. Cinco rotas sem exceções observadas após ajustes de interface, antes do último ajuste de precisão. Desk 1440, 55 tentativas antes e depois, heap 2,3 MB em ambos, DOMContentLoaded 364 → 495 ms, TaskDuration 359 → 495 ms em amostras únicas. Investigar em execuções repetidas. Sem conclusão de ganho global. Sem validação Safari, WebKit, disponibilidade 24/7, replay, latência Binance ou economia real de Firebase.

Próximos testes em ambiente separado com dados autorizados. Verificar primeira migração, reinício, veto por símbolo, reconciliação de taxas e parciais, diário canônico, duplicidade de scanners e paridade MTF. Revisar permissões e isolar demonstrações automáticas. A reengenharia não está concluída.

Rollback antes da implantação consiste em fechar o rascunho. Se integrado, reverter o merge em PR própria e restaurar frontend e worker compatíveis juntos. Não apagar o Ledger nem reiniciar migrações.

## Desk · rankings e auditoria sobre 63a6968

- desk.html, desk-ranking.js e forca-btc-lenses.js reutilizam as 16 lentes e ordenação persistida do Radar. Cada botão mostra até três resultados. Analisadas ordena o ciclo por score e Paper mostra até três posições na ordem do livro. O contador financeiro inclui todas. Sem substituições quando faltam candidatos. Preferências, cache de LTB, viradas e lotes podem diferir entre abas.
- O ranking é uma visualização. Não altera seleção, vetos ou risco do worker. O relatório copia os candidatos visíveis, pareceres e eventos recentes dos mesmos símbolos. Conferir timestamp, lado e signalId antes de associar decisões. Um veto após gatilho requer revisão e pode ser legítimo.
- Gráfico completo recebe símbolo e período do Desk. O gráfico compacto continua local. A navegação mobile lê o resumo do Ledger, com validade de 120 s e publishedAt produzido pelo worker desta revisão. O badge do Radar usa o último livro carregado. Sem comprovação da disponibilidade em produção.
- 304 testes Node. Chromium isolado com respostas de teste em 390 e 1440 px, sem overflow horizontal. Verificados 18 botões, listas de 0, 1 e 3 moedas, link de 5m e texto copiado. Safari, execução contínua, mercado e sincronização reais ainda não validados. Rollback por reversão da PR sem modificar registros.

## Desk e saúde do worker · base 93070e3

Em 18/12/2026 às 16h10 UTC, o run 50303206558 estava em execução no commit 6816190. Heartbeat do coletor 5.2.0 e Radar 5.1.0 recentes, recibo APPLIED com a revisão atual, migrações presentes. O timestamp de telegram_cloud_state ficou em 00h00 UTC até a última consulta às 16h14. O run anterior 50265165077 terminou com sucesso no Actions mas o job 155033301422 registrou 344 falhas de PUT nesse nó. O erro genérico descartava o status HTTP.

- Worker 5.4.0 codifica caracteres proibidos nas chaves de diagnóstico. Valores originais ficam em recent. Teste cobre decimais no Taker. Erros obrigatórios incluem status HTTP sem URL ou payload. Impedida reexecução de fechamentos já registrados fora da janela de 200. Verificar PUT em novo turno antes de considerar o incidente resolvido. Não reprocessar ML automaticamente.
- Desk diferencia Firebase, heartbeat, revisão, saldo e estado Telegram. Compatibilidade de leitura com 5.1.0 limitada ao saldo e realizado, após validar identidade e migrações. Sem inferir posições. Reconexão após suspensão e limites de espera de candles e conexão. Controles secundários agrupados. Força BTC recolhida na inicialização e na navegação.
- Evidências locais: 305 testes Node. Chromium 390 e 1440 px com fixtures, rankings e cópia. Leitura isolada do Desk com Firebase real confirmou saldo direto sem escrever. Radar abriu e fechou nas quatro abas. Não validada entrega Telegram, Binance no iPhone nem persistência pós-implantação. Sem reinício do Actions. Rollback por reversão da PR sem alterações nos registros.

## Radar e Desk após a PR 110

O turno 50303206558 de 18/12 começou às 13h16 UTC com 6816190. O merge b378501 ocorreu às 16h39 UTC. Às 16h44 UTC, o turno antigo ainda publicava 5.1.0. Dados recentes do Radar não comprovam a persistência do nó Telegram.

- Estado do worker compartilhado no Radar e Desk. Sem confirmação em worker antigo, revisão pendente, pausa divergente ou ciclo vencido.
- Os pré-sinais locais ficam separados do parecer do último lote Cloud por símbolo, com período e lado. Recusa de reserva exige correlação por signalId no mesmo lote. O relatório não deduz uma abertura a partir do score.
- Removidos o valor substituto de preço 1 e a gravação paralela de ordem pendente na simulação manual do modal. Aguardar o executor e apresentar o motivo retornado. Eixo do gráfico do Desk usa a precisão do formatador.
- 309 testes Node, Chromium isolado com fixtures de 390 e 1440 px e consulta somente leitura do saldo na versão 5.1.0. Sem mudança de estratégia. Para rollback reverter a PR do frontend.

### Verificação de produção em 18/12/2026

O turno 50346971583 iniciou às 17h14 UTC em b378501. Worker 5.4.0 com revisão correspondente, paused=false, migrações prontas e resumo do Ledger. O updatedAt de telegram_cloud_state avançou repetidamente (17h15m18s, 17h15m48s e 17h17m28s UTC). O coletor passou de HYDRATING_PANEL para ONLINE_PASSTHROUGH no Top 35 às 17h17 UTC. Chromium em 390 px, somente leitura do Desk publicado, registrou Paper ativo, ciclo 6, resumo do Ledger 1788 e os cinco indicadores financeiros preenchidos. Isso valida a versão publicada da PR 110 durante a observação. A PR de interface adiciona o rótulo de inicialização enquanto o coletor prepara o painel. Não foram disparadas ordens nem testado envio ao Telegram.

## Desk JARVIS · base 3f24a52

O Desk recebe até cinco análises do Super Painel do index via SuperSnapshot no mesmo navegador e origem. A lista expira em 120 s, é limpa quando o lote fica vazio e não alimenta decisões. O mostrador usa o score local ou, na ausência dele, o score Cloud da mesma moeda e período. O parecer vem de workerVerdict, preservando a distinção entre sinal, recusa e reserva. O relatório copiado separa o lote local do Top 3. A abertura direta no mobile preserva símbolo e período.

Mantidos os rankings, a conta Paper e as regras quantitativas. Nenhum scanner, timer ou acesso remoto adicional. Validação local com 311 testes Node aprovados e Chromium em 390 e 1440 px com dados de teste e rede externa bloqueada. Verificados link direto, seleção, gatilho local com veto remoto, rankings, gráfico vinculado e cópia. Pendentes Safari físico e implantação. Para reverter, reverta o commit da interface e seus testes. Nenhuma migração de banco.

## Auditoria de altas retrospectivas · base 4dd7efb

A Central misturava motivos atuais com raízes passadas pelo símbolo e reconhecia A10 e A12 como A1. O ranking agora conta cada categoria uma vez por raiz e só inclui vetos locais. Top 35 na raiz e decisão Cloud histórica ficam desconhecidos. O dossiê mantém as chaves v1, com valores nulos para comparações indisponíveis, e identifica os rótulos do rastreador. O primeiro gatilho local entre raiz e pico (exclusive) usa o histórico até a vela avaliada, sem novas requisições.

A raiz é escolhida com dados futuros e o modelo e configuração são os da auditoria. Não usar como teste fora da amostra ou comprovação de oportunidade executável. O JSON anterior não traz a série intermediária. Nenhuma mudança de estratégia, risco ou treino. 314 testes Node passaram, incluindo três de regressão. Validação com série histórica do evento e Safari pendentes. Reverter este commit restaura a versão anterior sem migração.

## Limites Paper no Desk · base 8aea436

Em Configurar Desk → Posições, o limite diário de entradas (1–100, dia UTC) chega ao worker e ao Paper local pelos campos maxTradesPerDay e maxTradesShift. Os limites simultâneos total, LONG e SHORT continuam separados. Apenas a opção explícita de Paper ilimitado remove todos os limites de quantidade. O Ledger conta reservas e mantém disjuntores.

Corrigido o uso do campo de 0x0 para salvar o cooldown geral. A espera geral passa a aceitar 0–1440 minutos, inclusive valores antes ignorados pelo piso de 10 minutos no worker. Se uma configuração antiga já contém 0 ou menos de 10 minutos, revisar antes de implantar. O 0x0 mantém 3–240 minutos e a quarentena após stop permanece independente. Recibos antigos sem valores de limite não confirmam aplicação.

316 testes Node passaram. Chromium a 390 e 1280 px com Firebase simulado validou edição, rejeição de 101, persistência na reabertura e recibos completos/incompletos. Sem escrita de configuração remota ou deploy. Para reverter, restaurar valores anteriores no Desk e reverter o commit em conjunto no site e no worker.

## Retomada de liquidez LONG · base bd1b722

Estudo isolado em js/strategy/liquidity-watch.js, ligado ao Radar Cloud, Desk, cópia e dossiê. Sem novos pedidos de mercado no ciclo do bot. O dossiê distingue primeiro gatilho e primeira aprovação e mostra a falta de confirmações mesmo com zero vetos. Metodologia e replay em [liquidez-2026-12-18.md](liquidez-2026-12-18.md).

322 testes Node passaram. O replay real conferiu os 22 fechamentos em 5m e 15m e a classificação das velas agregadas. Chromium com rede simulada em 390 e 1440 px validou o aviso, o veto e a cópia. Sem ativação de estratégia, implantação ou validação no Safari físico. Reverter o commit remove o estudo sem migração.
