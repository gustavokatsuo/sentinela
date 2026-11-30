import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { analisarLinhaDigitavel } from "./boleto";
import { analisarTelefone } from "./telefone";

export type Emit = (event: Record<string, unknown>) => void;

const onlyDigits = (s: string) => s.replace(/\D/g, "");

async function fetchJson(url: string, timeoutMs = 6000) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { Accept: "application/json", "User-Agent": "sentinela-hackbrasil" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/* ---------- Validação de documentos ---------- */

export function cpfValido(raw: string) {
  const c = onlyDigits(raw);
  if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false;
  const dv = (len: number) => {
    let s = 0;
    for (let i = 0; i < len; i++) s += Number(c[i]) * (len + 1 - i);
    const r = (s * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(9) === Number(c[9]) && dv(10) === Number(c[10]);
}

export function cnpjValido(raw: string) {
  const c = onlyDigits(raw);
  if (c.length !== 14 || /^(\d)\1+$/.test(c)) return false;
  const calc = (len: number) => {
    const w = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const s = w.reduce((acc, wi, i) => acc + wi * Number(c[i]), 0);
    const r = s % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return calc(12) === Number(c[12]) && calc(13) === Number(c[13]);
}

/* ---------- Domínios oficiais de marcas muito imitadas ---------- */

const MARCAS: Record<string, string[]> = {
  itau: ["itau.com.br"],
  bradesco: ["bradesco.com.br"],
  caixa: ["caixa.gov.br"],
  "banco do brasil": ["bb.com.br"],
  bb: ["bb.com.br"],
  nubank: ["nubank.com.br"],
  santander: ["santander.com.br"],
  inter: ["bancointer.com.br", "inter.co"],
  picpay: ["picpay.com"],
  c6: ["c6bank.com.br"],
  mercadopago: ["mercadopago.com.br"],
  mercadolivre: ["mercadolivre.com.br"],
  correios: ["correios.com.br"],
  gov: ["gov.br"],
  receita: ["gov.br"],
  detran: ["gov.br"],
  serasa: ["serasa.com.br"],
  magalu: ["magazineluiza.com.br", "magalu.com"],
  shopee: ["shopee.com.br"],
  amazon: ["amazon.com.br"],
  netflix: ["netflix.com"],
  whatsapp: ["whatsapp.com"],
  enel: ["enel.com.br"],
  sabesp: ["sabesp.com.br"],
};

const ENCURTADORES = ["bit.ly", "tinyurl.com", "cutt.ly", "encurtador.com.br", "t.co", "is.gd", "rb.gy", "shorturl.at", "abre.ai", "l1nk.dev", "tiny.cc", "ow.ly"];
const TLDS_SUSPEITOS = ["xyz", "top", "click", "online", "site", "shop", "icu", "buzz", "live", "info", "cfd", "sbs", "lat", "vip", "store", "fun"];

function dominioRegistravel(host: string) {
  const parts = host.split(".");
  const n = parts.length;
  if (n >= 3 && ["com", "gov", "org", "net", "edu"].includes(parts[n - 2]) && parts[n - 1].length === 2) {
    return parts.slice(-3).join(".");
  }
  return parts.slice(-2).join(".");
}

async function idadeDominio(dominio: string) {
  const url = dominio.endsWith(".br")
    ? `https://rdap.registro.br/domain/${dominio}`
    : `https://rdap.org/domain/${dominio}`;
  try {
    const data = await fetchJson(url, 5000);
    const reg = (data.events ?? []).find((e: { eventAction: string }) => e.eventAction === "registration");
    if (!reg) return { consultado: true, criado_em: null };
    const criado = new Date(reg.eventDate);
    const dias = Math.floor((Date.now() - criado.getTime()) / 86_400_000);
    return { consultado: true, criado_em: criado.toISOString().slice(0, 10), idade_dias: dias };
  } catch (e) {
    return { consultado: false, erro: `RDAP indisponível ou domínio inexistente (${(e as Error).message})` };
  }
}

/* ---------- Ferramentas do agente ---------- */

export function criarFerramentas(emit: Emit, onVeredito: (v: Veredito) => void) {
  const consultarCnpj = betaZodTool({
    name: "consultar_cnpj",
    description:
      "Consulta um CNPJ na base pública da Receita Federal (via BrasilAPI). Use para todo CNPJ citado na mensagem ou na imagem, para verificar se a empresa existe, está ativa e se o nome bate com quem a mensagem diz ser.",
    inputSchema: z.object({ cnpj: z.string().describe("CNPJ com ou sem pontuação") }),
    run: async ({ cnpj }) => {
      const digits = onlyDigits(cnpj);
      let out: Record<string, unknown>;
      if (!cnpjValido(digits)) {
        out = { cnpj, valido: false, observacao: "Dígitos verificadores inválidos: este CNPJ não pode existir." };
      } else {
        try {
          const d = await fetchJson(`https://brasilapi.com.br/api/cnpj/v1/${digits}`);
          out = {
            cnpj,
            valido: true,
            encontrado: true,
            razao_social: d.razao_social,
            nome_fantasia: d.nome_fantasia,
            situacao: d.descricao_situacao_cadastral,
            abertura: d.data_inicio_atividade,
            atividade: d.cnae_fiscal_descricao,
            municipio: `${d.municipio}/${d.uf}`,
            capital_social: d.capital_social,
          };
        } catch (e) {
          out = { cnpj, valido: true, encontrado: false, observacao: `Não encontrado na Receita (${(e as Error).message}).` };
        }
      }
      emit({ type: "tool_result", tool: "consultar_cnpj", result: out });
      return JSON.stringify(out);
    },
  });

  const analisarLink = betaZodTool({
    name: "analisar_link",
    description:
      "Analisa um link SEM abri-lo: detecta domínios que imitam marcas (bancos, Correios, gov.br etc.), encurtadores, TLDs de risco, IP no lugar de domínio, falta de HTTPS e consulta a data de registro do domínio (RDAP). Use para todo link presente na mensagem ou imagem.",
    inputSchema: z.object({ url: z.string().describe("O link exatamente como aparece") }),
    run: async ({ url }) => {
      let u: URL;
      try {
        u = new URL(/^https?:\/\//i.test(url) ? url : `http://${url}`);
      } catch {
        const out = { url, erro: "Link malformado" };
        emit({ type: "tool_result", tool: "analisar_link", result: out });
        return JSON.stringify(out);
      }
      const host = u.hostname.toLowerCase();
      const dominio = dominioRegistravel(host);
      const tld = host.split(".").pop() ?? "";
      const alertas: string[] = [];

      if (/^http:\/\//i.test(url)) alertas.push("Não usa HTTPS (conexão sem cadeado)");
      const caminho = decodeURIComponent(u.pathname + u.search).toLowerCase();
      if (ENCURTADORES.includes(dominio)) {
        const marcaNoCaminho = Object.keys(MARCAS).find((m) => m.length >= 4 && caminho.includes(m.replace(/\s/g, "")));
        if (marcaNoCaminho) alertas.push(`Link encurtado usa o nome "${marcaNoCaminho}" para parecer oficial`);
      }
      if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) alertas.push("Usa endereço IP em vez de domínio");
      if (host.includes("xn--")) alertas.push("Domínio com caracteres disfarçados (punycode)");
      if (ENCURTADORES.includes(dominio)) alertas.push("Link encurtado esconde o destino real");
      if (TLDS_SUSPEITOS.includes(tld)) alertas.push(`Terminação .${tld} é muito usada em golpes`);
      if ((host.match(/-/g) ?? []).length >= 2) alertas.push("Muitos hífens no domínio, padrão comum em sites falsos");

      let marcaImitada: string | null = null;
      const hostSemPontos = host.replace(/[.-]/g, "");
      for (const [marca, oficiais] of Object.entries(MARCAS)) {
        const chave = marca.replace(/\s/g, "");
        if (chave.length < 3) continue;
        const ehOficial = oficiais.some((o) => host === o || host.endsWith(`.${o}`));
        if (!ehOficial && hostSemPontos.includes(chave)) {
          marcaImitada = marca;
          alertas.push(`Cita "${marca}" no endereço, mas o site oficial é ${oficiais.join(" ou ")}`);
          break;
        }
      }

      const idade = await idadeDominio(dominio);
      if ("idade_dias" in idade && typeof idade.idade_dias === "number" && idade.idade_dias < 90) {
        alertas.push(`Domínio registrado há apenas ${idade.idade_dias} dias`);
      }

      const out = { url, host, dominio, marca_imitada: marcaImitada, registro: idade, alertas };
      emit({ type: "tool_result", tool: "analisar_link", result: out });
      return JSON.stringify(out);
    },
  });

  const verificarChavePix = betaZodTool({
    name: "verificar_chave_pix",
    description:
      "Identifica o tipo de uma chave Pix (CPF, CNPJ, e-mail, telefone ou aleatória) e valida o formato. Importante: se a mensagem diz ser de uma empresa/banco/órgão mas a chave é CPF ou telefone, isso é um forte sinal de golpe.",
    inputSchema: z.object({ chave: z.string() }),
    run: async ({ chave }) => {
      const c = chave.trim();
      const d = onlyDigits(c);
      let tipo = "desconhecido";
      let valida = false;
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(c)) {
        tipo = "aleatória (EVP)";
        valida = true;
      } else if (c.includes("@")) {
        tipo = "e-mail";
        valida = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c);
      } else if (d.length === 14) {
        tipo = "CNPJ (pessoa jurídica)";
        valida = cnpjValido(d);
      } else if (d.length === 11 && cpfValido(d)) {
        tipo = "CPF (pessoa física)";
        valida = true;
      } else if (d.length >= 10 && d.length <= 13) {
        tipo = "telefone (pessoa física, normalmente)";
        valida = true;
      }
      const out = {
        chave: c,
        tipo,
        formato_valido: valida,
        observacao:
          tipo.startsWith("CPF") || tipo.startsWith("telefone")
            ? "Chave de pessoa física: empresas, bancos e órgãos públicos recebem por CNPJ."
            : tipo === "e-mail" && /@(gmail|hotmail|outlook|yahoo|live|icloud|bol|uol|terra|proton(mail)?)\./i.test(c)
              ? "E-mail de provedor gratuito: empresas de verdade recebem por CNPJ ou e-mail do próprio domínio."
              : undefined,
      };
      emit({ type: "tool_result", tool: "verificar_chave_pix", result: out });
      return JSON.stringify(out);
    },
  });

  const verificarBoleto = betaZodTool({
    name: "verificar_boleto",
    description:
      "Valida a linha digitável de um boleto (47 dígitos bancário ou 48 de conta de consumo/tributo): confere os dígitos verificadores (detecta boleto adulterado), identifica o banco emissor, o valor e o vencimento. Use para toda linha digitável ou código de barras presente na mensagem ou no print. Importante: contas de luz, água, gás e telefone e tributos normalmente usam o padrão de arrecadação (começa com 8); uma 'conta de luz' em boleto bancário de uma instituição de pagamento é suspeita.",
    inputSchema: z.object({ linha: z.string().describe("A linha digitável exatamente como aparece") }),
    run: async ({ linha }) => {
      const r = analisarLinhaDigitavel(linha);
      let out: Record<string, unknown> = { ...r };
      if (r.tipo === "bancario") {
        let banco: string | null = null;
        try {
          const b = await fetchJson(`https://brasilapi.com.br/api/banks/v1/${Number(r.codigo_banco)}`, 4000);
          banco = b.fullName || b.name;
        } catch {
          banco = null;
        }
        out = {
          ...out,
          banco_emissor: banco ?? `Código ${r.codigo_banco} (não encontrado na lista de bancos)`,
          observacao:
            "O banco emissor é quem registra o boleto, não necessariamente a empresa cobradora. Antes de pagar, confira no app do seu banco se o nome do beneficiário é a empresa esperada.",
        };
      }
      delete out.codigo_barras;
      emit({ type: "tool_result", tool: "verificar_boleto", result: out });
      return JSON.stringify(out);
    },
  });

  const verificarTelefone = betaZodTool({
    name: "verificar_telefone",
    description:
      "Analisa um número de telefone: se é celular, fixo, 0800, número de capitais (4004) ou estrangeiro, se o DDD existe e de qual estado é. Use para telefones citados na mensagem (para ligar, chamar no WhatsApp ou que enviaram a mensagem). Não use para chaves Pix: para isso existe verificar_chave_pix.",
    inputSchema: z.object({ numero: z.string() }),
    run: async ({ numero }) => {
      const out = analisarTelefone(numero);
      emit({ type: "tool_result", tool: "verificar_telefone", result: out });
      return JSON.stringify(out);
    },
  });

  const emitirVeredito = betaZodTool({
    name: "emitir_veredito",
    description:
      "Entrega o veredito final ao usuário. Chame exatamente uma vez, ao final da investigação.",
    inputSchema: VereditoSchema,
    run: async (v) => {
      onVeredito(v);
      return "Veredito entregue ao usuário. Encerre sem escrever mais nada.";
    },
  });

  return [consultarCnpj, analisarLink, verificarChavePix, verificarBoleto, verificarTelefone, emitirVeredito];
}

export const VereditoSchema = z.object({
  risco: z.number().int().min(0).max(100).describe("0 = seguro, 100 = golpe certo"),
  classificacao: z.enum(["golpe", "suspeito", "provavelmente_seguro"]),
  tipo_golpe: z.string().describe("Ex.: 'Falso parente', 'Falso banco', 'Boleto falso'. 'Nenhum' se seguro."),
  resumo: z.string().describe("Uma ou duas frases simples, para quem não entende de tecnologia"),
  sinais: z
    .array(
      z.object({
        sinal: z.string(),
        evidencia: z.string().describe("O que foi encontrado na investigação que comprova o sinal"),
        gravidade: z.enum(["alta", "media", "baixa"]),
      }),
    )
    .describe("Sinais de alerta (ou de confiança) com evidências concretas"),
  o_que_fazer: z.array(z.string()).describe("Passos práticos e imediatos, em ordem"),
  mensagem_familia: z
    .string()
    .describe("Mensagem curta, calorosa, para encaminhar no grupo da família alertando sobre este golpe. Não use emojis."),
});

export type Veredito = z.infer<typeof VereditoSchema>;
