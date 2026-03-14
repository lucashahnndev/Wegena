# Wegena

Wegena e um motor visual de composicao por particulas. Em vez de tratar particulas como efeito secundario, ele usa pontos, densidade, profundidade e movimento como materia-prima para construir a tela.

O projeto junta quatro camadas:

- um engine visual em `engine.js`
- uma camada de controles de canvas em `controls.js`
- uma interface web em `index.html`, `ui.js` e `style.css`
- uma API FastAPI para sessao, presets e controle do motor
- um supervisor que versiona scripts temporarios e valida cada iteracao

O diferencial principal nao e a IA. O diferencial e usar particulas como linguagem nativa de composicao visual. A camada de IA existe como uma forma de operar o motor mais rapidamente, mas o centro do sistema e o runtime de particulas.

## Estado atual do projeto

Hoje o projeto funciona melhor como:

- motor experimental para composicao visual baseada em particulas
- base para pesquisa de interfaces nao tradicionais
- runtime para cenas, atmosferas, volumes e HUDs construidos como campo visual

## Ideia central

No Wegena, a tela nao precisa nascer de blocos, paines e componentes retangulares. Ela pode nascer de:

- densidade
- gradientes de particulas
- profundidade espacial
- materiais
- comportamento temporal
- organizacao em camadas

Isso faz com que interface, ambiente e motion deixem de ser coisas separadas e passem a ser parte do mesmo sistema de composicao.

O formato principal de cena nao e JSON declarativo. O formato principal e um arquivo JS que exporta uma funcao:

```js
module.exports = function(engine) {
  engine.setBackground({
    type: 'linear',
    angle: 180,
    stops: [
      { color: '#020205', pos: 0 },
      { color: '#0b1f3a', pos: 100 }
    ]
  });

  engine.setDensity(70000, false);
  engine.setParticleSize(1.2);
  engine.composeStarfield();
};
```

## Stack

- Python 3.12+
- FastAPI
- Uvicorn
- httpx
- Node.js
- Three.js via CDN
- OpenAI ou Gemini como camada opcional de geracao

## Estrutura do repositorio

```text
.
├── engine.js                # motor visual de particulas
├── controls.js              # controles reutilizaveis do viewport
├── ui.js                    # interacoes da interface e chamadas para a API
├── index.html               # shell da aplicacao
├── style.css                # interface
├── server_fastapi.py        # servidor e API canonicos
├── server.py                # servidor legado de referencia
├── scene_supervisor.py      # sessoes, versoes e validacao
├── validator.js             # valida scripts de cena
├── script_compiler.js       # compilador legado para scene json
├── presets/                 # presets e referencias reais
├── templates/               # template base de cena
├── examples/                # exemplos de script
├── temp_sessions/           # artefatos gerados em runtime
└── docs/                    # documentacao do repositorio
```

## Requisitos

Antes de rodar, tenha instalado:

- `python3`
- `node`
- `npm` ou ambiente Node equivalente

## Instalacao rapida

1. Clone o projeto.
2. Copie `.env.example` para `.env`.
3. Preencha `GEMINI_API_KEY` ou `OPENAI_API_KEY`.
4. Rode `./run.sh`.

Se preferir manualmente:

```bash
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
python3 server_fastapi.py
```

O app sobe por padrao em `http://localhost:8000`.

`server_fastapi.py` deve ser tratado como a entrada canonica atual. O `server.py` permanece apenas como referencia legada enquanto a consolidacao do repositorio continua.

## Configuracao de ambiente

Exemplo minimo:

```env
AI_PROVIDER=gemini

OPENAI_API_KEY=
OPENAI_MODEL=gpt-4o-mini
OPENAI_MODELS=gpt-4o-mini,gpt-4o

GEMINI_API_KEY=your_gemini_api_key_here
GEMINI_MODEL=gemini-2.5-flash
GEMINI_MODELS=gemini-2.5-flash,gemini-2.5-pro
```

Observacoes:

- o backend so aceita modelos listados em `OPENAI_MODELS` e `GEMINI_MODELS`
- `gemini-2.0-flash` nao deve mais ser usado neste projeto
- se o provider default for `gemini`, basta preencher `GEMINI_API_KEY`

## Como usar agora

1. Abra a aplicacao no navegador.
2. Crie uma nova conversa.
3. Digite um prompt descrevendo a composicao, cena ou alteracao visual.
4. O backend gera um `scene script`, valida e aplica no canvas.
5. Cada iteracao vira uma nova versao dentro de `temp_sessions/<sessionId>/scenes/`.

Exemplos de prompt:

- `crie uma cena espacial com aneis, poeira azul e um nucleo brilhante`
- `transforme isso em uma interface holografica verde com camadas foreground e background`
- `deixe a camera mais fechada, aumente densidade e use material crystal nas bordas`

## Endpoints principais

- `GET /api/ai/config`
- `GET /api/session/list`
- `GET /api/session/state?sessionId=<id>`
- `POST /api/session/init`
- `POST /api/session/preset`
- `POST /api/session/validate`
- `POST /api/session/metadata`
- `POST /api/ai/scene`

Exemplo de geracao:

```bash
curl -X POST http://localhost:8000/api/ai/scene \
  -H "Content-Type: application/json" \
  -d '{
    "sessionId": "sua-sessao",
    "prompt": "crie uma interface orbital com glow ciano e leitura clara",
    "provider": "gemini",
    "model": "gemini-2.5-flash"
  }'
```

## Como o sistema funciona

Resumo do pipeline:

1. A UI envia `prompt` e `sessionId` para `/api/ai/scene`.
2. O backend monta um prompt de sistema com `engine-api.md` e `scene-script.md`.
3. O provider retorna JSON com `script` e memoria resumida da iteracao.
4. O `SceneSupervisor` salva uma nova versao do script.
5. O `validator.js` executa o script em sandbox com um engine fake.
6. Se passar, o script e aplicado no navegador com `engine.applySceneScriptSource(...)`.

Se voce nao quiser usar IA, ainda assim a parte central do projeto continua valida: o motor aceita `scene scripts` escritos manualmente.

## Documentacao incluida

- `docs/uso-com-ia.md`: guia simples para operar o motor usando a camada atual de IA
- `docs/arquitetura-do-motor.md`: detalhes do engine, supervisor e pipeline
- `engine-api.md`: superficie real da API do engine
- `scene-script.md`: convencoes do formato de script

## Proximos passos recomendados para o repositorio

- adicionar screenshots ou GIFs da interface
- criar testes automatizados para endpoints de sessao
- padronizar um nome definitivo para o engine e o produto
- adicionar uma licenca
- publicar presets de referencia mais completos
