# Clube do livro

Webapp para o clube escolher o próximo livro. Cada pessoa vota no seu top 3 (3, 2 e 1 pontos). A página mostra quem já votou e quem falta. Os pontos e as cédulas só saem do servidor quando a última pessoa votar.

Roda de graça no Cloudflare Workers. Os votos ficam num Durable Object (SQLite), incluído no plano gratuito.

## Como funciona

- Na primeira vez que alguém abre o site, aparece a tela para cadastrar os participantes e o livro que cada um sugeriu. Quem cadastra recebe um **código do organizador**. Guarde esse código, porque ele não aparece de novo.
- Para votar, cada pessoa escolhe o próprio nome, monta o top 3 e cria um PIN de 4 a 8 números. Com o mesmo PIN, ela pode trocar o voto enquanto a votação estiver aberta.
- Quando todos tiverem votado, a votação fecha. A estante mostra o vencedor, os pontos e as cédulas de todo mundo.
- Em **Organizar o clube**, com o código do organizador, dá para zerar os votos e abrir uma nova rodada, liberar o PIN de quem esqueceu e editar participantes e livros.
- Empate: vence quem tiver mais votos em 1º lugar. Se continuar empatado, vence quem tiver mais votos em 2º lugar.

## Publicar no Cloudflare (gratuito)

1. Crie uma conta em https://dash.cloudflare.com (não pede cartão).
2. No menu, vá em **Compute (Workers) → Workers & Pages → Create → Import a repository**.
3. Conecte sua conta do GitHub e escolha este repositório.
4. Deixe as configurações como estão (o deploy usa `npx wrangler deploy`) e clique em **Deploy**.
5. O endereço fica parecido com `https://clube-do-livro.<seu-usuario>.workers.dev`. Mande para os amigos.

A cada `git push` na branch principal, o Cloudflare publica a nova versão sozinho. Os votos não se perdem.

## Rodar no computador

```bash
npm install
npm run dev
```

Abre em http://localhost:8787.

## Instalar como app

No celular, abra o link e use **Adicionar à tela de início** (Safari) ou **Instalar app** (Chrome).
