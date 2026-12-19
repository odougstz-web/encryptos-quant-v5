# Laboratório Paper em paralelo (somente replay)

O laboratório **não habilita, agenda, altera ou executa ordens**. É um comparador offline: lê um JSON local e devolve hipóteses auditáveis. O comparador offline não precisa do Cloud. A integração do Cloud, quando publicada, é somente de diagnóstico e não participa dos sinais ou das ordens. Nenhum segredo ou computador com sessão de exchange é necessário.

```bash
node tools/replay-paper-shadow.cjs observacoes.json > comparacao.json
node --test tests/paper-entry-shadow.test.cjs tests/paper-runner-shadow.test.cjs tests/paper-shadow-replay.test.cjs
```

## Contratos de entrada

O JSON começa com `{"schemaVersion":1,"entries":[],"runners":[]}`. É possível fornecer só uma das listas. Cada observação em `entries` tem:

- `symbol`, `side` (`LONG`/`SHORT`), `strategy` (`E1`/`E2`/`E3`), `entryTf` (`5m`/`15m`) e `asOfSec`.
- `entryCandles` e, para E3, `macro15m`: cada janela é um objeto `{source:"BINANCE_USDM",symbol,tf,observedAtSec,completeThroughSec,candles}`. Cada vela é `{time,closeSec,open,high,low,close}`. `observedAtSec` é quando o conjunto ficou disponível no replay, `completeThroughSec` é o fechamento da última vela causal, e `closeSec` é o limite exclusivo (o último milissegundo inclusivo da Binance, mais um milissegundo). Todos os demais relógios desta seção são UTC Unix em segundos. Sequência incompleta, duplicada, desordenada ou de outro contrato não libera observação.
- `baseline` e `guards` são opcionais e independentes do cálculo de geometria. Se tiver um registro real do ciclo, ambos devem estar vinculados a `symbol`, `side`, `strategy`, `entryTf`, `triggerCloseSec`, `observedAtSec`. Use `baseline.verdict` entre `APPROVED`, `VETOED`, `PENDING`; em `guards`, use só os booleanos efetivamente registrados para `phase`, `flow`, `risk`, `corridor` e `eligibility`. Não reconstruir esses estados com candles nem substituir por verdadeiro. Sem eles, uma estrutura pode ser `PROVEN`, enquanto a observação completa permanece `PENDING`. Isso não é veto nem autorização de ordem. O campo `baseline` externo do relatório é o contrato geométrico atual recalculado; não representa um veredito operacional.

**E1:** diagnóstico da referência existente, sem regra concorrente. **E2:** retomada fechada do nível defendido após rompimento anterior, sem transferir evidência de outra estratégia. **E3:** primeira perna por pivô 15m confirmado causalmente e tomada do nível anterior antes de uma nova caixa local comprimida; o gatilho continua no fechamento 5m/15m. A lógica é espelhada para SHORT. O laboratório reconhece símbolos de base de um caractere; o contrato legado no comparador é mantido sem alterações para preservar a referência.

## Contrato de saída do runner

Cada item de `runners` recebe `{position,candles,asOfSec}`. A posição inclui `symbol,side,status:"OPEN",entry,stop,partialStage:2,beLocked:true,qtyInitial,qtyOpen` e duas parciais contábeis já confirmadas em `partials`: `{type:"LIQ1",qty,confirmedAtSec}` e `{type:"LIQ2",qty,confirmedAtSec}`. As quantidades têm de reconciliar com a sobra. Uma máxima que cruzou o alvo, um contador no diário ou um flag de fase não são recibos.

As duas velas consecutivas de 15m incluem `symbol,tf:"15m",marketSource:"BINANCE_USDM",time,closeTimeMs,closed:true,open,high,low,close`. `closeTimeMs` é o milissegundo inclusivo fornecido pela exchange. A avaliação só propõe apertar o stop da sobra por estrutura confirmada depois da segunda parcial; não muda o 0x0, não afrouxa o stop e não altera a posição. `effectiveFromSec` é a primeira abertura que não começou antes da avaliação. Nunca atribuir uma saída retroativamente à máxima/mínima de uma vela já iniciada.

## Como ler o primeiro resultado

Amostra pública: oito ativos, dois períodos de entrada, dois sentidos, E2/E3, entre 12/12 18h e 13/12 06h UTC e entre 18/12 21h15 e 19/12 01h15 UTC de 2026. Só candles USD-M fechados, janelas retrospectivas com corte causal. Foram 8.192 avaliações de configurações por combinação de ativo, horário, período, direção e molde. Sem OUSDT, por incompatibilidade conhecida do contrato atual com o símbolo, o E2 teve **30 provas contra 18**, e o E3 **6 contra 0**. Oito provas E2 adicionais foram observadas em OUSDT pelo laboratório; o comparador atual retorna dados insuficientes no ativo.

Isso é cobertura de estrutura, não sinais executáveis, acerto, P&L ou melhoria confirmada. As velas públicas não trazem os recibos de fase, fluxo, risco, corredor e elegibilidade usados em cada ciclo. Os exports de operações também não trazem, por padronização, os dois comprovantes temporais de parcial exigidos para ligar o replay de saída ao resultado histórico. O contrato de saída foi verificado com fixtures LONG/SHORT, horários e quantidades consistentes e cenários sem recibos. O próximo teste precisa desses eventos observados e de uma amostra independente com perdas antes de qualquer promoção.

## Captura Cloud em paralelo

O worker pode publicar `entryShadow` no diagnóstico já existente, após calcular o veto e o plano atuais. A saída compara E2/E3 no mesmo ativo, lado, período e fechamento. Guarda a estratégia e o primeiro veto atuais, o estado da fonte de candles, a estrutura nova e o motivo. Guarda apenas o recibo resumido, sem séries OHLC ou dados de posição. O veredito atual é de auditoria, não abertura/reserva. Nenhum campo desse recibo lê ou controla o executor.

Se o timeframe do gatilho é 5m e não existe janela 15m nativa completa, o observador usa apenas grupos completos de três velas USD-M observadas e fechadas, sem novo fetch do worker. Se o relógio ou a fonte não coincidem, o diagnóstico mantém a falta explícita. O Taker, stop e corredor do plano vigente são diagnósticos desse plano, não aprovação do contrafactual.
