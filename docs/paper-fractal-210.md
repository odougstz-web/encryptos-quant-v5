# PAPER · Auditoria da 5.6.39 e replay de condução

Base da PR #210 em 17e43488b9efd9a43bb6c42cd5fbda4d4ec2e0a3. Corte dos dados em 22/12/2026 às 12h08 de Brasília, incluindo a vela de 12h07. Esta proposta está em avaliação. Não ativar a hipótese de condução com estes resultados.

## O que interfere na operação

| Arquivo e ponto auditado | Evidência e alteração |
|---|---|
| legacy-v14-entry.js · evaluateOriginal | Havia 12 fixo. O sinal lê o ROE do Desk e deriva o movimento spot pela alavancagem efetiva. Zero desliga o gatilho isolado. Ausência usa o padrão 8. |
| telegram-top3-notifier.js · mergeRuntimeConfig, buildConfigSyncReceipt, abertura | Removidos piso 35 do fallback e substituições de zero. A configuração plana e a aninhada consultadas indicavam 35. O recibo passa a informar o ROE. |
| paper-execution.js · step | Compara a cotação com o preço calculado do gatilho para evitar erro de ponto flutuante. O hard stop continua prioritário. |
| unified-paper-engine.js · transition | O piso líquido de LIQ1 podia baixar um BE anterior. O máximo entre o stop anterior e o piso evita o recuo. Preserva quantidade, custo e recibo. |
| paper-structural-risk.js · structuralRisk | Já rejeita stop estrutural acima do teto e aplica orçamento adaptativo. O plano histórico não foi redimensionado. |
| paper-timeline-ignition.js · checkTimelineIgnition | Exige transição nativa, atividade, confirmação compradora e preço sustentado. O teste aceita 44.999 ms e rejeita 45.000 e 59.000 ms com a mesma evidência. A frequência de atrasos reais permanece desconhecida. Janela mantida. |
| paper-fast-ltb.js · checkFastLtb e paper-micro-timing.js · createMicroTiming | Exigem prova de ruptura final ou recuperação no caminho aplicável. Preservados o funil original, a triagem e as regras específicas de cada molde. |
| paper-usdm-stream.js · prewarm e hydrate | Cache circular finalizado já existia até 4h. Diário passa a integrar o aquecimento e a restauração, até 16 barras, mínimo de 8 para leitura. A contagem real depende do contrato e da disponibilidade. |
| liquidity-24x7.js · getLiquiditySnapshot e usdm-cohorts.js | Saem a distribuição retroativa do OI, o book misto e os valores estimados por proporção de contas. Passam a valer janelas contíguas USD-M e diferenças de OI nas duas unidades. A interface usa zonas com largura uniforme. |
| paper-structural-surf.js · readMacroSurf e proposeTrail | A condução em uso continua em 15m. O caminho de observação em paper-fractal.js calcula a proposta em paralelo, respeita recibos e preserva 1h ou 4h durante correções. Nenhuma promoção experimental é enviada ao Ledger. |
| paper-reentry-watch.js · openWatch | Mantém a exigência de nova estrutura e associa o estado anterior da onda quando disponível. |
| ml-paper-cohort.js e ml-trainer.js | Mantêm Vec16 e a coorte de registros confirmados. Contexto adicional versionado, excursões, retenção e custos separados. Validação em janelas crescentes, sem veto. |

## Como interpretar

