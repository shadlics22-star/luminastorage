# Lumina – Smart Storage

WMS local e offline para controle de estoque, com leitura de código de barras (EAN-13, EAN-8 e UPC-A) pela câmera do aparelho.

## O que tem

- Dashboard, estoque, conferência e movimentação
- Auditoria por EAN, clientes, operadores e solicitações
- Estatísticas e backup dos dados
- Dados salvos no próprio navegador (`localStorage`) — sem servidor
- Modo claro e escuro, atalhos de teclado (`/` busca, `Alt+D` tema)

## Como usar

Abra a página publicada no GitHub Pages ou o `index.html` localmente em um navegador moderno. Para bipar com a câmera, permita o acesso à câmera quando o navegador pedir (em celular, a página precisa estar em HTTPS — o GitHub Pages já fornece).

O nome do produto pode ser buscado opcionalmente no Open Food Facts quando houver internet; todo o resto funciona offline.

## Desenvolvimento

Não há etapa de build: são arquivos estáticos (`index.html`, `styles.css`, `script.js` e `barcode-decoder.js`). Para rodar localmente com a câmera funcionando, sirva a pasta por HTTP em `localhost` — por exemplo, `python3 -m http.server 8000` — e abra `http://localhost:8000` no navegador. Abrir o `index.html` direto do disco (`file://`) pode bloquear o acesso à câmera, porque ela exige contexto seguro (HTTPS ou `localhost`).
