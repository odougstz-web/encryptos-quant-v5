<!-- coderabbit-ai-generated:v1 -->

# Organização dos arquivos

O projeto continua estático e não precisa de uma etapa de compilação.

- `index.html`, `chart.html` e `backtest.html`: estrutura das telas e ordem de carregamento.
- `css/`: tema, layout e estilos específicos das telas.
- `js/core/`: persistência, ingestão e sincronização com a nuvem.
- `js/market/`: indicadores, liquidez e dados de mercado.
- `js/strategy/`: regras, risco, backtest e condução de saída.
- `js/ml/`: vetores, comparação de padrões e componentes de aprendizado.
- `js/ui/`: renderização e eventos das telas.
- `cloud-worker/`: autenticação, exportação do painel, sessões, ML e coleta de timeline.

Os módulos de indicadores, saída, vetores e comparação devem ser carregados antes dos componentes que os utilizam. Os vetores mantêm as variantes já usadas pelos modelos e históricos existentes. A autenticação do coletor utiliza o fluxo da v4.9 escolhido para esta organização; a exportação preserva a implementação de 500+ moedas do coletor v5.

Alguns módulos legados continuam maiores que 300 linhas. `backtest.html` conserva as duas estruturas já existentes para evitar excluir funcionalidades durante a separação.
