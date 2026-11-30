import Anthropic from "@anthropic-ai/sdk";
import { criarFerramentas, type Veredito } from "@/lib/tools";

export const maxDuration = 300;

const client = new Anthropic();

const SYSTEM = `Você é a Sentinela, uma investigadora de golpes digitais brasileiros (WhatsApp, SMS, e-mail, Pix, boletos, falso parente, falso banco, falsa central, falsa vaga de emprego, falsa entrega, falso leilão, etc.).

O usuário envia uma mensagem suspeita (texto e/ou print). Investigue como uma perita:
1. Extraia todas as entidades verificáveis: CNPJs, links, chaves Pix, telefones, nomes de empresas.
2. Use as ferramentas para checar CADA entidade: consultar_cnpj, analisar_link, verificar_chave_pix. Faça chamadas em paralelo quando possível.
3. Quando útil, use web_search para procurar denúncias ou alertas oficiais sobre esse golpe ou essa empresa/domínio (no máximo 1 busca).
4. Considere também a engenharia social: urgência, ameaça, prêmio, pedido de sigilo, troca de número, erros de português, pedido de código/senha.
5. Finalize chamando emitir_veredito UMA vez. Baseie cada sinal em evidências concretas da investigação. Não invente fatos.

Seja justa: mensagens legítimas devem ser classificadas como provavelmente_seguro. Escreva em português simples, para que avós entendam. Nunca abra os links suspeitos.`;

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
          model: "claude-opus-5-5",
          max_tokens: 16000,
          output_config: { effort: "medium" },
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          system: SYSTEM,
          tools: [...tools, { type: "web_search_20260209", name: "web_search", max_uses: 1 }],
          messages: [{ role: "user", content }],
          max_iterations: 8,
        });

        for await (const message of runner) {
          for (const block of message.content) {
            if (block.type === "tool_use" && block.name !== "emitir_veredito") {
              emit({ type: "step", tool: block.name, input: block.input });
            } else if (block.type === "server_tool_use") {
              emit({ type: "step", tool: "web_search", input: block.input });
            } else if (block.type === "web_search_tool_result" && Array.isArray(block.content)) {
              emit({
                type: "tool_result",
                tool: "web_search",
                result: { fontes: block.content.slice(0, 4).map((r) => ({ titulo: r.title, url: r.url })) },
              });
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
        const msg = e instanceof Anthropic.APIError ? `Erro da API (${e.status})` : "Erro inesperado";
        emit({ type: "error", message: msg });
      } finally {
        emit({ type: "done" });
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" },
  });
}
