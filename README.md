# Clube do livro

Webapp para o clube escolher o próximo livro. Cada pessoa vota no seu top 3 (3, 2 e 1 pontos). A página mostra quem já votou e quem falta. Os pontos e as cédulas só saem do banco quando a última pessoa votar.

- **Página:** GitHub Pages, gratuito, na raiz do repositório
- **Votos:** Supabase, plano gratuito. As tabelas `clube_*` ficam fechadas e a página só usa as funções `clube_*`, então dá para usar um projeto que você já tem.

## Como funciona

- Na primeira vez que alguém abre o site, aparece a tela para cadastrar os participantes e o livro que cada um sugeriu. Quem cadastra recebe um **código do organizador**. Guarde esse código, porque ele não aparece de novo.
- Para votar, cada pessoa escolhe o próprio nome, monta o top 3 e cria um PIN de 4 a 8 números. Com o mesmo PIN, ela pode trocar o voto enquanto a votação estiver aberta.
- Quando todos tiverem votado, a votação fecha. A estante mostra o vencedor, os pontos e as cédulas de todo mundo.
- Em **Organizar o clube**, com o código do organizador, dá para zerar os votos e abrir uma nova rodada, liberar o PIN de quem esqueceu e editar participantes e livros.
- Empate: vence quem tiver mais votos em 1º lugar. Se continuar empatado, vence quem tiver mais votos em 2º lugar.

## Configurar

### 1. Supabase

1. Abra o projeto e vá em **SQL Editor → New query**.
2. Cole todo o conteúdo de `schema.sql` e clique em **Run**.
3. Em **Project Settings → API Keys** (ou **API**), copie a **Project URL** e a chave **anon** ou **publishable**. Nunca use a `service_role` ou a secreta.

### 2. Configuração

Edite o bloco `CLUBE_CONFIG` no `index.html` com a URL e a chave do passo anterior. Essa chave é pública por natureza: o banco só aceita as funções da votação.

### 3. GitHub Pages

No repositório, vá em **Settings → Pages**. Em *Build and deployment*, escolha **Deploy from a branch**, branch `main`, pasta `/ (root)`, e clique em **Save**. Em um ou dois minutos o site fica em `https://<seu-usuario>.github.io/clube-do-livro/`.

## Observações

- No plano gratuito, um projeto do Supabase sem nenhum acesso por 7 dias é pausado. Se isso acontecer, reative o projeto no painel. Os dados continuam lá.
- Para testar localmente, sirva a pasta do projeto com qualquer servidor estático, por exemplo `npx serve .`.

## Instalar como app

No celular, abra o link e use **Adicionar à tela de início** (Safari) ou **Instalar app** (Chrome).