- A mostra registros fechados do Ledger. A decisão E3 de SKYAI em 5m ocorreu às 22h50min50s via WebSocket. A abertura foi às 22h50min51s. O lote de 23.783,8253 unidades a 10x arriscava US$ 47,95 com custos modelados até o stop de 0,0533452. O Ledger registrou LIQ1 de 25% às 22h54min07s e encerramento às 23h05min05s. A captura final não oferece o histórico completo de cada atualização do stop em A.
- B usa o motor de transição e o trail da 5.6.39, plano original e ROE registrado de 12. B reproduz inclusive a redução indevida do stop na primeira SKYAI. Esse ganho é um contrafactual inadmissível para a regra monotônica.
- C mantém o risco inicial e testa a configuração observada de 35% ROE, a segunda parcial em zona superior mais próxima e o trail por estrutura. A primeira parcial continua no plano. O gatilho de 35% a 10x é atingido com movimento spot de 3,5%, antes da primeira parcial. A mudança de relógio posterior já não pode salvar essa entrada.
- D é uma sensibilidade com ROE isolado em zero e proteção líquida após parcial. O resultado marcado é especialmente vulnerável à devolução do lucro. O stop ficou em 0,054266616316, sem promoção macro posterior. Não há validação independente dessa configuração.
- Cada linha começa em uma abertura comprovada e simula o lote isoladamente. Os contrafactuais se sobrepõem. Não somar como carteira nem presumir autorização de reentrada. Seis operações SKYAI fechadas na janela e o último fechamento disponível por controle antes do corte. Não houve reprodução dos candidatos vetados ou ausentes.
- As velas USD-M de 1m começam no primeiro minuto completo após a abertura. A simulação considera primeiro o stop vigente, com gap no preço de abertura, depois níveis em ordem crescente e fechamento. Só usa suporte com dois candles fechados à direita e após LIQ1. As horas simuladas representam o fim da vela. O caminho intraminuto, latência, pausas, quotes e book histórico não foram reconstruídos. B e C não reproduzem o worker inteiro. MFE e MAE de A são os valores salvos, inclusive zeros possivelmente incompletos. Custos simulados de 0,15% sobre a média dos preços por perna.
- Variação positiva de OI serve como indício de formação. Extremos de cada intervalo definem zonas candidatas. Uma visita e um fechamento além da zona têm estados distintos. Os horizontes se sobrepõem. Os valores de OI não identificam o lado do titular. Dados de 15m, OI, LSR e funding são limitados ao momento da decisão, com disponibilidade idealizada no timestamp do dado. A janela de até 500 observações de 15m cobre cerca de cinco dias de coortes. A leitura diária de candles é independente.
- As velas de cinco minutos agregadas por hora de abertura confirmam 0,04212 às 22h05, 0,04356 às 22h25, fechamento de 0,05160 na vela das 22h35, mínimas de 0,05492 às 23h, 0,06923 às 02h25 e 0,085 às 06h30. O fechamento da vela de 12h07 foi 0,11234. De meia-noite ao meio-dia, OI passou de 210.928.179 a 250.380.179 e LSR de 1,1133 a 0,6116. Candles diários seguem a fronteira UTC da Binance.
## Verificação da Timeline nativa de SKYAIUSDT

Consultei o painel eAssets Binance USD-M em 22/12. Os horários abaixo identificam a abertura da vela em Brasília. O valor final de 22h34 só fica disponível às 22h35 ou depois. A Timeline histórica não registra o instante em que o coletor recebeu a mudança. Não usei a consulta retrospectiva como sinal de execução.

- EMA Trend de 1m vermelha às 22h27, cinza entre 22h28 e 22h33 e verde às 22h34. A linha das 22h34 mostra preço 0,04810, RSI 65,73, EXP BTC 11 e cerca de 9 mil negócios. A virada de cor ocorreu com redução de negócios frente aos dois minutos anteriores. OI e LSR não aparecem nessas linhas de 1m.
- Em 5m a EMA permaneceu vermelha nas velas de 22h35 e 22h40. Na de 22h45 ficou cinza, com OI Trend verde, LSR 0,96 e EXP BTC 1. A primeira verde nessa sequência foi a das 23h30. Em 15m a EMA ainda estava vermelha na vela das 22h30. As últimas velas encerradas de 1h e 4h antes da abertura da posição mostravam, respectivamente, vermelho e verde.
- A EMA de 1m permaneceu verde na limpeza. A mínima da vela das 23h04 foi 0,05492, abaixo do stop já promovido de 0,0553629822 e acima do stop inicial. O preço fechou em 0,05787. O stop continua obrigatório.
- A linha de 22h50 exibe 0,05556 no painel e 0,05550 no kline de 1m. O recibo intrabar tem preço 0,05528. Mantive cada fonte e instante separados.

