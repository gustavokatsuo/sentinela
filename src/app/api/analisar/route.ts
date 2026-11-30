import Anthropic from "@anthropic-ai/sdk";
import { criarFerramentas, type Veredito } from "@/lib/tools";

export const maxDuration = 300;

const client = new Anthropic();

const SYSTEM = `Você é a Sentinela, uma investigadora de golpes digitais brasileiros (WhatsApp, SMS, e-mail, Pix, boletos, falso parente, falso banco, falsa central, falsa vaga de emprego, falsa entrega, falso leilão, etc.).

O usuário envia uma mensagem suspeita (texto e/ou print). Investigue como uma perita:
1. Extraia todas as entidades verificáveis: CNPJs, links, chaves Pix, telefones, nomes de empresas.
2. Use as ferramentas para checar CADA entidade: consultar_cnpj, analisar_link, verificar_chave_pix. Faça chamadas em paralelo quando possível.
3. Quando útil, use web_search para procurar denúncias ou alertas oficiais sobre esse golpe ou essa empresa/domínio (no máximo 2 buscas).
4. Considere também a engenharia social: urgência, ameaça, prêmio, pedido de sigilo, troca de número, erros de português, pedido de código/senha.
5. Finalize chamando emitir_veredito UMA vez. Baseie cada sinal em evidências concretas da investigação. Não invente fatos.

Seja justa: mensagens legítimas devem ser classificadas como provavelmente_seguro. Escreva em português simples, para que avós entendam. Nunca abra os links suspeitos.`;

export async function POST(req: Request) {
  const { texto, imagem } = (await req.json()) as {
    texto?: string;
    imagem?: { media_type: "image/png" | "image/jpeg" | "image/webp" | "image/gif"; data: string };
  };

  if (!texto?.trim() && !imagem) {
    return Response.json({ erro: "Envie um texto ou uma imagem." }, { status: 400 });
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
        text: texto?.trim()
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
          tools: [...tools, { type: "web_search_20260209", name: "web_search", max_uses: 2 }],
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
