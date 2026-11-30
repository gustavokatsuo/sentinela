"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Veredito } from "@/lib/tools";
import { EXEMPLOS } from "@/lib/exemplos";
import { Acessibilidade } from "./acessibilidade";

type Passo = { id: number; tool: string; input?: unknown; result?: Record<string, unknown> };
type Imagem = { media_type: "image/png" | "image/jpeg" | "image/webp" | "image/gif"; data: string; preview: string };
type Status = "rodando" | "ok" | "alerta" | "parado";

const NOMES: Record<string, { tag: string; titulo: string }> = {
  consultar_cnpj: { tag: "CNPJ", titulo: "Consultando o CNPJ na Receita Federal" },
  analisar_link: { tag: "LINK", titulo: "Analisando o link, sem abrir" },
  verificar_chave_pix: { tag: "PIX", titulo: "Verificando a chave Pix" },
  verificar_boleto: { tag: "BOLETO", titulo: "Validando o boleto" },
  verificar_telefone: { tag: "TEL", titulo: "Analisando o telefone" },
};

const brl = (v: unknown) =>
  typeof v === "number" ? v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "valor não informado";
const dataBr = (iso: unknown) => (typeof iso === "string" ? iso.split("-").reverse().join("/") : "sem vencimento");

/* ---------- Ícones (SVG inline) ---------- */

function Escudo({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M12 2.5 4 5.5v6.2c0 4.7 3.3 8.7 8 9.8 4.7-1.1 8-5.1 8-9.8V5.5l-8-3Z"
        className="fill-emerald-400/15 stroke-emerald-400"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="m8.5 12 2.4 2.4 4.6-4.8" className="stroke-emerald-300" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function IconeStatus({ status }: { status: Status }) {
  if (status === "rodando")
    return <span className="block h-4 w-4 animate-spin rounded-full border-2 border-emerald-400/25 border-t-emerald-400" />;
  if (status === "parado") return <span className="block h-2.5 w-2.5 rounded-full bg-slate-600" />;
  const ok = status === "ok";
  return (
    <svg viewBox="0 0 20 20" className={`h-5 w-5 ${ok ? "text-emerald-400" : "text-red-400"}`} aria-hidden="true">
      <circle cx="10" cy="10" r="9" className="fill-current opacity-15" />
      {ok ? (
        <path d="m6 10.2 2.6 2.6L14 7.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      ) : (
        <path d="M10 5.5v5.5M10 14.2v.3" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      )}
    </svg>
  );
}

/* ---------- Resumo dos resultados das ferramentas ---------- */

function resumoResultado(tool: string, r: Record<string, unknown>): { linhas: string[]; ruim: boolean } {
  if (tool === "consultar_cnpj") {
    if (r.valido === false) return { linhas: ["CNPJ inválido: este número não pode existir."], ruim: true };
    if (r.encontrado === false) return { linhas: ["CNPJ não encontrado na Receita Federal."], ruim: true };
    if (r.consultado === false)
      return { linhas: ["Consulta à Receita indisponível agora. O CNPJ tem formato válido."], ruim: false };
    const ativa = String(r.situacao ?? "").toUpperCase() === "ATIVA";
    return {
      linhas: [`${r.razao_social}`, `Situação: ${r.situacao} · aberta em ${r.abertura} · ${r.municipio}`],
      ruim: !ativa,
    };
  }
  if (tool === "analisar_link") {
    const alertas = (r.alertas as string[]) ?? [];
    const reg = r.registro as { idade_dias?: number; criado_em?: string } | undefined;
    if (alertas.length) return { linhas: alertas, ruim: true };
    return {
      linhas: [`${r.dominio}: nenhum alerta técnico${reg?.criado_em ? ` · registrado em ${reg.criado_em}` : ""}`],
      ruim: false,
    };
  }
  if (tool === "verificar_chave_pix") {
    const tipo = String(r.tipo ?? "").split(" (")[0];
    return r.observacao
      ? { linhas: [`Chave do tipo ${tipo}.`, String(r.observacao)], ruim: true }
      : { linhas: [`Chave do tipo ${tipo}.`], ruim: false };
  }
  if (tool === "verificar_boleto") {
    const problemas = (r.problemas as string[]) ?? [];
    if (r.tipo === "desconhecido") return { linhas: problemas, ruim: true };
    const linhas =
      r.tipo === "bancario"
        ? [`Boleto bancário emitido por: ${r.banco_emissor}`, `${brl(r.valor)} · vencimento ${dataBr(r.vencimento)}`]
        : [`Conta de consumo ou tributo: ${r.segmento}`, brl(r.valor)];
    if (problemas.length) linhas.unshift(`Boleto adulterado: ${problemas.join("; ")}`);
    return { linhas, ruim: problemas.length > 0 };
  }
  if (tool === "verificar_telefone") {
    const alertas = (r.alertas as string[]) ?? [];
    const obs = (r.observacoes as string[]) ?? [];
    const base = `Telefone ${r.tipo}${r.uf ? ` · DDD ${r.ddd} (${r.uf})` : ""}`;
    return { linhas: [base, ...alertas, ...obs], ruim: alertas.length > 0 };
  }
  return { linhas: [], ruim: false };
}

const COR = {
  golpe: { anel: "#f87171", fundo: "from-red-500/[0.12]", borda: "border-red-500/25", rotulo: "É GOLPE", texto: "text-red-400" },
  suspeito: { anel: "#fbbf24", fundo: "from-amber-500/[0.12]", borda: "border-amber-500/25", rotulo: "SUSPEITO", texto: "text-amber-400" },
  provavelmente_seguro: {
    anel: "#34d399",
    fundo: "from-emerald-500/[0.12]",
    borda: "border-emerald-500/25",
    rotulo: "PROVAVELMENTE SEGURO",
    texto: "text-emerald-400",
  },
};

/* ---------- Medidor de risco animado ---------- */

function Medidor({ valor, cor }: { valor: number; cor: string }) {
  const [atual, setAtual] = useState(0);
  useEffect(() => {
    let frame = 0;
    const inicio = performance.now();
    const passo = (t: number) => {
      const p = Math.min((t - inicio) / 900, 1);
      setAtual(Math.round(valor * (1 - Math.pow(1 - p, 3))));
      if (p < 1) frame = requestAnimationFrame(passo);
    };
    frame = requestAnimationFrame(passo);
    return () => cancelAnimationFrame(frame);
  }, [valor]);
  const r = 42;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative h-28 w-28 shrink-0">
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
        <circle cx="50" cy="50" r={r} fill="none" style={{ stroke: "color-mix(in oklab, var(--color-white) 10%, transparent)" }} strokeWidth="8" />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke={cor}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - atual / 100)}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">
        <div>
          <div className="text-3xl font-bold tabular-nums">{atual}</div>
          <div className="text-[0.65rem] uppercase tracking-widest text-slate-500">risco</div>
        </div>
      </div>
    </div>
  );
}