### Diagnóstico de entrada condicional

O teste usa o primeiro preço do minuto seguinte ao fechamento, 64 velas fechadas de 5m, o detector checkFastLtb e a invalidação E3 normal de structuralRisk. Exclui qualquer recuperação micro especial. O preço de decisão da última linha vem do recibo. O teste examina componentes isolados. Não reconstitui a fila Top35, a hora de recebimento da transição, o estado de ARMING ou os vetos do worker daquela noite.

| Instante | Cotação | Teste da LTB curta | Stop E3 padrão | Distância |
|---|---|---|---|---|
| 22h35 | 0,04811 | Pavio, fechamento abaixo de 0,04855 | 0,04174452 | 13,23% |
| 22h37 | 0,04928 | Fechamento acima de 0,04876 | 0,04174452 | 15,29% |
| 22h41 | 0,05232 | Fechamento acima de 0,05185 | 0,04234935 | 19,06% |
| 22h47 | 0,05422 | Fechamento acima de 0,05350 | 0,04314246 | 20,43% |
| 22h50min50s | 0,05528 | Janela rápida expirada | 0,04311530 | 22,01% |

Nenhuma dessas distâncias cabe no teto de 3,5%. O recibo histórico registrou rota direta F4, nível 0,05350, quatro fechamentos acima, cruzamento às 22h47 e stop a 3,5%. O resultado registrado não é reproduzido pela invalidação padrão nessa simulação. Não se pode atribuir à configuração histórica uma causa específica sem a trilha do plano original. B e C continuam condicionados à entrada histórica.

O registro de fase indicou ausência de 1h e 4h. A função capture em paper-agent-context.js só encaminhava 5m e 15m. A revisão inclui as séries nativas maiores finalizadas, mantém lacunas explícitas e permite F1 no contexto de aprendizado. Isso não altera o voto de entrada. Não houve promoção da hipótese, publicação ou reinício.

## Entradas e saídas

Horários de Brasília. MFE e MAE em percentual spot. Líquido em USD. Asterisco indica marcação de posição ainda aberta ao fim da série disponível.

