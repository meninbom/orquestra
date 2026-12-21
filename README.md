# Orquestra

Um quadro branco para desenhar e apresentar ideias. Nasceu porque eu queria explicar orquestração de agentes de IA com diagramas que se animam passo a passo, e acabou virando um editor completo. É um app web feito primeiro para o celular, que também funciona no computador e pode ser instalado como app (PWA). Não tem backend nem chave de API: tudo fica salvo no próprio navegador.

![Biblioteca de projetos](design/windows-projects.png)

## O que dá para fazer

- Desenhar num canvas livre com retângulos, elipses, setas, notas, texto, traço livre, molduras e cartões de "agente".
- Ligar elementos com conectores que acompanham quando você move ou redimensiona.
- Dividir o projeto em seções, cada uma com seu próprio canvas.
- Animar a entrada de cada elemento e o fluxo das setas, e apresentar em etapas (setas ou espaço para avançar).
- Colocar imagens, vídeos, áudio, PDFs, links e vídeos do YouTube no quadro.
- Alinhar, agrupar, travar e organizar por camadas; salvar estilos reutilizáveis e modelos de seção.
- Guardar versões do projeto e voltar a uma delas.
- Exportar a seção em PNG ou SVG, o quadro inteiro em PDF, e fazer backup da biblioteca em JSON.

O salvamento é automático e fica no navegador (localStorage para os projetos e IndexedDB para mídias e versões). O app pede ao navegador armazenamento persistente para que os dados não sejam apagados por falta de espaço; para levar um quadro a outro aparelho, use o backup em JSON.

## Identidade visual

A interface segue a Norte v2: Inter no texto, JetBrains Mono nos números, laranja `#FF5500` como único destaque, grafite `#0B0B0D` para contraste e cartões brancos sobre `#F6F6F7` com linhas de 1 px. O tema claro é o padrão e o escuro usa o mesmo grafite. As cores dos elementos do quadro e as fontes do canvas (Caveat e DM Sans) não mudaram. Os tokens ficam no início de `src/style.css` e o acabamento dos componentes em `src/norte.css`, carregado por último.

## No celular

A interface segue o jeito de usar do tldraw no celular:

- Barra de ferramentas embaixo, ao alcance do polegar, com as ferramentas menos usadas no botão "mais".
- Um dedo usa a ferramenta atual; dois dedos fazem pinça para dar zoom e arrastam para mover o canvas.
- Toque duplo edita um elemento ou cria um texto, como o duplo clique.
- O painel de seções e estilo abre como uma folha que sobe da parte de baixo da tela.
- Na apresentação, deslizar para os lados avança ou volta as etapas.

Para instalar, abra o site no celular e use "Adicionar à tela de início". Depois do primeiro acesso ele abre mesmo sem internet.

## Tela do público

Em "Apresentar", o botão "Abrir tela do público" abre uma segunda janela do navegador que acompanha a apresentação (arraste para o projetor e coloque em tela cheia). A sincronização é feita pelo próprio navegador, então as duas janelas precisam estar no mesmo navegador e no mesmo computador.

![Mídia no quadro](design/windows-media-board.png)

## Stack

React 19, TypeScript e Vite, com um editor SVG próprio. PDF.js para os PDFs e Lucide para os ícones. Os testes usam o `node --test`.

O SDK do tldraw não foi adotado: o editor próprio já tem animação por etapas, seções e modo apresentador, que o tldraw não traz, e o SDK exige uma chave de licença paga para uso em produção (sem ela ele para de renderizar). Do tldraw veio só o padrão de interação no celular.

## Rodando localmente

```bash
npm install
npm run dev        # abre em http://localhost:5173 (também acessível pelo celular na mesma rede)
npm test
npm run build      # gera o site estático em dist/
npm run preview    # serve o build para testar o PWA
```

## Publicando

`npm run build` gera um site estático em `dist/`, que pode ir para qualquer hospedagem de arquivos (Cloudflare Pages, Vercel, Netlify, GitHub Pages). Publique na raiz do domínio, porque as fontes são carregadas de `/fonts/`. O service worker só é ativado em HTTPS.

## App de Windows (legado)

A versão Electron continua no repositório e é o único lugar onde funcionam o "Criar com IA" (que usa o Codex instalado no computador) e o console do apresentador em janela separada. No navegador esses recursos ficam escondidos.

```bash
npm run desktop    # compila e abre o app Electron
npm run dist:win   # gera o instalador Windows x64
```

## Mais documentação

Atalhos, detalhes de cada recurso e o roteiro de testes estão em [docs/MANUAL.md](docs/MANUAL.md). As fontes Caveat, DM Sans, Inter e JetBrains Mono são servidas localmente e as licenças delas estão em `public/fonts/`.
