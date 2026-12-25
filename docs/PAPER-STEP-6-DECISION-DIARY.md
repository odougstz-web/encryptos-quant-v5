# PAPER 5.6.57 — etapa 6, diário causal compacto

Somente observação. Não altera universo, ranking, entrada, saída, risco, ML ou conta. Registra mudanças de estado da triagem e decisão final do worker, incluindo a abertura apenas quando confirmada pelo Ledger. Guarda códigos compactos dos experimentos E3 e lote mínimo, não recibos históricos integrais.

- Ring de 4096 eventos, checkpoint e linhas escritos na mesma atualização atômica; reenvio da mesma atualização sem duplicação após resposta incerta.
- Deduplicação por ativo e lado, TTL 12h, até 160 estados, 512 pendências e 64 itens por lote. Limites e perdas explícitos no status; capacidade não é promessa de um dia inteiro.
- Sem varredura da raiz Firebase; leitura inicial somente do checkpoint. Para recuperar a sequência N, leia a linha no slot `(N-1)%4096` com quatro dígitos e confira seu campo seq. Consulte firstSeq/lastSeq para detectar sobrescrita.
- A coleta não bloqueia as decisões. Handoff limitado; não substitui o Ledger nem inventa preenchimentos. Sem backfill retroativo.
- Validar o recibo real do checkpoint e status do Desk/Telegram após rotação natural, sem trocar o plano de posições abertas.
