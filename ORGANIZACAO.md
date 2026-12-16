# Organização dos arquivos

O projeto é publicado como site estático e as seis páginas principais carregam seus próprios módulos em ordem explícita.

- index.html, mobile.html, chart.html, desk.html, backtest.html e signals-db.html: entradas das telas e ordem de carregamento.
- css/site-premium.css: tokens globais, superfícies, foco acessível e identidade visual compartilhada.
- css/theme-carbon.css e css/layout-mobile-pc.css: primitivas semânticas e helpers responsivos compartilhados.
- css/: tema, layout e estilos específicos das telas.
- js/core/: persistência, ingestão e sincronização com a nuvem.
- js/market/: indicadores, liquidez e dados de mercado.
- js/strategy/: regras, risco, backtest e condução de saída.
- js/ml/: vetores, comparação de padrões e componentes de aprendizado.
- js/ui/: renderização e eventos das telas.
- cloud-worker/: autenticação, exportação do painel, sessões, ML e coleta de timeline.

## Auditoria de dependências

- O Backtest ativo usa uma única família de módulos: backtest-format, backtest-data, backtest-scanner, backtest-market, backtest-runner, backtest-results-1/2, backtest-audit, backtest-cloud, backtest-events e backtest-app, junto do motor backtest-engine.
- A família antiga backtest-legacy-* e seu bootstrap backtest-legacy-app.js não eram referenciados por nenhuma página atual nem pelo carregador de módulos do Backtest. Seus 13 arquivos foram removidos em conjunto; os identificadores e a sequência de scripts da aplicação ativa foram preservados.
- O carregador opcional do treinador Supabase agora aponta para js/ml/supabase-wyckoff-trainer.js, o caminho que existe e que as páginas já carregam.
- As folhas css/backtest.css (vazia, apenas comentário) e css/backtest-legacy.css (sem consumidores nas páginas) foram removidas; o Backtest usa diretamente o tema e os helpers compartilhados.
- O script avulso sync.js foi removido: ele executava git add ., criava commits e fazia push direto para main, além de apagar a si próprio. Não era parte do runtime do site.
- A entrada ESM app.js e seu grafo modular-app.js foram mantidos como uma arquitetura separada; não foram confundidos com o carregamento clássico das seis páginas.
- Módulos independentes que expõem APIs globais e podem ser consumidos por integrações externas ou ferramentas de operação foram mantidos quando a ausência de referência nas páginas, isoladamente, não era prova suficiente de que eram descartáveis. Os workers também permanecem independentes.

A validação automatizada verifica caminhos locais de scripts e folhas de estilo, duplicação de referências por página, a ordem da família ativa do Backtest, ausência da família legada e o caminho dinâmico do treinador. Não altera motores, regras de estratégia, dados persistidos nem contratos de execução.
