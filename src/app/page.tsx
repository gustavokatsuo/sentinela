"use client";

import { useCallback, useRef, useState } from "react";
import type { Veredito } from "@/lib/tools";
import { EXEMPLOS } from "@/lib/exemplos";

type Passo = { id: number; tool: string; input?: unknown; result?: Record<string, unknown> };
type Imagem = { media_type: "image/png" | "image/jpeg" | "image/webp" | "image/gif"; data: string; preview: string };

const NOMES: Record<string, { icone: string; titulo: string }> = {
  consultar_cnpj: { icone: "CNPJ", titulo: "Consultando CNPJ na Receita Federal" },
  analisar_link: { icone: "LINK", titulo: "Analisando link (sem abrir)" },
  verificar_chave_pix: { icone: "PIX", titulo: "Verificando chave Pix" },
  web_search: { icone: "WEB", titulo: "Buscando denúncias na web" },
};

function descreverEntrada(tool: string, input: unknown) {
  const i = (input ?? {}) as Record<string, string>;
  return i.cnpj ?? i.url ?? i.chave ?? i.query ?? "";
}

function resumoResultado(tool: string, r: Record<string, unknown>): { texto: string; ruim: boolean } {
  if (tool === "consultar_cnpj") {
    if (r.valido === false) return { texto: "CNPJ inválido: não pode existir", ruim: true };
    if (r.encontrado === false) return { texto: "Não encontrado na Receita", ruim: true };
    const ativa = String(r.situacao ?? "").toUpperCase() === "ATIVA";
    return { texto: `${r.razao_social} · ${r.situacao} · desde ${r.abertura}`, ruim: !ativa };
  }
  if (tool === "analisar_link") {
    const alertas = (r.alertas as string[]) ?? [];
    return alertas.length
      ? { texto: alertas.join(" · "), ruim: true }
      : { texto: `${r.dominio}: nenhum alerta técnico`, ruim: false };
  }
  if (tool === "verificar_chave_pix") {
    return { texto: `Chave do tipo ${r.tipo}${r.observacao ? `: ${r.observacao}` : ""}`, ruim: Boolean(r.observacao) };
  }
  if (tool === "web_search") {
    const f = (r.fontes as { titulo: string }[]) ?? [];
    return { texto: f.length ? f.map((x) => x.titulo).slice(0, 2).join(" · ") : "Sem resultados", ruim: false };
  }
  return { texto: "", ruim: false };
}

const COR = {
  golpe: { anel: "#ef4444", fundo: "from-red-500/15", rotulo: "GOLPE", texto: "text-red-400" },
  suspeito: { anel: "#f59e0b", fundo: "from-amber-500/15", rotulo: "SUSPEITO", texto: "text-amber-400" },
  provavelmente_seguro: { anel: "#22c55e", fundo: "from-emerald-500/15", rotulo: "PROVAVELMENTE SEGURO", texto: "text-emerald-400" },
};

