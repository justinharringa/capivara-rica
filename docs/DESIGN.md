# Design v1 (resumo)

A versão completa, com a pesquisa e as fontes, está em
[research/report-2026-11-07.md](research/report-2026-11-07.md). Este arquivo é o resumo
operacional do que o código implementa hoje e do que falta.

## Decisões fixas (entrevista com o dono do projeto, 2026-11-07)

1. Uma vida contínua com três entradas: 10, 14 e 18 anos. Começar antes dá mais tempo ao juro.
2. Loop mensal: todo mês acontece; o jogo só para quando há decisão nova (~60 paradas por partida).
3. Tom: engraçado, com gíria, narrador (a Capivara) que zomba da oferta, não do jogador.
4. Fim: patrimônio aos 30 em reais de hoje, ao lado do bem-estar médio da vida (2026-12-31) + fantasma (a Capivara) que rejoga a mesma vida
   com a mesma sorte.
5. V1: cartão (rotativo, mínimo, fatura parcelada, teto de 100%), parcelamento, investimentos
   (poupança/Tesouro Selic/CDB com palpite-antes-de-revelar), carreira (SISU, EAD, técnico, cursinho).
6. pt-BR primeiro, código em inglês, economia e textos em arquivos de dados por país.
7. Open source (MIT + CC BY 4.0). Escolas e modo sala de aula ficam para a v2.

## O que o código faz hoje (v0.1 e v0.2)

- Motor determinístico em `src/engine` com RNG por fluxo (`macro`, `events`, `shocks`,
  `career`, `misc`), o que permite ao fantasma ver exatamente a mesma sorte.
- Um sorteio por mês no fluxo `events`, independente do que está elegível, pela mesma razão.
- Cartão: fatura = compras do ciclo + parcelas no cartão; política integral/mínimo/parcelar;
  rotativo por um ciclo e conversão automática em 12x; teto de 100% sobre `capBase`, que soma
  cada saldo novo que entra em rotativo (leitura ainda não confirmada na norma, ver gaps).
- Investimentos: poupança (0,5% + TR, ou 70% da Selic), Tesouro Selic (custódia acima de R$ 10 mil),
  CDB a 100% do CDI, IR regressivo no resgate, cofrinho a 0%.
- Macro anual: IPCA e Selic real sorteados com reversão à média; índice de preços deflaciona
  o placar; índice de salários reajusta mesada e salários.
- 42 eventos (`src/engine/events.ts`); textos em `content/pt-BR/events.json`.
- Interface mobile-first em Svelte 5, PWA offline, salvamento local, gráfico você × Capivara.
- Cinco capítulos (infância 10-13, ensino médio 14-17, primeiro emprego 18-21, vida adulta
  22-25, rumo aos 30). Cada fronteira abre um cartão de capítulo com o patrimônio no começo e
  no fim, os juros recebidos e pagos no período, a Capivara na mesma idade e o gráfico até ali.
  É também o ponto natural de parar e voltar depois (o jogo salva sozinho).
- Feedback imediato (2026-11-08): a Capivara é simulada no início da partida, não no fim, então
  o painel mostra "Capivara agora" (mesma sorte, mesma idade) o tempo todo; cada escolha abre um
  cartão de resultado com o que mudou (conta, guardado, dívidas, comprometido, bem-estar) e o que
  a Capivara teria escolhido; e uma linha "mês passado" decompõe renda, gastos, parcelas, o que
  foi guardado e os juros nos dois sentidos.
- Estilo de vida (ordem mensal): econômico / normal / folgado multiplica um gasto base de lazer
  (rolê, roupa, transporte) que só existe para quem tem salário (aprendiz ou adulto) e desloca
  em ±5 o ponto para onde o bem-estar converge. Sem isso um aprendiz de 16 anos chegava a
  R$ 35 mil sem fazer nada: só o celular custava algo.
- Partidas salvas sobrevivem a atualizações: o save carrega `version` e `src/engine/migrate.ts`
  traz qualquer versão lida até a atual (fixtures por versão em `src/engine/fixtures/`).
- Cartão aos 16 é garantido: o limite é o menor entre o que está investido (qualquer
  instrumento, não só CDB; cofrinho não vale) e um teto, e o texto diz o teto.
- Black Friday varia o objeto (sete, nunca o mesmo duas vezes seguidas) e vem no máximo a cada
  dois anos.
- Dos 22 aos 30 (v0.2): demissão sem justa causa paga o FGTS (8% que o patrão deposita todo mês,
  2% para aprendiz; conta no patrimônio) mais 40% de multa, e 3 a 5 parcelas de seguro-desemprego;
  filho (custo mensal, creche pública ou particular); carro usado (financiar, à vista ou sem);
  morar junto (aluguel dividido; civil, festa em 12x ou depois); plano de saúde (coparticipação na
  emergência); viagem (à vista com reserva, 10x ou ficar); curso de inglês (12 parcelas, depois
  um prêmio salarial que sobrevive aos reajustes).
- Fim de partida (v0.2): coda "e aos 40?" com palpite antes de revelar; as três decisões que mais
  custaram, recontadas com a escolha da Capivara naquele único momento e o resto da vida igual
  (`src/engine/review.ts`, a partir do log de ações que o save guarda desde a v3); cartão PNG para
  compartilhar.
