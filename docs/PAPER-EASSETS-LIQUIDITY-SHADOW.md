# Paper: contexto eAssets observado em paralelo
Referências históricas: Super Painel em 448302c, em especial o Top 10 → Top 5,
a virada de EXP/BTC e a memória de acumulação. O motor de gráfico daquela época
também usava a queda do Range calculado depois de uma compressão. A série
completa de EMA Trend e Range Level do Timeline não foi encontrada no diário
daquelas operações; as regras abaixo são hipóteses explícitas, não um rollback.

O observador usa os campos nativos da captura padronizada mais recente e da
observação de minuto anterior no mesmo processo. Não é uma exportação histórica
do Timeline. Não infere R5 em 5m a partir de 1m nem preenche falta de dado com
R0, RSI 50 ou EMA neutra. Uma queda recente de R4/R5 para R0–R2 não confirma
direção. EMA Trend indica viés/virada; OI em alta indica participação; LSR,
EXP/BTC e trades/min apenas descrevem contexto compatível com a tese. Nada
identifica baleias, carteiras ou certeza de liquidação.

- E1: queda de Range nativo pode ser candidata a liberação. A prova de caixa
  ainda é o recibo corrente de vela USD-M fechada para o mesmo ativo, lado e TF.
- E2: um reteste estrutural pode ser observado sem mudança de Range.
- E3: a mesma leitura de mudança de Range só é associada a E3 quando já há
  recibo da segunda caixa. Não reinventa a primeira perna ou a base anterior.
- Corredor: mostra 0R quando medido e sem espaço; desconhecido quando falta
  prova de parede contemporânea do mesmo contrato.

O resultado aparece na auditoria Cloud/Central IA e no dossiê como
`SHADOW_ONLY`, inclusive junto a bloqueio de dados. Não altera ranking, setup,
vetos, score, modelos, 0x0, parciais, ordens ou regras de execução. Não há
consulta externa, gravação adicional, fallback de bolsa nem nova recorrência.
Sem novo snapshot após reinício, não existe histórico comparável no processo.

Para comparar antes de promover: registrar observações por símbolo/TF/vela em
Paper, revisar vencedoras e stops do mesmo turno e mesma configuração, e
comparar excursão adversa, stop e resultado líquido com a regra atual.
