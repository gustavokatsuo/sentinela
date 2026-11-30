# Sentinela: o agente de IA que investiga golpes por você

**Hack Brasil 2026 · Trilha Cibersegurança**

Golpes por WhatsApp, SMS e Pix fazem milhões de vítimas no Brasil todos os anos, principalmente pessoas idosas e com pouca familiaridade com tecnologia. A Sentinela não se limita a dizer "parece golpe": ela **investiga** a mensagem como uma perita e mostra as provas.

## Como funciona

1. A pessoa **cola a mensagem suspeita** ou **envia o print**.
2. Um agente (Claude Haiku 5.5, com uso de ferramentas) extrai tudo que pode ser verificado e investiga ao vivo:
   - **CNPJ** → consulta a Receita Federal (BrasilAPI): a empresa existe? Está ativa? O nome confere?
   - **Links**, **sem abri-los** → domínio que imita marcas (bancos, Correios, gov.br), encurtadores, TLDs de risco, punycode e **data de registro do domínio** (RDAP / Registro.br)
   - **Chave Pix** → tipo da chave. Uma "empresa" que recebe em CPF ou telefone é um sinal forte de golpe.
3. Ela entrega um **veredito**: nível de risco de 0 a 100, tipo de golpe, sinais de alerta *com evidências* e o que fazer agora.
4. Ela gera uma **mensagem pronta para avisar a família** no WhatsApp, para que o alerta se espalhe mais rápido que o golpe.

## Arquitetura

```
Navegador (Next.js) ──POST /api/analisar──▶ Rota (Node, SSE)
                                              │
                                              ▼
                                  Claude Haiku 5.5: tool runner
                        ┌─────────────────────┼─────────────────────┐
                  consultar_cnpj        analisar_link        verificar_chave_pix
                   (BrasilAPI)      (heurísticas + RDAP)     (validação CPF/CNPJ)
                                              │
                                     emitir_veredito (schema Zod)
                                              │
              ◀── eventos em streaming: cada passo da investigação aparece ao vivo
```

- **Next.js 16 (App Router) + Tailwind**
- **Anthropic SDK** (`toolRunner` + ferramentas com `betaZodTool`), com saída estruturada validada por Zod
- **Server-Sent Events** para mostrar a investigação em tempo real
- Fontes de dados públicas e gratuitas: BrasilAPI, RDAP do Registro.br e rdap.org

## Rodando localmente

```bash
npm install
echo "ANTHROPIC_API_KEY=sk-ant-..." > .env.local
npm run dev
```

Abra http://localhost:3000 e clique em um dos exemplos.

## Privacidade e segurança

- Os links enviados **nunca são acessados**. A análise usa só o texto do endereço e o registro público do domínio.
- Nada é armazenado. Os exemplos da demo são fictícios.
- Proteções contra abuso na API: limite de 5 análises a cada 10 minutos por IP, mensagens de até 3.000 caracteres, imagens de até 4 MB (PNG, JPG, WEBP ou GIF) e no máximo 6 iterações do agente por análise.
- Custo baixo por análise: o Haiku 5.5 é cerca de 40 vezes mais barato que o Opus e responde em 7 a 9 segundos. As verificações (Receita, RDAP e Pix) usam fontes públicas e gratuitas.
- Os 4 exemplos prontos da tela reproduzem investigações reais gravadas desta mesma versão, sem custo de API. Qualquer outra mensagem ou print é analisado ao vivo.