/* ---------- Página ---------- */

export default function Home() {
  const [texto, setTexto] = useState("");
  const [imagem, setImagem] = useState<Imagem | null>(null);
  const [passos, setPassos] = useState<Passo[]>([]);
  const [veredito, setVeredito] = useState<Veredito | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [iniciou, setIniciou] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const investigacaoRef = useRef<HTMLElement>(null);
  const vereditoRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (veredito) vereditoRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [veredito]);

  const lerArquivo = useCallback((file: File) => {
    if (!file.type.startsWith("image/")) return;
    if (file.size > 4 * 1024 * 1024) {
      setErro("Imagem muito grande (máximo de 4 MB). Tente um print menor.");
      return;
    }
    setErro(null);
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result);
      setImagem({ media_type: file.type as Imagem["media_type"], data: url.split(",")[1], preview: url });
    };
    reader.readAsDataURL(file);
  }, []);

  function limpar() {
    setTexto("");
    setImagem(null);
    setPassos([]);
    setVeredito(null);
    setErro(null);
    setIniciou(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function analisar() {
    setCarregando(true);
    setIniciou(true);
    setPassos([]);
    setVeredito(null);
    setErro(null);
    setTimeout(() => investigacaoRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    let seq = 0;
    try {
      const res = await fetch("/api/analisar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          texto,
          imagem: imagem ? { media_type: imagem.media_type, data: imagem.data } : undefined,
        }),
      });
      if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({}))).erro ?? "Falha na análise");
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const partes = buf.split("\n\n");
        buf = partes.pop() ?? "";
        for (const p of partes) {
          if (!p.startsWith("data: ")) continue;
          const ev = JSON.parse(p.slice(6));
          if (ev.type === "step") {
            const id = ++seq;
            setPassos((ps) => [...ps, { id, tool: ev.tool, input: ev.input }]);
          } else if (ev.type === "tool_result") {
            setPassos((ps) => {
              // Casa pelo dado verificado: com chamadas em paralelo, os resultados chegam fora de ordem.
              const mesmaEntrada = (x: Passo) => ev.input && JSON.stringify(x.input) === JSON.stringify(ev.input);
              let idx = ps.findIndex((x) => x.tool === ev.tool && !x.result && mesmaEntrada(x));
              if (idx === -1) idx = ps.findIndex((x) => x.tool === ev.tool && !x.result);
              if (idx === -1) return [...ps, { id: ++seq, tool: ev.tool, result: ev.result }];
              const novo = [...ps];
              novo[idx] = { ...novo[idx], result: ev.result };
              return novo;
            });
          } else if (ev.type === "verdict") {
            setVeredito(ev.verdict);
          } else if (ev.type === "error") {
            setErro(ev.message);
          }
        }
      }
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setCarregando(false);
    }
  }

  const cor = veredito ? COR[veredito.classificacao] : null;
  const ativo = carregando && !erro;
  const ferramentasTerminaram = passos.length > 0 && passos.every((p) => p.result);
  const statusLeitura: Status = passos.length || veredito ? "ok" : ativo ? "rodando" : "parado";
  const statusFinal: Status = veredito ? "ok" : ativo && ferramentasTerminaram ? "rodando" : "parado";

  return (
    <div
      className="relative flex-1"
      onPaste={(e) => {
        const f = Array.from(e.clipboardData.files).find((x) => x.type.startsWith("image/"));
        if (f) lerArquivo(f);
      }}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[520px] bg-[radial-gradient(ellipse_at_top,rgba(16,185,129,0.14),transparent_65%)]"
      />

      <nav className="relative mx-auto flex w-full max-w-3xl items-center justify-between px-5 pt-5">
        <div className="flex items-center gap-2 font-semibold tracking-tight">
          <Escudo className="h-6 w-6" /> Sentinela
        </div>
        <Acessibilidade />
      </nav>

      <main className="relative mx-auto w-full max-w-3xl px-5 pb-16 pt-10 sm:pt-14">
        <header className="mb-8 text-center">
          <Escudo className="mx-auto mb-5 h-14 w-14" />
          <h1 className="text-balance text-4xl font-semibold tracking-tight sm:text-5xl">
            Recebeu uma mensagem estranha?
            <br />
            <span className="text-emerald-400">A Sentinela investiga.</span>
          </h1>
          <p className="mx-auto mt-4 max-w-xl text-balance text-slate-400">
            Cole a mensagem ou envie o print. Um agente de IA confere CNPJ, link, chave Pix, boleto e telefone e te diz,
            com provas, se é golpe.
          </p>
        </header>

        <section
          className="rounded-2xl border border-white/10 bg-white/[0.035] p-4 shadow-2xl shadow-black/40 backdrop-blur focus-within:border-emerald-400/40"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files[0];
            if (f) lerArquivo(f);
          }}
        >
          <label htmlFor="mensagem" className="sr-only">
            Mensagem suspeita
          </label>
          <textarea
            id="mensagem"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Cole aqui a mensagem suspeita do WhatsApp, SMS ou e-mail. Você também pode arrastar ou colar um print."
            rows={5}
            maxLength={3000}
            className="w-full resize-none bg-transparent text-[0.95rem] leading-relaxed placeholder:text-slate-500 focus:outline-none"
          />
          {imagem && (
            <div className="relative mb-3 inline-block">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={imagem.preview} alt="Print enviado" className="max-h-40 rounded-lg border border-white/10" />
              <button
                onClick={() => setImagem(null)}
                className="absolute -right-2 -top-2 grid h-6 w-6 place-items-center rounded-full bg-slate-800 text-sm leading-none hover:bg-slate-700"
                aria-label="Remover imagem"
              >
                ×
              </button>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3">
            <div className="flex items-center gap-3">
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={(e) => e.target.files?.[0] && lerArquivo(e.target.files[0])}
              />
              <button
                onClick={() => fileRef.current?.click()}
                className="flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-sm text-slate-300 hover:bg-white/5"
              >
                <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                  <rect x="2.5" y="4" width="15" height="12" rx="2" />
                  <circle cx="7.5" cy="8.5" r="1.5" />
                  <path d="m3 14 4.5-4 3.5 3 2.5-2 3.5 3" strokeLinejoin="round" />
                </svg>
                Enviar print
              </button>
              <span className="hidden text-xs text-slate-600 sm:inline">{texto.length}/3000</span>
            </div>
            <button
              onClick={analisar}
              disabled={carregando || (!texto.trim() && !imagem)}
              className="rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-black shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
            >
              {carregando ? "Investigando…" : "É golpe? Investigar"}
            </button>
          </div>
        </section>

        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span>Experimente um exemplo:</span>
          {EXEMPLOS.map((ex) => (
            <button
              key={ex.rotulo}
              onClick={async () => {
                setTexto(ex.texto);
                setImagem(null);
                if (ex.imagem) {
                  const blob = await (await fetch(ex.imagem)).blob();
                  lerArquivo(new File([blob], "print.png", { type: blob.type || "image/png" }));
                }
              }}
              className="rounded-full border border-white/10 bg-white/[0.02] px-3 py-1 text-slate-300 transition hover:border-emerald-400/40 hover:text-emerald-200"
            >
              {ex.rotulo}
            </button>
          ))}
        </div>

        {!iniciou && (
          <>
            <section className="mt-16">
              <h2 className="mb-5 text-center text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">
                Como a Sentinela investiga
              </h2>
              <div className="grid gap-3 sm:grid-cols-3">
                {[
                  {
                    tag: "CNPJ",
                    titulo: "A empresa existe?",
                    texto: "Consulta a Receita Federal para saber se o CNPJ é válido, se está ativo e se o nome bate.",
                  },
                  {
                    tag: "LINK",
                    titulo: "O site é falso?",
                    texto: "Detecta imitação de bancos e órgãos e vê há quantos dias o domínio existe, sem abrir o link.",
                  },
                  {
                    tag: "PIX",
                    titulo: "Para quem vai o dinheiro?",
                    texto: "Identifica se a chave Pix é de pessoa física, quando a mensagem diz ser de uma empresa.",
                  },
                  {
                    tag: "BOLETO",
                    titulo: "O boleto é verdadeiro?",
                    texto: "Confere os dígitos verificadores, o banco emissor, o valor e o vencimento da linha digitável.",
                  },
                  {
                    tag: "TEL",
                    titulo: "Quem está falando?",
                    texto: "Valida o DDD e identifica celular pessoal, 0800 ou número estrangeiro.",
                  },
                  {
                    tag: "IA",
                    titulo: "Qual é a manipulação?",
                    texto: "Reconhece urgência, ameaça, pedido de sigilo e troca de número, e explica em português simples.",
                  },
                ].map((c) => (
                  <div key={c.tag} className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
                    <span className="rounded border border-emerald-400/30 px-1.5 py-0.5 font-mono text-[0.65rem] tracking-wider text-emerald-300">
                      {c.tag}
                    </span>
                    <h3 className="mt-3 font-medium">{c.titulo}</h3>
                    <p className="mt-1 text-sm leading-relaxed text-slate-400">{c.texto}</p>
                  </div>
                ))}
              </div>
            </section>

            <section className="mt-16 rounded-2xl border border-white/10 bg-white/[0.02] p-6 sm:p-8">
              <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Por que a Sentinela existe</h2>
              <div className="mt-5 grid gap-6 sm:grid-cols-3">
                {[
                  ["2,26 milhões", "de estelionatos registrados no Brasil em 2025"],
                  ["258 por hora", "é o ritmo dos golpes registrados, mais de 4 por minuto"],
                  ["+430%", "de aumento nos registros de estelionato desde 2018"],
                ].map(([n, d]) => (
                  <div key={n}>
                    <div className="text-3xl font-semibold tracking-tight text-emerald-400 tabular-nums">{n}</div>
                    <div className="mt-1 text-sm leading-relaxed text-slate-400">{d}</div>
                  </div>
                ))}
              </div>
              <p className="mt-6 leading-relaxed text-slate-300">
                O golpe migrou para o celular e mira quem tem menos familiaridade com tecnologia: pais, avós e pequenos
                comerciantes. A Sentinela coloca uma perita digital no bolso de qualquer pessoa, de graça, sem cadastro e em
                português simples. E o alerta para a família faz a proteção chegar antes do golpe.
              </p>
              <p className="mt-4 text-xs text-slate-500">
                Fonte: 20º Anuário Brasileiro de Segurança Pública,{" "}
                <a href="https://forumseguranca.org.br" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-slate-300">
                  Fórum Brasileiro de Segurança Pública
                </a>{" "}
                (2026).
              </p>
            </section>

            <section className="mt-12 grid gap-3 text-sm sm:grid-cols-3">
              {[
                ["Nunca abre os links", "A análise usa só o endereço e o registro público do domínio."],
                ["Não guarda nada", "Sua mensagem é analisada e descartada. Nenhum dado fica salvo."],
                ["Fontes oficiais", "Receita Federal (via BrasilAPI) e Registro.br."],
              ].map(([t, d]) => (
                <div key={t} className="flex gap-3 rounded-xl px-1">
                  <Escudo className="mt-0.5 h-5 w-5 shrink-0" />
                  <div>
                    <div className="font-medium text-slate-200">{t}</div>
                    <div className="text-slate-500">{d}</div>
                  </div>
                </div>
              ))}
            </section>
          </>
        )}

        {iniciou && (
          <section ref={investigacaoRef} className="mt-12 scroll-mt-6">
            <h2 className="mb-4 text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Investigação</h2>
            <ol className="relative space-y-3 before:absolute before:bottom-4 before:left-[9px] before:top-4 before:w-px before:bg-white/10">
              <Etapa status={statusLeitura} titulo="Lendo a mensagem e separando o que dá para verificar" />
              {passos.map((p) => {
                const meta = NOMES[p.tool] ?? { tag: "TOOL", titulo: p.tool };
                const res = p.result ? resumoResultado(p.tool, p.result) : null;
                const entrada = (p.input ?? {}) as Record<string, string>;
                return (
                  <Etapa
                    key={p.id}
                    status={!res ? (ativo ? "rodando" : "parado") : res.ruim ? "alerta" : "ok"}
                    tag={meta.tag}
                    titulo={meta.titulo}
                    detalhe={entrada.cnpj ?? entrada.url ?? entrada.chave ?? entrada.linha ?? entrada.numero}
                  >
                    {res && (
                      <ul className={`mt-2 space-y-1 text-sm ${res.ruim ? "text-red-300" : "text-slate-400"}`}>
                        {res.linhas.map((l) => (
                          <li key={l}>{l}</li>
                        ))}
                      </ul>
                    )}
                  </Etapa>
                );
              })}
              {(statusFinal !== "parado" || veredito) && (
                <Etapa status={statusFinal} titulo="Analisando sinais de engenharia social e montando o veredito" />
              )}
            </ol>
          </section>
        )}

        <div role="status" aria-live="polite" className="sr-only">
          {veredito && cor
            ? `Resultado: ${cor.rotulo}. ${veredito.tipo_golpe}. Risco ${veredito.risco} de 100. ${veredito.resumo}`
            : carregando
              ? `Investigando. ${passos.filter((p) => p.result).length} de ${passos.length} verificações concluídas.`
              : ""}
        </div>

        {erro && (
          <div role="alert" className="mt-6 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
            {erro}
          </div>
        )}

        {veredito && cor && (
          <section
            ref={vereditoRef}
            className={`fade-up mt-8 scroll-mt-6 rounded-2xl border ${cor.borda} bg-gradient-to-b ${cor.fundo} to-transparent p-5 sm:p-6`}
          >
            <div className="flex flex-col items-center gap-5 text-center sm:flex-row sm:items-center sm:text-left">
              <Medidor valor={veredito.risco} cor={cor.anel} />
              <div>
                <div className={`text-sm font-bold tracking-[0.2em] ${cor.texto}`}>{cor.rotulo}</div>
                <div className="mt-1 text-xl font-semibold sm:text-2xl">{veredito.tipo_golpe}</div>
                <p className="mt-2 leading-relaxed text-slate-300">{veredito.resumo}</p>
              </div>
            </div>

            {veredito.sinais.length > 0 && (
              <div className="mt-7">
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">O que encontramos</h3>
                <ul className="grid gap-2">
                  {veredito.sinais.map((s, i) => (
                    <li key={i} className="flex gap-3 rounded-xl border border-white/10 bg-black/25 px-4 py-3">
                      <span
                        className={`mt-0.5 h-fit shrink-0 rounded px-1.5 py-0.5 text-[0.65rem] font-semibold uppercase tracking-wider ${
                          s.gravidade === "alta"
                            ? "bg-red-500/15 text-red-300"
                            : s.gravidade === "media"
                              ? "bg-amber-500/15 text-amber-300"
                              : "bg-slate-500/15 text-slate-300"
                        }`}
                      >
                        {s.gravidade === "media" ? "média" : s.gravidade}
                      </span>
                      <div>
                        <div className="font-medium">{s.sinal}</div>
                        <div className="mt-0.5 text-sm leading-relaxed text-slate-400">{s.evidencia}</div>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="mt-7">
              <h3 className="mb-3 text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">O que fazer agora</h3>
              <ol className="space-y-2.5">
                {veredito.o_que_fazer.map((p, i) => (
                  <li key={i} className="flex gap-3">
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white/10 text-xs font-semibold tabular-nums">
                      {i + 1}
                    </span>
                    <span className="leading-relaxed text-slate-200">{p}</span>
                  </li>
                ))}
              </ol>
            </div>

            <div className="mt-7 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] p-4 sm:p-5">
              <h3 className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-300">Avise sua família</h3>
              <p className="mt-1 text-sm text-slate-400">O alerta precisa chegar antes do golpe.</p>
              <blockquote className="mt-3 whitespace-pre-line rounded-lg bg-black/25 p-3 leading-relaxed text-slate-200">
                {veredito.mensagem_familia}
              </blockquote>
              <div className="mt-3 flex flex-wrap gap-2">
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(veredito.mensagem_familia)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-lg bg-[#25D366] px-4 py-2 text-sm font-semibold text-black hover:brightness-110"
                >
                  Enviar no WhatsApp
                </a>
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(veredito.mensagem_familia);
                    setCopiado(true);
                    setTimeout(() => setCopiado(false), 1500);
                  }}
                  className="rounded-lg border border-white/10 px-4 py-2 text-sm hover:bg-white/5"
                >
                  {copiado ? "Copiado" : "Copiar"}
                </button>
              </div>
            </div>

            <div className="mt-6 text-center">
              <button onClick={limpar} className="text-sm text-slate-400 underline-offset-4 hover:text-slate-200 hover:underline">
                Analisar outra mensagem
              </button>
            </div>
          </section>
        )}
      </main>

      <footer className="relative border-t border-white/5 px-5 py-6 text-center text-xs leading-relaxed text-slate-500">
        A Sentinela nunca abre os links que você envia. Na dúvida, não clique, não pague e ligue para o número oficial.
        <br />
        Hack Brasil 2026 · Trilha Cibersegurança ·{" "}
        <a href="https://github.com/gustavokatsuo/sentinela" className="underline underline-offset-2 hover:text-slate-300">
          código aberto
        </a>
      </footer>
    </div>
  );
}

function Etapa({
  status,
  titulo,
  tag,
  detalhe,
  children,
}: {
  status: Status;
  titulo: string;
  tag?: string;
  detalhe?: string;
  children?: React.ReactNode;
}) {
  return (
    <li className="fade-up relative flex gap-3">
      <div className="relative z-10 mt-3.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[var(--fundo)]">
        <IconeStatus status={status} />
      </div>
      <div
        className={`flex-1 rounded-xl border px-4 py-3 ${
          status === "alerta" ? "border-red-500/25 bg-red-500/[0.05]" : "border-white/10 bg-white/[0.02]"
        }`}
      >
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {tag && (
            <span className="rounded border border-white/15 px-1.5 py-0.5 font-mono text-[0.65rem] tracking-wider text-slate-400">{tag}</span>
          )}
          <span className={status === "parado" ? "text-slate-500" : "text-slate-200"}>{titulo}</span>
        </div>
        {detalhe && <div className="mt-1 truncate font-mono text-xs text-slate-500">{detalhe}</div>}
        {children}
      </div>
    </li>
  );
}
