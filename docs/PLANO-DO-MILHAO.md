# Plano do Milhão — roteiro técnico e de validação

**Versão:** 1.2  
**Data de referência:** 17/12/2026 (atualizado após PR #94)  
**Escopo:** Encryptos Quant V5, Paper Bot, Telegram Cloud, Super Painel/Desk, E1/E2/E3, ledger e ML 16D.

> Este documento é um plano de engenharia, validação e gestão de risco. Não é promessa de retorno, projeção de lucro ou autorização para operar capital real. O objetivo patrimonial de 1.000.000 ainda precisa ter moeda, capital inicial, aportes, horizonte e limite de perda definidos. Nenhum retorno mensal é presumido.

## 1. Princípio central

O projeto só avança de fase quando os dados provam que a fase anterior funciona. Um sinal do Telegram, uma marcação “MEGA”, um pico de MFE ou um backtest isolado não representam lucro realizado na conta.

A hierarquia de evidência é:

1. **Sinal observado:** candidato detectado pelo motor.
2. **Resultado forense:** movimento posterior medido em candles; pode não ter sido executável.
3. **Backtest:** simulação com regras, custos e premissas explícitas.
4. **Paper executado:** posição simulada com entrada, saída, quantidade, taxas e ledger completos.
5. **Execução real:** só depois de validação estatística, teste operacional e definição formal do orçamento de risco.

Não misturar as camadas. O Cloud pode apresentar ROE sem um PnL em USD verificável; esses resultados não podem ser somados ao ledger local em USD.

## 2. Estado técnico confirmado em 17/12/2026

A revisão funcional auditada (PRs #88–#90, Smoke Check #505 e Pages #439) é `d9a114e760f42f058dd8f70c74e5c2376e49d8b4` (17/12/2026 às 22:13 UTC). A atualização documental desta versão 1.1 foi integrada pelo PR #91, commit `5376443149c27ff19ce0067c09853810b75dee47`.

| Entrega | Estado confirmado |
|---|---|
| Unificação dos limites de posições totais, LONG e SHORT sob autoridade da Desk (PR #81) | Integrada |
| Timeout de 12 s nas chamadas Firebase do painel e recuperação do lock de sincronização (PR #82) | Integrada |
| Teste de requisição Firebase pendurada incluído no Smoke Check (PR #83) | Integrada |
| Curadoria ML exige preço real, timestamp, métricas e vetor 16D válidos; aprovações legadas inválidas são ignoradas (PR #84) | Integrada |
| Smoke Check #505 e Pages #439 na `main` `d9a114e7` | Aprovados após o merge do PR #90 |
| Proteção ML contra Vec16 derivado de WIN/MEGA, metadados Cloud sintéticos e snapshot atual em candles históricos (PR #88) | Integrada; CI aprovada |
| Quarentena de amostras Cloud `TG_*` persistidas sem proveniência de vetor na entrada e bypass de aprovação antiga (PR #89) | Integrada; CI aprovada; dados brutos não apagados |
| Snapshot de quantidade/notional/margem/perda planejados no histórico Cloud, marcado `SIMULATED_PLAN_ONLY` (PR #90) | Integrado; CI aprovada; não representa fill nem PnL realizado em USD |
| Cloud Collector run #104 | Concluiu com sucesso em 17/12/2026 às 21:30 UTC; SHA do turno `7d576062...` |
| Cloud Collector run #105 | Run `50162171040`, iniciado às 21:29:58 UTC; permaneceu `in_progress` nas consultas subsequentes até 22:34 UTC, sem conclusão observável nesta auditoria; manter somente a execução original e validar o auto-chain após o término |
| Proteção ML contra Net sintético no Neural Pattern Vault e cópias persistidas inválidas (PR #94) | Integrada; exige `realizedNetPct`, proveniência `REALIZED_TRADE_LEDGER`, ID de trade, timestamp real e quarentena de cópias antigas do Vault/curadoria |
| Smoke Check pós-merge #94 (run `50174097187`, SHA `acb13a2a`) | Aprovado em todas as etapas em 17/12/2026 às 22:34 UTC |
| Pages pós-merge #94 (run `50174094974`) | Deploy iniciado após o merge; estado ainda em processamento na última consulta de 22:34 UTC |
| Semântica ML online (issue #93) | Aberta: separar métrica de oportunidade MFE de resultado financeiro final; nenhuma regra de entrada/saída foi alterada |

| Persistência Firebase do fechamento específico INITUSDT do print | Ainda não verificada diretamente; não há conector de leitura do Firebase disponível nesta auditoria |
| Validação estatística fora da amostra do conjunto completo E1/E2/E3 e SHORT | Pendente |

**Importante:** CI verde prova que os contratos de software passaram; não prova que Firebase, Telegram, eAssets e a conta Paper estejam sincronizando corretamente em produção.

### 2.1 Correções de integridade posteriores (PRs #88–#90)

**PR #88 — integridade temporal e proveniência do ML**
- O treinador não reconstrói Vec16 a partir de rótulos/resultado de trade fechado (por exemplo, `WIN` ou `MEGA`).
- O histórico Cloud bruto só alimenta treinamento quando tem vetor 16D existente e metadados reais: ID, ativo, entrada positiva, timestamp de entrada, timeframe aceito, ROE/MFE/MAE/Net numéricos.
- Removidos placeholders de preço `1`, horário atual, timeframe genérico e estimativas de MFE/Net derivadas de ROE.
- A mineração de candles históricos não usa mais o snapshot atual do Firebase para classificar candles passados; os recursos do candle são alinhados ao próprio histórico.
- O fechamento Cloud preserva o timeframe usado na entrada.

**PR #89 — isolamento de amostras persistidas antigas**
- Registros Cloud antigos com ID `TG_<ATIVO>_<TIMESTAMP>` já armazenados em datasets compactados/Supabase são excluídos do treinamento quando não há prova da origem do Vec16 na entrada.
- Curadorias manuais antigas desses IDs não podem contornar os gates de qualidade.
- Os registros não são apagados do banco; são ignorados no caminho de treino até que exista reconstrução verificável a partir do histórico bruto.

**PR #90 — dimensão planejada do Cloud**
- O histórico Cloud passa a preservar quantidade, notional, margem, perda máxima planejada no stop, preço de referência da entrada/stop e alavancagem do plano adaptativo, quando o plano usa stop estrutural e os valores são válidos.
- O status é `SIMULATED_PLAN_ONLY`. São dados de dimensionamento do plano, não fills, não execução de exchange e não lucro líquido realizado.
- Não foi criado `netUsd`; Cloud continua percentual/ROE-only até existir quantidade efetivamente executada e contabilidade de custos verificável.
- Modos de stop diferentes do estrutural não recebem um snapshot de sizing potencialmente incompatível.

**Verificação após integração:** Smoke Check #505 e Pages #439 passaram na revisão `d9a114e7`. Isso é evidência de CI/build, não de comportamento de runtime em Firebase/Telegram.

**PR #94 — exclusão de resultados financeiros sintéticos do ML (17/12/2026)**
- O Neural Pattern Vault gera registros forenses de oportunidades; parte do `netPct` legado é estimado a partir de MFE/MAE e não representa operação executada. O treinador deixa de aceitar esse campo como Net financeiro.
- Uma amostra do Vault só entra no alvo financeiro se apresentar `realizedNetPct`, `resultProvenance = REALIZED_TRADE_LEDGER` e `realizedTradeId`, além de timestamp, preço, timeframe, MFE/MAE e Vec16 válidos.
- `y_win` é calculado pelo Net realizado validado. MFE alto com Net realizado negativo não é classificado como vitória financeira.
- Cópias antigas de registros rejeitados, já persistidas no Supabase (`ml_samples`) ou no dataset compacto, são ignoradas pelo mesmo ID. O histórico é preservado; não é apagado.
- Curadoria manual exige `timeSec` original; `savedAt` não substitui timestamp de entrada. Cópias persistidas de aprovações manuais inválidas também são isoladas do treino.
- PR #94 foi integrado pelo commit `acb13a2ba2103244a9d386b14305fac3a9e76065`. Smoke Check pós-merge #510? Não: o run correto é `50174097187`, que passou todas as etapas. Pages `50174094974` estava em processamento na última consulta.
- Esta correção não modifica E1/E2/E3, execução Cloud, stops, alavancagem, cooldown ou o classificador ML online.

**Importante:** o PR #94 protege o alvo financeiro do treinador de amostras forenses sintéticas; não converte o Neural Pattern Vault em ledger de trades e não valida desempenho financeiro do bot.

## 3. Integridade dos dados — primeiro bloqueio de qualidade

Os arquivos históricos disponíveis para esta auditoria contêm 780 registros de sinais/curadoria, não 780 operações de conta encerradas.

Resumo do conjunto:

- 521 registros `PENDING`, 257 `GOLD` e 2 `TRAP_VETO`.
- 103 registros `Vela Forense` com `entryPrice = 0`; são observações sem preço de execução utilizável.
- 779 registros LONG e apenas 1 SHORT.
- As fontes misturam Dataset ML Nuvem, Forense Local, Top 3 Tracker e Bot TG 24/7.
- O subconjunto identificado como E1/E2/E3 no Bot TG contém apenas 23 registros: 8 E1, 8 E2 e 7 E3, quase todos ainda pendentes.

Consequências:
- Não calcular win rate de conta usando `outcomeCat` agregado.
- Não tratar os rótulos `MEGA` como lucro realizado.
- Não treinar com amostra sem preço real ou vetor 16D válido.
- Não declarar o motor SHORT validado com um único registro.
- Não mudar parâmetros de E1/E2/E3 com base nessa amostra pequena.

A PR #84 implementa a proteção no fluxo de curadoria e treino; ela não corrige retrospectivamente campos ausentes nos arquivos originais nem transforma os 103 registros forenses em operações executáveis.

### Evidência de reentrada rápida — baseline anterior à correção

A auditoria consolidada do ledger de testes encontrou 141 eventos E3 Cloud; 80 eram tentativas em BARDUSDT e as 80 terminaram em STOP ESTRUTURAL INICIAL. Também identificou 70 novas entradas em até 3 segundos após 90 stops estruturais e 13 em até 3 segundos após 21 encerramentos Killzone. A duração mediana das operações E3 Cloud nessa amostra era 24,84 segundos, com MFE mediano de 0,34% Spot e MAE mediano de 2,74% Spot.

**Contexto temporal:** essa amostra reflete o comportamento anterior ao commit `154349d6` (17/12/2026, 20:58 UTC). Esse commit adicionou o mapa persistido de cooldown por símbolo como segunda trava de reentrada na auditoria Cloud, alimentou o voto A10 com o resultado combinado e manteve a exceção de 5 minutos para BE second-chance e reversão de trap oposta confirmada. A quarentena padrão configurada é de 45 minutos; o valor efetivo pode ser ajustado pela Desk.

O Smoke Check #505 (`50170346603`, SHA `d9a114e7`) executou com sucesso as etapas de quarentena de reentrada e integridade da curadoria ML 16D. O resultado confirma os contratos testados no código, mas não comprova a taxa real de reentrada após a correção; isso exige amostra pós-patch em runtime. Portanto, os 70/90 e 13/21 são baseline pré-correção, não evidência de que o código atual continua reentrando dessa forma. **A correção está no código e na CI; a eficácia em runtime ainda depende de uma nova amostra pós-correção.**

## 4. Fases e critérios de saída

### Fase A — estabilidade operacional 24/7

**Objetivo:** provar que a plataforma coleta, processa, persiste, recupera e apresenta o mesmo estado.

Critérios:
- O Collector termina o turno e o auto-chain seguinte inicia na revisão atual da `main`.
- O watchdog não duplica workers e consegue recuperar uma execução realmente ausente/falha.
- Heartbeat recente do Collector e do Cloud Notifier; ausência de heartbeat deve aparecer como indisponibilidade, nunca como “online”.
- A sincronização Firebase do painel não fica presa; timeout libera a UI sem esconder a falha.
- Falhas Telegram/Firebase não geram confirmação fictícia de gravação.
- Uma operação encerrada sai de `watching`, entra uma única vez em `history` e aparece em Últimos Fechados.
- Fechamento duplicado, retry de worker ou timeout não duplica PnL nem histórico.
- A quarentena Cloud por ativo é aplicada antes de autorizar uma nova entrada E1/E2/E3; a nova amostra pós-`154349d6` deve ser auditada para confirmar redução de reentradas quase imediatas sem bloquear reversões opostas realmente confirmadas.

**Teste de reconciliação obrigatório:** para cada trade Cloud, comparar `id`, símbolo, lado, entrada, saída, motivo e timestamps entre evento/Telegram, `telegram_cloud_state.watching` e `telegram_cloud_state.history`. Fazer o mesmo para os ledgers locais, sem misturar origens. O encerramento INITUSDT mostrado em 17/12 precisa ser um caso dessa reconciliação.

### Fase B — contabilidade Paper e saídas

**Objetivo:** provar que o resultado publicado é o resultado efetivamente registrado.

Para cada trade Paper fechado, exigir:
- ID único, origem do ledger, estratégia, símbolo, lado, timeframe, preço de entrada e saída.
- Quantidade/notional/margem, alavancagem e timestamps.
- Gross PnL, taxas, slippage assumido e Net PnL em USD.
- MFE, MAE, parcelas, stop inicial/final e motivo de encerramento.
- Reconciliação: `Gross USD - Fees USD = Net USD`, dentro da tolerância contábil definida.
- MFE capture e giveback calculados em retorno Spot, não confundidos com ROE.

Cloud ROE-only permanece como métrica percentual observacional se não houver notional e PnL em USD verificáveis. Não preencher `netUsd` artificialmente.

### Fase C — validação estatística E1/E2/E3

**Objetivo:** saber em que condições cada estratégia realmente tem vantagem, sem misturar regimes ou fontes.

A amostra de avaliação deve conter apenas operações fechadas e válidas, com preço real, custos, execução e resultado final. Separar:
- E1, E2 e E3.
- LONG e SHORT.
- 5m, 15m, 1h e outros timeframes efetivamente usados.
- Regime BTC/mercado e contexto de volatilidade/liquidez.
- Fonte Cloud, Paper Radar e Paper Terminal; nunca somar fontes incompatíveis sem normalização.

Métricas mínimas:
- quantidade de trades válidos e independentes;
- expectancy líquida por trade;
- profit factor após custos;
- win/loss/scratch;
- drawdown máximo e duração de recuperação;
- média/mediana de MFE e MAE;
- captura do MFE e devolução do pico;
- motivo da saída e tempo em posição;
- resultado por lado, estratégia, timeframe e regime.

Validação:
1. Congelar regras e parâmetros antes do período de teste.
2. Separar cronologicamente treino, validação e teste fora da amostra.
3. Aplicar walk-forward/embargo temporal; não embaralhar a sequência temporal.
4. Incluir taxas e slippage realistas em toda avaliação.
5. Medir incerteza com intervalos de confiança ou bootstrap por blocos, respeitando dependência temporal.
6. Só considerar vantagem confirmada quando a expectativa líquida fora da amostra é positiva, robusta a custos e não depende de um único ativo, período ou outlier.
7. Manter SHORT em estado exploratório até existir amostra fechada suficiente; não inferir desempenho SHORT a partir de LONG.

Como regra de governança inicial, buscar pelo menos 100 trades fechados e válidos fora da amostra por estratégia/lado antes de tomar decisão de desempenho. Esse número é um piso de triagem, não uma garantia de significância nem substituto de intervalos de confiança.

**Não alterar os gatilhos E1/E2/E3 automaticamente** só porque uma métrica isolada piorou. Primeiro classificar se o problema é entrada, qualidade do sinal, saída, custos, execução ou regime.

### Fase D — Paper em produção controlada

**Objetivo:** validar o comportamento contínuo com o mesmo código e configuração que seriam usados em produção.

Manter Paper até que:
- ledger esteja reconciliado;
- nenhum fechamento desapareça ou duplique;
- limites de posições totais/LONG/SHORT sejam respeitados;
- pausas, cooldowns e limite diário funcionem;
- Cloud e Paper não discordem sobre propriedade de uma posição;
- saída por stop, BE, parcial, Surf e fechamento manual fique registrada;
- métricas estatísticas da Fase C sejam aprovadas;
- um período de observação contínuo cubra diferentes sessões e regimes.

Não subir alavancagem, tamanho ou número de posições para “forçar” resultado durante a validação.

### Fase E — liberação gradual de capital real

Só iniciar depois de aprovação explícita dos critérios anteriores e definição de:
- moeda do objetivo (por exemplo, BRL ou USD);
- capital inicial disponível e reserva fora do robô;
- aporte mensal sustentável;
- horizonte desejado;
- perda máxima tolerável (por dia, mês e pico-a-vale);
- risco por trade e limite de exposição total;
- regra de redução/paralisação após drawdown;
- política para sacar lucros versus reinvestir.

A primeira liberação deve ser pequena, com limite rígido de perda e reconciliação diária. Aumentos de capital precisam depender de resultado líquido real e estabilidade, nunca de MFE, backtest isolado ou rótulo MEGA. Um limite de risco não deve ser ampliado para compensar perdas.

## 5. Modelo matemático do objetivo patrimonial

O alvo é `T = 1.000.000` na moeda a definir. Não foi assumido retorno mensal.

Para capital inicial `C0`, aporte mensal `A`, retorno mensal líquido `r` e `n` meses (aportes no fim de cada mês):

```
FV = C0 * (1 + r)^n + A * (((1 + r)^n - 1) / r)
```

Se `r = 0`:

```
FV = C0 + A * n
```

O `r` só pode ser preenchido com cenários de sensibilidade ou retorno líquido observado, depois de taxas, slippage, perdas, impostos aplicáveis e períodos sem operar. Cenário otimista não é previsão. O plano deve comparar também cenário de retorno zero e cenário de perda/drawdown.

## 6. Painel mensal de governança

No fechamento de cada mês, registrar:
- revisão de código/configuração em uso;
- tempo de disponibilidade do Collector e Notifier;
- erros de Firebase/Telegram e recuperações;
- número de trades por ledger e reconciliação;
- PnL líquido USD apenas onde verificável;
- MFE capture/giveback;
- métricas OOS por estratégia/lado/regime;
- drawdown, exposição e violações de limites;
- decisão: manter Paper, continuar observação, reduzir risco ou avançar de fase.

Toda alteração de estratégia deve ter hipótese, amostra de validação, comparação antes/depois e rollback. Guardar a configuração usada em cada trade para que o resultado seja reproduzível.

## 7. Definição de “pronto”

O projeto não está “pronto para imprimir dinheiro” apenas porque a build passou. A definição de pronto para uma fase é:

- **Software:** Smoke, Desk UI e deploy verdes.
- **Operação:** Collector/Cloud observáveis, sem duplicidade e com recuperação comprovada.
- **Dados:** ledgers e histórico reconciliados, sem mistura de ROE Cloud com USD Paper.
- **ML:** amostras válidas, sem preço placeholder, sem PENDING usado como resultado final.
- **Estratégia:** expectativa líquida OOS positiva e robusta, com drawdown dentro do limite previamente definido.
- **Capital:** moeda, capital, aportes, horizonte e perda máxima documentados; qualquer avanço real é gradual e monitorado.

Enquanto algum critério estiver pendente, a decisão padrão é continuar em Paper e não aumentar exposição.

## 8. Pendências de execução para a próxima auditoria

1. Acompanhar a conclusão do Collector #105 (run `50162171040`) e o auto-chain seguinte. A execução original permaneceu `in_progress` nas últimas consultas até 22:34 UTC; não cancelar nem disparar um segundo Collector.
2. Consultar os registros Firebase de `telegram_cloud_state` e reconciliar INITUSDT (fechamento Mega-Surf) entre `watching` e `history`.
3. Reconciliar a saída AEROUSDT do Paper Radar com o ledger local e confirmar Gross/Fees/Net.
4. Coletar histórico fechado Paper/Cloud limpo suficiente para a Fase C; a planilha de sinais antiga não substitui esse ledger. Separar os resultados posteriores ao cooldown `154349d6` e comparar a taxa de reentrada pós-stop/Killzone com o baseline anterior.
5. Resolver a issue #93 sobre o rótulo do ML online `MEGA_WIN`: hoje o caminho de treinamento aceita `MFE >= 5%` mesmo quando o ROE final é negativo e incrementa `wins/megaWins`. Tratar como alvo de oportunidade/captura, não vitória realizada; definir métricas separadas antes de alterar o classificador ou usar esses contadores como win rate financeiro.
6. Produzir o primeiro relatório walk-forward E1/E2/E3, LONG/SHORT, com custos e intervalos de confiança.
7. Só então preencher o modelo patrimonial com os dados financeiros definidos pelo titular.

---
**Regra final:** o objetivo de um milhão é uma meta patrimonial; o robô é uma ferramenta sob validação. Proteger o capital e preservar dados verdadeiros são pré-requisitos, não obstáculos ao plano.
