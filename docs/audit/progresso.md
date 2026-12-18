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
