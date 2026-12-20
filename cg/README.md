# CoinGlass visual

Inativo por padrão. Nenhum login CoinGlass é usado. A integração não toca no Paper, não chama eventos do motor e não publica artefatos de mercado. É uma amostra de ordens abertas e de níveis estimados em ±2%. Não representa o livro completo. Cada marca corresponde a uma coleta e a um preço. Não se presume que a ordem permaneceu aberta entre coletas. O brilho usa o maior valor visível da camada. USD para ordens, força sem unidade monetária para liquidações.

O leitor usa apenas a interface visível em inglês e confere o cartão de cada ordem. Até 12 candidatas próximas por ativo, dentre até 100 linhas. Ordens ambíguas são descartadas. Os valores abreviados são aproximados. A coleta usa milissegundos UTC. A hora exibida pela fonte é preservada como texto. Ausência explícita em ±2% difere de falha. Dados vencidos há 15 minutos saem do gráfico.

## Ativação

1. Execute node --test cg/*.test.mjs. Confirme autorização da fonte antes de ativar leitura recorrente. A sessão do site não concede essa licença. Não guarde cookies ou senhas da CoinGlass.
2. Use uma instância RTDB dedicada e sem dados públicos. Nunca substitua as regras da base do Paper. Crie duas contas Firebase Email/Password exclusivas. Em rules.json troque READER_UID e WRITER_UID pelos UIDs reais e publique apenas nessa instância. Confira leitura anônima negada e escrita negada ao leitor.
3. Configure CG_DB_URL e CG_WEB_KEY em Variables e CG_WRITER_EMAIL e CG_WRITER_PASSWORD em Secrets do Actions. Em config.mjs apenas a URL e a chave Web pública do projeto dedicado. Sem ambas o painel fica oculto. Proteja as contas pelas regras de acesso.
4. Só com autorização defina CG_SOURCE_AUTHORIZED=yes e execute CoinGlass visual na branch padrão sem publish. Confira ambos os contratos. Rode com publish após validar. A escrita condicional por ETag substitui /cg_v1/latest com no máximo 12 coletas. Falha de ordens em um dos contratos cancela a gravação. Níveis ausentes não são convertidos em zero.
5. Confira o retorno no Firebase, horários, ativo e escala no Chart e a lista no Desk com a conta de leitura. Confira custo e cota antes de habilitar CG_LIVE=yes. Agenda de 10 minutos sujeita a atrasos. Remova CG_LIVE para interromper o agendamento e cancele execuções pendentes. Sem autorização, mantenha ambas as variáveis de ativação ausentes.
