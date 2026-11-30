import { createHash } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { criarFerramentas, type Veredito } from "@/lib/tools";
import demoGravada from "@/lib/demo-gravada.json";

export const maxDuration = 300;

const client = new Anthropic();

const SYSTEM = `Você é a Sentinela, uma investigadora de golpes digitais brasileiros (WhatsApp, SMS, e-mail, Pix, boletos, falso parente, falso banco, falsa central, falsa vaga de emprego, falsa entrega, falso leilão, etc.).

O usuário envia uma mensagem suspeita (texto e/ou print). Investigue como uma perita:
1. Extraia todas as entidades verificáveis: CNPJs, links, chaves Pix, linhas digitáveis de boleto, telefones e nomes de empresas.
2. Use as ferramentas para checar CADA entidade: consultar_cnpj, analisar_link, verificar_chave_pix, verificar_boleto e verificar_telefone. Faça todas as chamadas em paralelo, numa única rodada, quando possível.
3. Considere também a engenharia social: urgência, ameaça, prêmio, pedido de sigilo, troca de número, erros de português, pedido de código/senha.
4. Finalize chamando emitir_veredito UMA vez. Baseie cada sinal em evidências concretas da investigação. Não invente fatos.

Seja justa: mensagens legítimas devem ser classificadas como provavelmente_seguro. Escreva em português simples, para que avós entendam. Nunca abra os links suspeitos.`;

/* ---------- Replay dos exemplos (investigações reais gravadas) ---------- */
const DEMO_GRAVADA = demoGravada as Record<string, { t: number; ev: Record<string, unknown> }[]>;
const SSE_HEADERS = { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" };

function replay(eventos: { t: number; ev: Record<string, unknown> }[]) {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let anterior = 0;
      for (const { t, ev } of eventos) {
        await new Promise((r) => setTimeout(r, Math.min(t - anterior, 3000)));
        anterior = t;
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(ev)}\n\n`));
      }
      controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "done" })}\n\n`));
      controller.close();
    },
  });
  return new Response(stream, { headers: SSE_HEADERS });
}

/* ---------- Proteções de custo ---------- */
const MAX_TEXTO = 3000; // caracteres
const MAX_IMAGEM_B64 = 5_600_000; // ~4 MB em base64
const TIPOS_IMAGEM = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;
const LIMITE_POR_IP = 5;
const JANELA_MS = 10 * 60 * 1000;

// Limite em memória por instância: simples, mas barra abuso casual de um mesmo IP.
const acessos = new Map<string, number[]>();

function excedeuLimite(ip: string) {
  const agora = Date.now();
  const recentes = (acessos.get(ip) ?? []).filter((t) => agora - t < JANELA_MS);
  if (recentes.length >= LIMITE_POR_IP) {
    acessos.set(ip, recentes);
    return Math.ceil((JANELA_MS - (agora - recentes[0])) / 60000);
  }
  recentes.push(agora);
  acessos.set(ip, recentes);
  if (acessos.size > 10_000) acessos.clear();
  return 0;
}

export async function POST(req: Request) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip") || "local";

  let body: { texto?: unknown; imagem?: { media_type?: unknown; data?: unknown } };
  try {
    body = await req.json();
  } catch {
    return Response.json({ erro: "Requisição inválida." }, { status: 400 });
  }

  const texto = typeof body.texto === "string" ? body.texto : "";
  const img = body.imagem;
  let imagem: { media_type: (typeof TIPOS_IMAGEM)[number]; data: string } | undefined;

  if (img) {
    if (!TIPOS_IMAGEM.includes(img.media_type as never) || typeof img.data !== "string") {
      return Response.json({ erro: "Formato de imagem não suportado. Use PNG, JPG, WEBP ou GIF." }, { status: 400 });
    }
    if (img.data.length > MAX_IMAGEM_B64) {
      return Response.json({ erro: "Imagem muito grande (máximo de 4 MB)." }, { status: 413 });
    }
    imagem = { media_type: img.media_type as (typeof TIPOS_IMAGEM)[number], data: img.data };
  }

  if (!texto.trim() && !imagem) {
    return Response.json({ erro: "Envie um texto ou uma imagem." }, { status: 400 });
  }
  if (texto.length > MAX_TEXTO) {
    return Response.json({ erro: `Mensagem muito longa (máximo de ${MAX_TEXTO} caracteres).` }, { status: 413 });
  }

  // Exemplos prontos: reproduz uma investigação real gravada, sem custo de API.
  const chaveDemo = imagem ? `img:${createHash("sha256").update(imagem.data).digest("hex")}` : texto.trim();
  const gravada = DEMO_GRAVADA[chaveDemo];
  if (gravada) return replay(gravada);

  const espera = excedeuLimite(ip);
  if (espera) {
    return Response.json(
      { erro: `Você atingiu o limite de ${LIMITE_POR_IP} análises a cada 10 minutos. Tente de novo em ${espera} min.` },
      { status: 429 },
    );
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const emit = (event: Record<string, unknown>) =>
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));

      let veredito: Veredito | null = null;
      const tools = criarFerramentas(emit, (v) => {
        veredito = v;
        emit({ type: "verdict", verdict: v });
      });

      const content: Anthropic.Beta.BetaContentBlockParam[] = [];
      if (imagem) content.push({ type: "image", source: { type: "base64", ...imagem } });
      content.push({
        type: "text",
        text: texto.trim()
          ? `Mensagem suspeita recebida:\n<mensagem>\n${texto.trim()}\n</mensagem>`
          : "Analise a mensagem suspeita no print acima.",
      });

      try {
        const runner = client.beta.messages.toolRunner({
          // Haiku 5.5: ~40x mais barato que o Opus, com uso de ferramentas e visão.
          model: "claude-haiku-5-5",
          max_tokens: 8000,
          output_config: { effort: "medium" },
          system: SYSTEM,
          tools,
          messages: [{ role: "user", content }],
          max_iterations: 6,
        });

        for await (const message of runner) {
          for (const block of message.content) {
            if (block.type === "tool_use" && block.name !== "emitir_veredito") {
              emit({ type: "step", tool: block.name, input: block.input });
            }
          }
          if (message.stop_reason === "refusal") {
            emit({ type: "error", message: "A análise foi recusada pelo modelo. Tente reformular." });
          }
          if (veredito) break;
        }
        if (!veredito) emit({ type: "error", message: "Não foi possível concluir a análise. Tente novamente." });
      } catch (e) {
        console.error(e);
        const semCredito =
          e instanceof Anthropic.BadRequestError && /credit balance/i.test(e.message);
        const msg = semCredito
          ? "A demo ao vivo atingiu o limite de uso. Use os exemplos prontos acima para ver a Sentinela em ação."
          : e instanceof Anthropic.RateLimitError
            ? "Muita gente usando agora. Tente de novo em alguns segundos."
            : e instanceof Anthropic.APIError
              ? `Erro da API (${e.status})`
              : "Erro inesperado";
        emit({ type: "error", message: msg });
      } finally {
        emit({ type: "done" });
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: SSE_HEADERS,
  });
}