- Bem-estar com consequência (2026-12-31, `src/engine/wellbeing.ts`; retorno de um jogador: "a
  capivara só pensa em dinheiro"). O nível caminha todo mês para um alvo que soma o que a vida tem
  agora: turma toda semana, apoio, reserva de 3 meses, dividir a casa, estilo de vida; contra,
  parcelas pesadas, conta no vermelho, nome sujo, trabalhar e estudar, guardar 80% ou mais, bicos (pagos todo mês, por um ano), apostas e
  os pais cobrindo a conta.
  Coxinha de sexta (2027-01-01): opção no lanche da escola e, para o adulto que ainda não tem, uma
  pergunta única. Um quinto do preço da cantina diária, +3 enquanto durar, em pausa com a conta no vermelho; a Capivara também come.
  Comprar todo dia não soma nada: todo dia vira rotina.
  Coxinha avulsa (2027-01-01, pedido do Justin): botão no bem-estar, paga da conta e
  nunca no crédito. +2 que some em até dois meses, por cima da queda normal, e só 3 meses depois da última. Quem já come
  toda sexta ou todo dia não ganha nada com ela. Até três por mês: a terceira dá dor de barriga (−3, e a cara
  preocupada, até o mês seguinte), com aviso antes. O exagero é a piada; a coxinha não é a vilã.
  Hobby e vovó (2027-01-01, aprovados pelo Justin): duas perguntas a partir da infância, só em mês vazio (`idle`).
  Hobby (futebol, violão, desenho, cozinha): de graça ou pago uma vez só; começa em +2 e cresce 15% por
  ano de prática até +6, o mesmo formato dos juros compostos. Depois de 3 anos, um convite pra trocar: a novidade anima
  mais na hora, mas a prática recomeça do zero. Almoço de domingo na vovó: de graça, +3 enquanto durar.
  Bico no fim de semana pausa os dois, sem perder o que já foi praticado. Quem diz não é perguntado de novo em 5
  anos; "Não tenho como ir" encerra a pergunta da vovó, e a Capivara não opina sobre qual hobby nem sobre a vovó. Nenhum dos dois entra em "As decisões que mais custaram".
  Compra é pico que passa; hábito muda a base. Abaixo de 40 o estudo anda na metade da velocidade,
  não há promoção e, depois de 3 meses, o jogo para e conversa (`esgotamento`, saída gratuita).
  A tela mostra cada fator, o bem-estar da Capivara ao lado, e o rosto dela segue o bem-estar
  (os acessórios seguem o patrimônio). O fim mostra os dois placares lado a lado, sem somá-los:
  não existe taxa de câmbio honesta entre eles.
- Aposta mensal com custo real (2027-01-01, retorno da revisão): apostar todo mês chegava a deixar a
  vida mais rica, porque a perda era de R$ 17,50 para sempre e o aviso `parar_apostas` ocupava a vaga
  de emergências e furtos. Agora a aposta de um adulto cresce em 24 meses (ritmo de jogo, não dado)
  até a perda média de quem aposta (`betsMeanMonthlyLoss`), o aviso só usa mês vazio (`idle`),
  cada evento sorteado tem sua fatia fixa da sorte do mês (uma escolha não redistribui o azar), e o
  fim mostra o que o dinheiro perdido teria virado num CDB. Nada é sorteado nem ganho. Quem
  continua vê o teleatendimento gratuito do SUS (18+ e família, no Meu SUS Digital; orientação no 136).
- Juro composto visível (2026-12-31): "As duas capivaras" (mesmo depósito, dez anos de diferença),
  gráfico que separa depósitos, juros e juros sobre juros na primeira aplicação e no fim, horizonte
  de 40, 50 e 60 anos com taxa real limitada à de longo prazo (`realRateLongRun`), e marcos no
  diário quando os juros do mês pagam um lanche, o celular, uma cesta básica.
  O lanche da escola (2027-01-02, pedido do Justin): cada opção mostra, numa linha curta, quanto o dinheiro da
  cantina vira em 1 e em 4 anos se for guardado. Conta o que a cantina tira de verdade (nunca mais que a
  mesada), e a coxinha de sexta tem linha própria: a lição não é "nunca compre um lanche".
- Toda ação do jogador (escolha, ordem mensal, política do cartão, depósito, resgate) fica no
  `actions` do save, o que torna uma vida reproduzível a partir da semente.

## Guardrails pedagógicos (da evidência)

- Bruhn et al. (2016): ensinar crédito pode aumentar o uso de crédito caro. Por isso o custo
  aparece sempre em reais, nunca só em %, e crédito nunca é power-up.
- Viés de crescimento exponencial: o jogador dá um palpite antes de ver o montante.
- Efeitos de educação financeira decaem em ~20 meses: partidas curtas e rejogáveis; o fantasma
  é o "reforço".

## Gaps conhecidos (ver `npm run data:check` e o relatório, seção "Still to verify")

- Parâmetros `secondary` fracos em `data/br/2026-11.json` (ver roadmap v0.2).
- Percentual mínimo da fatura e leitura por operação do teto de 100%.
- Custos de SENAI/SENAC/ETEC/cursinho.
- Números: nenhum parâmetro é mais `placeholder`/`memory` (v0.2), mas 92 são `secondary` (e 21 `verified`, contados em 2027-01-01); os mais
  fracos estão listados no roadmap.