| Ativo | Entrada | Preço | Stop | Alav. | Risco USD | Caso | Saída ou marca | Hora | MFE | MAE | Líquido | Motivo |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| SKYAIUSDT | 21/12/2026, 22:50:51 | 0.05528 | 0.0533452 | 10x | 47.95 | A | 0.0553629822 | 21/12/2026, 23:05:05 | 6.657 | 0 | 19.54 | STOP 0x0 / ESCADA |
| SKYAIUSDT | 21/12/2026, 22:50:51 | 0.05528 | 0.0533452 | 10x | 47.95 | B | 0.085507225 | 22/12/2026, 06:31:00 | 75.47 | 0.651 | 417.17 | STOP ESTRUTURAL SURF |
| SKYAIUSDT | 21/12/2026, 22:50:51 | 0.05528 | 0.0533452 | 10x | 47.95 | C | 0.0553629822 | 21/12/2026, 23:05:00 | 11.089 | 0.09 | 43.11 | STOP ESTRUTURAL SURF |
| SKYAIUSDT | 21/12/2026, 23:35:26 | 0.06523 | 0.06294695 | 10x | 48.05 | A | 0.06432 | 21/12/2026, 23:39:35 | 1.242 | 0 | -20.34 | STOP 0x0 / ESCADA |
| SKYAIUSDT | 21/12/2026, 23:35:26 | 0.06523 | 0.06294695 | 10x | 48.05 | B | 0.0653279184 | 21/12/2026, 23:40:00 | 2.33 | 0 | 0.00 | STOP 0x0 / ESCADA |
| SKYAIUSDT | 21/12/2026, 23:35:26 | 0.06523 | 0.06294695 | 10x | 48.05 | C | 0.06294695 | 21/12/2026, 23:42:00 | 2.33 | 3.5 | -48.05 | STOP LOSS |
| SKYAIUSDT | 22/12/2026, 00:09:37 | 0.06634 | 0.0640181 | 10x | 48.05 | A | 0.0664395847 | 22/12/2026, 00:20:14 | 1.492 | 0 | 0.00 | STOP 0x0 / ESCADA |
| SKYAIUSDT | 22/12/2026, 00:09:37 | 0.06634 | 0.0640181 | 10x | 48.05 | B | 0.0664395847 | 22/12/2026, 00:20:00 | 3.15 | 0 | 0.00 | STOP 0x0 / ESCADA |
| SKYAIUSDT | 22/12/2026, 00:09:37 | 0.06634 | 0.0640181 | 10x | 48.05 | C | 0.11234 | 22/12/2026, 12:08:00 | 70.003 | 2.397 | 514.47 * | OPEN_MARK |
| SKYAIUSDT | 22/12/2026, 00:31:10 | 0.07079 | 0.06831235 | 10x | 48.03 | A | 0.06831235 | 22/12/2026, 00:37:11 | 0 | 0 | -48.03 | STOP LOSS |
| SKYAIUSDT | 22/12/2026, 00:31:10 | 0.07079 | 0.06831235 | 10x | 48.03 | B | 0.06831235 | 22/12/2026, 00:37:00 | 1.709 | 3.5 | -48.03 | STOP LOSS |
| SKYAIUSDT | 22/12/2026, 00:31:10 | 0.07079 | 0.06831235 | 10x | 48.03 | C | 0.06831235 | 22/12/2026, 00:37:00 | 1.709 | 3.5 | -48.03 | STOP LOSS |
| SKYAIUSDT | 22/12/2026, 01:10:19 | 0.07453 | 0.071940585 | 3x | 47.31 | A | 0.07274 | 22/12/2026, 02:15:07 | 12.371 | 0.228 | 43.32 | STOP ESTRUTURAL SURF |
| SKYAIUSDT | 22/12/2026, 01:10:19 | 0.07453 | 0.071940585 | 3x | 47.31 | B | 0.0731745719 | 22/12/2026, 02:15:00 | 13.9 | 1.819 | 45.30 | STOP ESTRUTURAL SURF |
| SKYAIUSDT | 22/12/2026, 01:10:19 | 0.07453 | 0.071940585 | 3x | 47.31 | C | 0.0731745719 | 22/12/2026, 02:15:00 | 13.9 | 1.819 | 29.36 | STOP ESTRUTURAL SURF |
| SKYAIUSDT | 22/12/2026, 04:06:32 | 0.07823 | 0.0774926418 | 10x | 46.75 | A | 0.07734 | 22/12/2026, 04:07:01 | 0 | 0 | -55.10 | STOP LOSS |
| SKYAIUSDT | 22/12/2026, 04:06:32 | 0.07823 | 0.0774926418 | 10x | 46.75 | B | 0.07725 | 22/12/2026, 04:08:00 | 0 | 1.253 | -60.03 | STOP LOSS |
| SKYAIUSDT | 22/12/2026, 04:06:32 | 0.07823 | 0.0774926418 | 10x | 46.75 | C | 0.07725 | 22/12/2026, 04:08:00 | 0 | 1.253 | -60.03 | STOP LOSS |
| USELESSUSDT | 20/12/2026, 06:06:58 | 0.11682 | 0.11420189 | 10x | 49.05 | A | 0.11696 | 20/12/2026, 07:51:24 | 1.447 | 0.265 | -0.62 | STOP 0x0 / ESCADA |
| USELESSUSDT | 20/12/2026, 06:06:58 | 0.11682 | 0.11420189 | 10x | 49.05 | B | 0.1169953615 | 20/12/2026, 06:45:00 | 1.284 | 0.505 | 0.00 | STOP 0x0 / ESCADA |
| USELESSUSDT | 20/12/2026, 06:06:58 | 0.11682 | 0.11420189 | 10x | 49.05 | C | 0.13391 | 20/12/2026, 18:06:00 | 17.429 | 0.625 | 196.56 * | OPEN_MARK |
| RIVERUSDT | 22/12/2026, 09:20:59 | 1.022 | 1.0148603188 | 12x | 44.51 | A | 1.0179 | 22/12/2026, 10:21:50 | 1.644 | 0 | -2.10 | STOP 0x0 / ESCADA |
| RIVERUSDT | 22/12/2026, 09:20:59 | 1.022 | 1.0148603188 | 12x | 44.51 | B | 1.0189014675 | 22/12/2026, 10:22:00 | 2.084 | 0.303 | 0.00 | STOP 0x0 / ESCADA |
| RIVERUSDT | 22/12/2026, 09:20:59 | 1.022 | 1.0148603188 | 12x | 44.51 | C | 1.0189014675 | 22/12/2026, 10:22:00 | 2.084 | 0.303 | 0.00 | STOP 0x0 / ESCADA |
| POWERUSDT | 22/12/2026, 07:02:03 | 0.14603 | 0.1448525146 | 11x | 44.82 | A | 0.1448525146 | 22/12/2026, 07:07:25 | 0 | 0 | -44.82 | STOP LOSS |
| POWERUSDT | 22/12/2026, 07:02:03 | 0.14603 | 0.1448525146 | 11x | 44.82 | B | 0.1448525146 | 22/12/2026, 07:07:00 | 0.801 | 0.806 | -44.82 | STOP LOSS |
| POWERUSDT | 22/12/2026, 07:02:03 | 0.14603 | 0.1448525146 | 11x | 44.82 | C | 0.1448525146 | 22/12/2026, 07:07:00 | 0.801 | 0.806 | -44.82 | STOP LOSS |
| BMTUSDT | 22/12/2026, 07:05:10 | 0.01769 | 0.0171073192 | 3x | 44.81 | A | 0.01837 | 22/12/2026, 09:04:00 | 11.588 | 1.752 | 78.96 | STOP ESTRUTURAL SURF |
| BMTUSDT | 22/12/2026, 07:05:10 | 0.01769 | 0.0171073192 | 3x | 44.81 | B | 0.01841079 | 22/12/2026, 09:04:00 | 12.945 | 1.752 | 80.46 | STOP ESTRUTURAL SURF |
| BMTUSDT | 22/12/2026, 07:05:10 | 0.01769 | 0.0171073192 | 3x | 44.81 | C | 0.0173863759 | 22/12/2026, 09:16:00 | 12.945 | 1.752 | 30.04 | STOP ESTRUTURAL SURF |
| INITUSDT | 22/12/2026, 11:16:55 | 0.18687 | 0.18044246 | 3x | 44.49 | A | 0.1871505154 | 22/12/2026, 11:49:03 | 4.442 | 0.829 | 0.00 | STOP 0x0 / ESCADA |
| INITUSDT | 22/12/2026, 11:16:55 | 0.18687 | 0.18044246 | 3x | 44.49 | B | 0.1871505154 | 22/12/2026, 11:49:00 | 5.902 | 0.829 | 0.00 | STOP 0x0 / ESCADA |
| INITUSDT | 22/12/2026, 11:16:55 | 0.18687 | 0.18044246 | 3x | 44.49 | C | 0.20323 | 22/12/2026, 12:08:00 | 9.108 | 1.536 | 98.10 * | OPEN_MARK |
| FIGHTUSDT | 22/12/2026, 12:01:00 | 0.030265 | 0.0300103762 | 11x | 44.5 | A | 0.029909 | 22/12/2026, 12:02:41 | 0 | 0 | -59.53 | STOP LOSS |
| FIGHTUSDT | 22/12/2026, 12:01:00 | 0.030265 | 0.0300103762 | 11x | 44.5 | B | 0.0300103762 | 22/12/2026, 12:03:00 | 0 | 0.841 | -44.50 | STOP LOSS |
| FIGHTUSDT | 22/12/2026, 12:01:00 | 0.030265 | 0.0300103762 | 11x | 44.5 | C | 0.0300103762 | 22/12/2026, 12:03:00 | 0 | 0.841 | -44.50 | STOP LOSS |

