# LeilãoApp (PWA — Android & iOS)

Aplicativo web progressivo (PWA) de **Leilão ao Vivo**, desenvolvido para funcionar como aplicativo nativo tanto em celulares **Android** quanto **iOS**, inclusive offline.

## Funcionalidades

1. **Cadastro do Leiloeiro**: cadastro simples apenas com o nome do leiloeiro (editável a qualquer momento).
2. **Cadastro de Participantes**: adicione todas as pessoas que vão participar do leilão.
3. **Saldo Inicial por Pessoa**: valor padrão configurável (ex.: **R$ 2.000,00**) com opção de personalizar por participante.
4. **Itens e Lance Mínimo**: cadastre os brindes com ícone, nome, observação e lance mínimo.
5. **Débito por Lance**: durante o pregão, você pode ativar o débito automático a cada lance **ou** debitar/estornar manualmente qualquer lance na lista ao vivo.
6. **Arremate do Maior Lance**: quem der o maior lance leva o brinde e tem o valor debitado do saldo (evitando cobrança duplicada caso o lance vencedor já tenha sido debitado).
7. **Aquisição de Mais Valores (Recarga)**: adicione mais saldo a qualquer jogador a qualquer momento (com atalhos rápidos +R$ 200, +R$ 500, +R$ 1.000, +R$ 2.000 ou valor personalizado) e acompanhe o extrato completo.

## Como executar localmente

```bash
npm start
```

O servidor iniciará em `http://localhost:4173` e também exibirá o endereço da sua rede local (`http://<seu-ip>:4173`) para abrir direto no celular na mesma rede Wi-Fi.

### Rodar testes automatizados

```bash
npm test
```

## Como instalar como App (PWA)

> **Importante:** Para instalar como PWA em produção, hospede a pasta `public/` em HTTPS (ex.: Vercel, Netlify, Cloudflare Pages ou GitHub Pages).

- **Android (Chrome / Edge):** abra o site e toque no botão **Instalar** no topo do app (ou no menu `⋮` → *Instalar aplicativo*).
- **iOS (Safari no iPhone / iPad):** abra o site no Safari, toque em **Compartilhar** (`↑`) e depois em **Adicionar à Tela de Início**.