export default function Home() {
  const [texto, setTexto] = useState("");
  const [imagem, setImagem] = useState<Imagem | null>(null);
  const [passos, setPassos] = useState<Passo[]>([]);
  const [veredito, setVeredito] = useState<Veredito | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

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

  async function analisar() {
    setCarregando(true);
    setPassos([]);
    setVeredito(null);
    setErro(null);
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
              const idx = ps.findIndex((x) => x.tool === ev.tool && !x.result);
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

  return (
    <main
      className="mx-auto w-full max-w-3xl px-5 py-10 sm:py-16"
      onPaste={(e) => {
        const f = Array.from(e.clipboardData.files).find((x) => x.type.startsWith("image/"));
        if (f) lerArquivo(f);
      }}
    >
      <header className="mb-10 text-center">
        <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> Agente de IA anti-golpe
        </div>
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
          Sentinela<span className="text-emerald-400">.</span>
        </h1>
        <p className="mx-auto mt-3 max-w-xl text-balance text-slate-400">
          Recebeu uma mensagem estranha? Cole aqui ou envie o print. A Sentinela investiga CNPJ, links, chave Pix e
          denúncias <strong className="text-slate-200">em tempo real</strong> e te diz se é golpe.
        </p>
      </header>

      <section
        className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 shadow-2xl shadow-black/40"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const f = e.dataTransfer.files[0];
          if (f) lerArquivo(f);
        }}
      >
        <textarea
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="Cole aqui a mensagem suspeita (WhatsApp, SMS, e-mail)…  ou arraste/cole um print"
          rows={5}
          maxLength={3000}
          className="w-full resize-none bg-transparent text-[15px] leading-relaxed placeholder:text-slate-500 focus:outline-none"
        />
        {imagem && (
          <div className="relative mb-3 inline-block">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={imagem.preview} alt="Print enviado" className="max-h-40 rounded-lg border border-white/10" />
            <button
              onClick={() => setImagem(null)}
              className="absolute -right-2 -top-2 h-6 w-6 rounded-full bg-slate-800 text-xs hover:bg-slate-700"
              aria-label="Remover imagem"
            >
              ×
            </button>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3">
          <div className="flex items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => e.target.files?.[0] && lerArquivo(e.target.files[0])}
            />
            <button
              onClick={() => fileRef.current?.click()}
              className="rounded-lg border border-white/10 px-3 py-2 text-sm text-slate-300 hover:bg-white/5"
            >
              Enviar print
            </button>
          </div>
          <button
            onClick={analisar}
            disabled={carregando || (!texto.trim() && !imagem)}
            className="rounded-lg bg-emerald-500 px-5 py-2 text-sm font-semibold text-black transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {carregando ? "Investigando…" : "É golpe? Investigar"}
          </button>
        </div>
      </section>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
        Testar com:
        {EXEMPLOS.map((ex) => (
          <button
            key={ex.rotulo}
            onClick={() => {
              setTexto(ex.texto);
              setImagem(null);
            }}
            className="rounded-full border border-white/10 px-2.5 py-1 text-slate-300 hover:bg-white/5"
          >
            {ex.rotulo}
          </button>
        ))}
      </div>

      {(carregando || passos.length > 0) && (
        <section className="mt-10">
          <h2 className="mb-3 text-xs font-semibold uppercase tracking-widest text-slate-500">Investigação</h2>
          {carregando && (
            <div className="mb-3 h-0.5 w-full overflow-hidden rounded bg-white/5">
              <div className="scanbar h-full w-1/4 bg-emerald-400/70" />
            </div>
          )}
          <ol className="space-y-2">
            {carregando && passos.length === 0 && (
              <li className="fade-up rounded-xl border border-white/10 bg-white/[0.02] px-4 py-3 text-sm text-slate-400">
                Lendo a mensagem e extraindo o que dá para verificar…
              </li>
            )}
            {passos.map((p) => {
              const meta = NOMES[p.tool] ?? { icone: "TOOL", titulo: p.tool };
              const res = p.result ? resumoResultado(p.tool, p.result) : null;
              return (
                <li key={p.id} className="fade-up rounded-xl border border-white/10 bg-white/[0.02] px-4 py-3">
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span>
                      <span className="mr-2 rounded border border-white/15 px-1.5 py-0.5 font-mono text-[10px] tracking-wider text-slate-400">{meta.icone}</span><span className="text-slate-300">{meta.titulo}</span>
                    </span>
                    {!p.result ? (
                      <span className="text-xs text-slate-500">verificando…</span>
                    ) : (
                      <span className={`text-xs ${res?.ruim ? "text-red-400" : "text-emerald-400"}`}>
                        {res?.ruim ? "alerta" : "ok"}
                      </span>
                    )}
                  </div>
                  {p.input != null && (
                    <div className="mt-1 truncate font-mono text-xs text-slate-500">{descreverEntrada(p.tool, p.input)}</div>
                  )}
                  {res && <div className={`mt-1 text-sm ${res.ruim ? "text-red-300" : "text-slate-400"}`}>{res.texto}</div>}
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {erro && (
        <div className="mt-6 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{erro}</div>
      )}

      {veredito && cor && (
        <section className={`fade-up mt-10 rounded-2xl border border-white/10 bg-gradient-to-b ${cor.fundo} to-transparent p-6`}>
          <div className="flex items-center gap-5">
            <div
              className="grid h-24 w-24 shrink-0 place-items-center rounded-full"
              style={{ background: `conic-gradient(${cor.anel} ${veredito.risco * 3.6}deg, rgba(255,255,255,0.08) 0)` }}
            >
              <div className="grid h-[84px] w-[84px] place-items-center rounded-full bg-[#0b0f14]">
                <div className="text-center">
                  <div className="text-2xl font-bold tabular-nums">{veredito.risco}</div>
                  <div className="text-[10px] uppercase tracking-wider text-slate-500">risco</div>
                </div>
              </div>
            </div>
            <div>
              <div className={`text-sm font-bold tracking-widest ${cor.texto}`}>{cor.rotulo}</div>
              <div className="text-xl font-semibold">{veredito.tipo_golpe}</div>
              <p className="mt-1 text-slate-300">{veredito.resumo}</p>
            </div>
          </div>

          {veredito.sinais.length > 0 && (
            <div className="mt-6">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-widest text-slate-500">O que encontramos</h3>
              <ul className="space-y-2">
                {veredito.sinais.map((s, i) => (
                  <li key={i} className="rounded-xl border border-white/10 bg-black/20 px-4 py-3">
                    <div className="flex items-start gap-2">
                      <span
                        className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                          s.gravidade === "alta" ? "bg-red-500" : s.gravidade === "media" ? "bg-amber-400" : "bg-slate-400"
                        }`}
                      />
                      <div>
                        <div className="font-medium">{s.sinal}</div>
                        <div className="text-sm text-slate-400">{s.evidencia}</div>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-6">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-widest text-slate-500">O que fazer agora</h3>
            <ol className="list-inside list-decimal space-y-1 text-slate-200">
              {veredito.o_que_fazer.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ol>
          </div>

          <div className="mt-6 rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-widest text-emerald-300">
              Avise sua família
            </h3>
            <p className="whitespace-pre-line text-slate-200">{veredito.mensagem_familia}</p>
            <div className="mt-3 flex gap-2">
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
                {copiado ? "Copiado!" : "Copiar"}
              </button>
            </div>
          </div>
        </section>
      )}

      <footer className="mt-16 text-center text-xs text-slate-600">
        A Sentinela nunca abre os links que você envia. Na dúvida, não clique, não pague e ligue para o número oficial.
      </footer>
    </main>
  );
}
