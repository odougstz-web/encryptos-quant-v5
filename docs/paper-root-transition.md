# Raiz, retomada e ciclo da onda — refinamento PAPER
Mantém o motor histórico v1.4, seleção e parâmetros originais. Atua somente
sobre a decisão de entrada que usa um rompimento como prova, ou um watcher
real de stop. Não adiciona uma segunda estratégia, um mínimo global de fase,
uma obrigação de LSR cair, nem espera que todos os TFs mudem de cor.

- **Pullback:** um candidato E2 que tenta virar E3 com resistência atual
  intacta não reutiliza LTB antiga de outro momento. A prova antiga é
  retirada antes da própria avaliação histórica. LTB fresca, spring
  confirmado ou nova base defendida podem autorizar a rota original.
  Um E2 validado pela sua própria lógica permanece elegível.
- **Perda micro:** base de 5m ainda defendida não é automaticamente uma
  perda da onda por uma LTA de 1m. Preserva a prova independente de spring
  que fechou acima de sua máxima e não perdeu o fundo, ou a nova base
  pós-stop efetivamente confirmada pelo watcher. A perda recente em 5m
  continua relevante.
- **Pós-stop:** recuperar o stop anterior arma o sweep; congela a máxima
  da vela de recuperação. Um fechamento posterior acima dessa máxima
  com fluxo comprador e fundo defendido pode confirmar. O sinal não
  renova a validade indefinidamente a cada vela verde. Se a LTB ativa
  de 1m continua acima do preço e do fechamento, aguarda estrutura.
  A rota independente de nova base continua funcionando; o sizing
  estrutural original revalida o teto de stop no novo preço.
- **Estágio da onda:** `waveLifecycle` registra o estado observacional
  (range, ignição, aceitação, expansão, pullback, falha ou retomada armada).
  Inclui cobertura por TF, EMA Trend observado, OI nativo de 5m e LSR Trend.
  OI crescente e LSR descendente são contexto compatível com squeeze,
  não prova de intenção ou de liquidações efetivas. Campo `CONTEXT_ONLY`;
  não é um score ou filtro independente e indisponível não vira zero.
- Recibos conservam a decisão histórica, prova removida/reavaliada e motivo
  de espera. Nenhuma alteração em posição aberta, risco, limite, LSR,
  stops individuais, ranking ou destino de execução.

Validação: casos controlados exercitam o runtime histórico real, os dois
caminhos pós-stop e as provas de estrutura. Fixtures adicionais são OHLC
normalizados sem identificadores, horários reais ou valores financeiros.
A reconstrução histórica de decisão usa apenas velas finais conhecidas até
o instante e marca efetiva de entrada; não reproduz ticks ausentes ou o
export eAssets completo. Confirmar prospectivamente em PAPER.