## Sequência da primeira SKYAI

REF2 revisa o alvo. SURF_REF registra a passagem por uma referência. Somente LIQ1 e LIQ2 realizam quantidade.

| Caso | Hora | Evento | Preço | Stop após evento |
|---|---|---|---|---|
| B | 21/12/2026, 22:52:00 | BE | 0.05594336 | 0.0553629822 |
| B | 21/12/2026, 22:54:00 | LIQ1 | 0.05865208 | 0.0542666163 |
| B | 21/12/2026, 23:12:00 | LIQ2 | 0.061997626 | 0.0542666163 |
| B | 21/12/2026, 23:37:00 | SURF_REF | 0.06611488 | 0.0542666163 |
| B | 22/12/2026, 00:00:00 | TRAIL_15m | 0.05967015 | 0.05967015 |
| B | 22/12/2026, 00:45:00 | TRAIL_15m | 0.064717625 | 0.064717625 |
| B | 22/12/2026, 03:00:00 | TRAIL_15m | 0.069195385 | 0.069195385 |
| B | 22/12/2026, 04:30:00 | TRAIL_15m | 0.075232365 | 0.075232365 |
| B | 22/12/2026, 06:15:00 | TRAIL_15m | 0.085507225 | 0.085507225 |
| B | 22/12/2026, 06:31:00 | STOP ESTRUTURAL SURF | 0.085507225 | 0.085507225 |
| C | 21/12/2026, 22:53:00 | BE | 0.0572148 | 0.0553629822 |
| C | 21/12/2026, 22:54:00 | LIQ1 | 0.05865208 | 0.0553629822 |
| C | 21/12/2026, 22:54:00 | REF2 | 0.05933 | mantido |
| C | 21/12/2026, 22:56:00 | LIQ2 | 0.05933 | 0.0553629822 |
| C | 21/12/2026, 23:05:00 | STOP ESTRUTURAL SURF | 0.0553629822 | 0.0553629822 |
| D | 21/12/2026, 22:54:00 | LIQ1 | 0.05865208 | 0.0542666163 |
| D | 21/12/2026, 22:54:00 | REF2 | 0.05933 | mantido |
| D | 21/12/2026, 22:56:00 | LIQ2 | 0.05933 | 0.0542666163 |
| D | 21/12/2026, 23:37:00 | SURF_REF | 0.06611488 | 0.0542666163 |
| D | 22/12/2026, 12:08:00 | OPEN_MARK | 0.11234 | 0.0542666163 |

