# Paper: fases não são moldes de entrada

F1 e F2 descrevem recuperação/acumulação; F3 descreve ignição antecipada;
F4 confirma rompimento com vários vetores (1,15 é um deles e não é prova
isolada). F5 e F6 descrevem continuação/avanço, não uma nova entrada.
O F6 exibido pelo classificador não comprova stop 0x0 executado no ledger.
A fase mínima do Desk permanece uma política global explícita. Se for F4,
continua podendo segurar um E2 antes de F4, independentemente do A10.

| Molde | Evidência de entrada | O que segura |
| --- | --- | --- |
| E1: pré-ignição/primeira onda | Base/compactação ou causa de raiz, soltura direcional, tridente de OI/atividade/força relativa. F1–F3 ajudam a armar; não são ordem. | ARMING sem gatilho, rejeição, esticada, macro contrário ou fluxo insuficiente. Preserva A10 de rompimento/contexto existente. |
| E2: pullback/reload | Toque/reteste ou LPS fechado, fechamento direcional recuperando a EMA21 e preço ainda seguro em relação à média. Para fluxo abaixo do Desk, exige origem real, ausência de pavio/rejeição, base próxima, contexto macro e OI/HFT. | Só recuou, perdeu a média, veio sem dado real de agressão, fluxo contrário ou sem retomada. Não exige romper LTB no reteste. |
| E3: segunda onda | Primeira perna detectada, nova acumulação MTF e rompimento de linha recente ou sweep/reclaim direcional fechado. Continua sob A10 de rompimento/contexto. | Sem primeira perna, sem acumulação, rompimento antigo isolado, sinal oposto ou retomada só em candle aberto. |

No E2, o caminho alternativo usa piso direcional `max(1, 0,8 × mínimo do Desk)`
e o mesmo teto de pavio de 30% usado na exceção contextual existente.
Com Desk em 1,15, 1,03 só confirma quando os demais vetores convergem.
Isso é hipótese de simulação, não calibração histórica.
Nenhuma regra de capital, saídas, cooldown, stop, ledger ou corretora muda.

## Validação paralela de fase fechada

O Radar, a Auditoria do gráfico e o observador Cloud usam o mesmo contrato de
evidência: lado explícito, último fechamento na janela do TF e dados faltantes
marcados. Apenas contagem de negócios observada entra na mediana da ignição,
e só valor comprador observado do perpétuo USD-M entra no Taker de rompimento;
candle spot, estimativa pela cor e candle ainda aberto não confirmam F4.
Séries menores podem ser agregadas se cada candle filho estiver presente.
O Chart não passa a sua série atual como se fosse dos quatro períodos.
O F6 mostra avanço de preço. O Desk só mostra o stop Paper 0x0 registrado
se o Ledger fresco tiver a posição do mesmo lado, stop válido que cubra
os custos simulados e marca de proteção no snapshot da posição.

No Cloud, `phase` e `phaseGate` continuam indicando a regra anterior realmente
aplicada à operação. `phaseEvidence` é a medição nova; `phaseShadow` registra
se a regra experimental por setup passaria, mas **não** muda score, veto,
ordem, limite ou reserva. O histórico de sinais também recebe fase observada,
horário de fechamento 5m e o parecer paralelo.

- E1: exige ignição ou rompimento confirmado em fechamento e gatilho/fluxo.
- E2: não exige F3 se houver F2, reteste recuperado em candle fechado e
  confirmação dos gates técnicos existentes.
- E3: exige uma perna direcional anterior no 15m, formação de base e
  retomada confirmada; volume diário isolado não comprova a primeira perna
  nesta análise paralela.
- Ausência de leitura, de gatilho ou de fluxo retorna espera no teste.
  Não muda a política vigente para F0. Isso precisa de validação própria.

### Replay de evidência, 18/12/2026 (Brasília)

19h46:17 VIRTUALUSDT: LONG F2; 17h59 (aprox.) RIVERUSDT: LONG F2;
19h15 BTWUSDT: LONG F3. SHORT F0 nos três recortes. Foram usadas velas
USD-M públicas fechadas de 5m/15m/1h/4h. Isso valida a reconstrução de fase,
não simula a ordem toda: não havia o snapshot eAssets/Ledger/configuração
point-in-time de cada entrada. Para decidir se troca a regra operacional,
comparar resultados líquidos, drawdown e custo de oportunidade em amostra
representativa congelada, por setup e lado. Não usar só os três prints.
