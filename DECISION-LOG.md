# Decision log — Lumina Smart Storage (untangle-codebase)

Linha de base: 4 arquivos originais do Vini, sem Git. App local/offline de estoque (WMS):
dashboard, estoque, conferência, movimentação, auditoria EAN, clientes, operadores,
solicitações, estatísticas, backup. Dados em localStorage (9 chaves `lumina_*`).
Única chamada externa: Open Food Facts (nome do produto por EAN, opcional).
Câmera via getUserMedia + decodificador EAN próprio offline (EAN-13/8, UPC-A).
Nenhum código suspeito encontrado; `esc()` escapa HTML nas renderizações.

## Ligações escondidas
- `script.js` é um monolito de ~660 linhas densas: Store, domínio (FEFO, endereçamento),
  render de 10 telas, modais, scanner e backup mudam juntos no mesmo arquivo.
- CSS cresceu por camadas de patch ("v2.5", "compatibilidade", "refinements") com
  seletores repetidos em media queries — mudar um breakpoint exige caçar os outros.
- HTML, CSS e JS compartilham nomes de classe sem contrato; renomear quebra em silêncio.
- Chaves de localStorage e `DATA_VERSION` acoplam backup/restauração ao formato interno.

## Ligações desnecessárias
- Renderização mistura regra de negócio e template string na mesma função.
- Scanner depende de globais do app (`applyScannedCode` etc.) em vez de callback isolado.
- Fontes DM Sans/Manrope citadas no CSS mas nunca carregadas (fallback silencioso).

## Excedente
- CSS morto: `.auth-gate/.auth-card/.sync-conflict` (autenticação removida), `.scan-shortcut`
  parcial, regras duplicadas de `.batch-line`, `.modal-foot`, `.ean-entry`.
- Eyebrows/rótulos pequenos (`.nav-label`, `SMART STORAGE`) — poluição visual.

## Casos especiais
- `alert()` para erro de salvamento; exceções de câmera tratadas caso a caso.
- Endereço legado (texto livre) coexistindo com endereçamento estruturado rua/prédio/nível/vão.
- Produto desconhecido por EAN abre fluxo próprio; Open Food Facts pode falhar offline.

## Decisão desta rodada
Não reescrever o monolito (risco > ganho sem testes do Vini): manter comportamento,
isolar o novo numa camada de aprimoramento (tema/motion/arte) em IIFE própria no fim
do `script.js`, remover eyebrows e CSS morto evidente, e deixar a divisão por domínio
(Store/domínio/telas/scanner) como próximo passo com testes de caracterização.

## Rodada visual v4 (2026-12-13, aprovada pelo Vini)
Hierarquia no dashboard (unidades em estoque como número gigante, demais métricas
menores), cor só com significado (verde ok, âmbar vencendo, vermelho
avaria/vencido/ruptura; resto neutro), tabelas compactas no desktop e alvos
grandes no celular, scanner em tela cheia com mira grande e resultado gigante
(código, produto, endereço), tipografia tabular, menos card (sem sombra/borda
excessiva), estados vazios com ilustração de barras e botão de ação direto.
Mantidos: fundo generativo seed 20261213, dark mode e todo o comportamento.