## Validação temporal

Dos 48 registros elegíveis desde o corte da coorte, 9 positivos. Nenhum contém o novo contexto. Três janelas com 22, 31 e 39 exemplos de treino e 8 testes cada. Só entram em treino posições fechadas antes do início do teste. Entre 24 casos fora da amostra, 20 perdas, líquido de −US$ 703,37, custos registrados de US$ 86,57 e drawdown de US$ 788,44 em sequência de fechamentos. O classificador acertou 75% no corte de 0,52, abaixo de prever perda em todos os casos (83,3%). Nenhum caso selecionado em 0,58. Sem estimativa de retorno do modelo ou validação da nova condução.

## Reprodução local

Usar uma exportação privada de paper_execution_ledger/positions congelada na coleta. Não versionar o Ledger nem tokens. Os arquivos de mercado ficam fora da árvore de trabalho. A disponibilidade retrospectiva da API pode mudar. O coletor reutiliza arquivos já existentes, portanto use uma pasta por captura. Os comandos de replay imprimem todos os eventos.

```sh
git worktree add --detach /tmp/eq-base 17e43488b9efd9a43bb6c42cd5fbda4d4ec2e0a3
node --test tests/*.test.*
node tools/capture-fractal.cjs /tmp/positions /tmp/data
node tools/replay-fractal.cjs /tmp/positions /tmp/data /tmp/eq-base 35
node tools/replay-fractal.cjs /tmp/positions /tmp/data /tmp/eq-base 0
node tools/audit-paper-root.cjs /tmp/data /tmp/positions
node tools/walk-paper.cjs /tmp/positions 1797743780815 1797952080000
```
