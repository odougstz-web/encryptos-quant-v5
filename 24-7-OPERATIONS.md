# ENCRYPTOS — Operação 24/7

## Como a continuidade funciona no GitHub Actions

O Cloud Collector roda em turnos limitados de 236 minutos. Cada turno mantém os processos de coleta e os sidecars de liquidez e Telegram pelo mesmo período; ao terminar, o workflow tenta enfileirar o próximo turno usando um token limitado ao repositório (GITHUB_TOKEN, com actions: write). O segredo legado GH_PAT pode continuar configurado, mas não é mais obrigatório.

O workflow .github/workflows/cloud-24x7-watchdog.yml é a camada de recuperação. Ele verifica execuções a cada 15 minutos, em minutos fora da virada da hora:
- Se não encontrar Collector em fila/em execução e o último turno tiver mais de 10 minutos, despacha outro turno.
- Se não encontrar ML Trainer em fila/em execução e a última execução tiver mais de 3h30, recupera o treinamento.
- Nunca dispara outro processo quando já existe execução correspondente em fila ou em andamento.

O ML Trainer continua com sua agenda normal de duas em duas horas. O watchdog só é uma proteção contra execuções perdidas/atrasadas.

## Workflows por função

| Processo | Como se mantém ativo |
| --- | --- |
| Coleta e hidratação eAssets | Turnos encadeados do cloud-collector.yml + watchdog |
| Liquidez multi-exchange | Sidecar do Collector, com supervisor de reinício |
| Radar e alertas Telegram | Sidecar do Collector, com supervisor de reinício |
| ML 16D | Cron de 2h + watchdog de recuperação |
| Testes e smoke checks | Sob push/PR ou acionamento manual; não são daemons |
| Desk no navegador | Atualiza Firebase enquanto a página está aberta; não precisa ficar aberta para o backend coletar |

## Segredos e variáveis necessários

Configure em Settings → Secrets and variables → Actions:

- EASSETS_EMAIL e EASSETS_PASSWORD, ou EASSETS_COOKIES_JSON, para autenticar o coletor.
- FIREBASE_DB_URL se usar uma URL diferente da padrão e FIREBASE_SECRET se o banco exigir autenticação.
- TELEGRAM_BOT_TOKEN e TELEGRAM_CHAT_ID para habilitar notificações.
- SUPABASE_URL e SUPABASE_KEY para persistência/treinamento ML.

O workflow tem permissions: actions: write; isso permite que o token próprio do job despache workflow_dispatch. Não é necessário criar um PAT pessoal só para fazer o encadeamento.

## Frequência de coleta do eAssets

Após a hidratação inicial do painel, o coletor usa intervalo-alvo de 2 segundos. O agendador verifica o vencimento a cada 100 ms; a consulta da fila remota roda separadamente em background a cada 2 segundos para não acrescentar uma pausa fixa ao ciclo principal.

O drawer de exportação é configurado na primeira coleta e reutilizado nos ciclos seguintes, acionando apenas a cópia do JSON enquanto permanecer aberto. Se o painel ou drawer for reaberto, a configuração é aplicada novamente. O ciclo não se sobrepõe: quando a extração, processamento ou publicação leva mais de 2 segundos, o próximo ciclo começa assim que o anterior termina. Portanto, 2 segundos é o alvo mínimo entre inícios de ciclo, não uma garantia de que todos os dados do provedor mudem nessa frequência.

## Limites e semântica

GitHub-hosted runners têm tempo máximo por job e cron pode atrasar ou não iniciar em períodos de carga. O relé de 236 minutos mais o watchdog reduz interrupções e recupera falhas, mas não é uma garantia contratual de uptime 100%.

Para disponibilidade rigorosa, hospede os daemons em VPS/serviço sempre ativo com supervisor (por exemplo, systemd ou Docker restart policy), health checks, alertas e armazenamento persistente. Esta configuração GitHub é uma camada de continuidade best-effort e não substitui uma infraestrutura de produção sempre ligada.

O Desk/worker atual faz coleta, análise, acompanhamento virtual e alertas. Este ajuste de disponibilidade não cria execução autenticada de ordens na corretora. Não interprete posições virtuais acompanhadas pelo worker como posições abertas/fechadas em uma exchange.


## Aceite de uma versão Paper

Confirme o SHA no Collector e compare com a versão e o timestamp publicados em `desk_live_radar`; uma execução verde ou apenas em andamento não confirma dados recentes. Com o navegador fechado, observe pelo menos dois turnos naturais, sem disparar concorrentes. Verifique a última coleta e a última auditoria separadamente. O runbook não supõe que exista um sinal a cada ciclo.

Em ambiente Paper isolado, verifique LONG e SHORT com reserva, parcial, stop, fechamento, recarga do Ledger e confirmação de configurações. Inclua timeout antes e depois do PUT, conflito ETag, perda do Telegram e indisponibilidade de candle. A ausência de entrega do Telegram não reverte a posição, e recibo incerto não deve ser reenviado automaticamente. Compare o ID entre Ledger, Diário e Telegram; dados ausentes não contam como zero.

A fila operável vem das rotas de estratégia Cloud/Super Painel dentro do Top 35 eAssets, com piso de 753 trades/min. Radar adaptativo pode anotar, mas não inaugura uma segunda fila. A fase por setup ainda é observação: não tratar candles ou fonte de Taker ausentes como veto avaliado, nem promover mudanças sem comparação por setup, lado e período.

A pausa temporizada e o limite diário por sequência de perdas são dois bloqueios. O fim da pausa não zera o contador. O timeout da saída v2 vale para novas posições Paper com preço elegível da Binance USD-M; não força posições existentes a fechar por idade após a atualização.

### Fontes do Paper: fila e vela não são a mesma coisa

O painel eAssets fornece universo, ranking e indicadores agregados. A projeção
`standardized_latest` não contém a série de 25 velas fechadas contíguas do
contrato nem seus recibos de fechamento; não é reconstruída nem rotulada USD-M.
O gatilho do Paper usa somente velas do perpétuo Binance USD-M com símbolo,
período, open time, close time e observação posterior ao fechamento. A vela
corrente fornece preço de referência, nunca confirmação do gatilho.

Quando o preço atual USD-M existe e a série oficial está incompleta, o worker
pode fazer uma consulta oficial adicional com janela de fechamento explícita,
até quatro recuperações por ciclo. HTTP 418/429/451 pausa as consultas
USD-M dos candidatos Paper (incluindo recuperação) por pelo menos três
minutos ou pelo prazo mais longo em `Retry-After`. O cache oficial fresco
continua válido; sem prova, a entrada fica bloqueada. A série contextual tem
cache separado e curto. Outras bolsas e Spot permanecem
contextuais e não substituem a série oficial. O parecer publica origem, falha e
recuperação em `structureAudit.paperKlines` (ou na cobertura quando não há
candles suficientes). Nenhum critério de estratégia, fluxo ou risco é relaxado.
