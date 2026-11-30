# Sentinela: o agente de IA que investiga golpes por você

**Hack Brasil 2026 · Trilha Cibersegurança** · [Demo ao vivo](https://sentinela-topaz.vercel.app)

![Tela inicial da Sentinela](docs/inicio.png)

O Brasil registrou **2,26 milhões de estelionatos em 2025**, cerca de 258 por hora, com alta de 430% desde 2018 (20º Anuário Brasileiro de Segurança Pública, FBSP). O golpe migrou para o celular e mira principalmente pessoas idosas e com pouca familiaridade com tecnologia. A Sentinela não se limita a dizer "parece golpe": ela **investiga** a mensagem como uma perita e mostra as provas.

## Como funciona

1. A pessoa **cola a mensagem suspeita** ou **envia o print** (a IA lê a imagem e extrai os dados).
2. Um agente (Claude Haiku 5.5, com uso de ferramentas) extrai tudo que pode ser verificado e investiga ao vivo:
   - **CNPJ** → consulta a Receita Federal (BrasilAPI): a empresa existe? Está ativa? O nome confere?
   - **Links**, **sem abri-los** → domínio que imita marcas (bancos, Correios, gov.br), encurtadores, TLDs de risco, punycode e **data de registro do domínio** (RDAP / Registro.br)
   - **Chave Pix** → tipo da chave. Uma "empresa" que recebe em CPF, telefone ou e-mail gratuito é um sinal forte de golpe.
   - **Boleto** → valida os dígitos verificadores da linha digitável (detecta adulteração), identifica o banco emissor (BrasilAPI), o valor e o vencimento, e distingue boleto bancário de conta de consumo (arrecadação)
   - **Telefone** → DDD válido e estado, celular pessoal, 0800 ou número estrangeiro
3. Ela entrega um **veredito**: nível de risco de 0 a 100, tipo de golpe, sinais de alerta *com evidências* e o que fazer agora.
4. Ela gera uma **mensagem pronta para avisar a família** no WhatsApp, para que o alerta se espalhe mais rápido que o golpe.

![Investigação de um print de golpe de falsa vaga de emprego](docs/investigacao.png)

## Arquitetura

```
Navegador (Next.js) ──POST /api/analisar──▶ Rota (Node, SSE)
                                              │
                                              ▼
                                  Claude Haiku 5.5: tool runner
        ┌──────────────┬──────────────┼──────────────┬──────────────┐
  consultar_cnpj  analisar_link  verificar_     verificar_     verificar_
   (BrasilAPI)   (heurísticas    chave_pix       boleto         telefone
                    + RDAP)      (CPF/CNPJ)   (FEBRABAN +     (DDD/UF)
                                              BrasilAPI)
                                              │
                                     emitir_veredito (schema Zod)
                                              │
              ◀── eventos em streaming: cada passo da investigação aparece ao vivo
```

- **Next.js 16 (App Router) + Tailwind**
- **Anthropic SDK** (`toolRunner` + ferramentas com `betaZodTool`), com saída estruturada validada por Zod
- **Server-Sent Events** para mostrar a investigação em tempo real
- Fontes de dados públicas e gratuitas: BrasilAPI, RDAP do Registro.br e rdap.org

## Acessibilidade

Pensada para quem mais cai em golpe:
- **Modo claro e escuro** (segue o sistema por padrão)
- **4 tamanhos de letra** (A− / A+) que ampliam a página inteira
- **Alto contraste**
- Preferências salvas no navegador e aplicadas antes da página aparecer, sem piscar
- Respeita "reduzir movimento" do sistema e tem foco visível para navegação por teclado

## Testes

As validações determinísticas (CPF, CNPJ, boleto bancário e de arrecadação, fator de vencimento e telefone) têm testes unitários com o executor nativo do Node:

```bash
npm test
```

## Rodando localmente

```bash
npm install
cp .env.example .env.local   # e preencha ANTHROPIC_API_KEY
npm run dev
```

Abra http://localhost:3000 e clique em um dos exemplos.

## Privacidade e segurança

- Os links enviados **nunca são acessados**. A análise usa só o texto do endereço e o registro público do domínio.
- Nada é armazenado. Os exemplos da demo são fictícios.
- Proteções contra abuso na API: limite de 5 análises a cada 10 minutos por IP, mensagens de até 3.000 caracteres, imagens de até 4 MB (PNG, JPG, WEBP ou GIF) e no máximo 6 iterações do agente por análise.
- Custo baixo por análise: o Haiku 5.5 é cerca de 40 vezes mais barato que o Opus e responde em 7 a 9 segundos. As verificações (Receita, RDAP e Pix) usam fontes públicas e gratuitas.
- Os 6 exemplos prontos da tela (incluindo um print) reproduzem investigações reais gravadas desta mesma versão, sem custo de API. Qualquer outra mensagem ou print é analisado ao vivo.

## Licença

MIT. Veja [LICENSE](LICENSE).
