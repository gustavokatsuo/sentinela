"use client";

import { useSyncExternalStore } from "react";

type Prefs = { tema: "claro" | "escuro"; contraste: boolean; fonte: number };
const CHAVE = "sentinela-prefs";
const EVENTO = "sentinela-prefs";
const ROTULO_FONTE = ["Normal", "Grande", "Maior", "Máxima"];

// As preferências vivem nos atributos do <html> (aplicados pelo script do <head>).
function snapshot() {
  const r = document.documentElement.dataset;
  return `${r.tema === "claro" ? "claro" : "escuro"}|${r.contraste === "alto" ? 1 : 0}|${Number(r.fonte ?? 0) || 0}`;
}
function parse(s: string): Prefs {
  const [tema, contraste, fonte] = s.split("|");
  return { tema: tema as Prefs["tema"], contraste: contraste === "1", fonte: Number(fonte) };
}
function assinar(cb: () => void) {
  window.addEventListener(EVENTO, cb);
  return () => window.removeEventListener(EVENTO, cb);
}

function aplicar(p: Prefs) {
  const r = document.documentElement;
  r.dataset.tema = p.tema;
  r.dataset.fonte = String(p.fonte);
  if (p.contraste) r.dataset.contraste = "alto";
  else delete r.dataset.contraste;
  localStorage.setItem(CHAVE, JSON.stringify(p));
  window.dispatchEvent(new Event(EVENTO));
}

const botao =
  "grid h-8 min-w-8 place-items-center rounded-full border border-white/10 px-2 text-xs text-slate-300 transition hover:bg-white/5 disabled:opacity-30 disabled:hover:bg-transparent";

export function Acessibilidade() {
  // No servidor não há preferências: renderiza um espaço reservado.
  const atual = useSyncExternalStore(assinar, snapshot, () => null);
  if (!atual) return <div className="h-8" aria-hidden="true" />;
  const p = parse(atual);

  const mudar = (novo: Partial<Prefs>) => aplicar({ ...p, ...novo });

  return (
    <div role="group" aria-label="Acessibilidade" className="flex items-center gap-1.5">
      <button
        className={botao}
        onClick={() => mudar({ fonte: Math.max(0, p.fonte - 1) })}
        disabled={p.fonte === 0}
        aria-label="Diminuir letra"
        title="Diminuir letra"
      >
        A−
      </button>
      <button
        className={`${botao} text-sm font-semibold`}
        onClick={() => mudar({ fonte: Math.min(3, p.fonte + 1) })}
        disabled={p.fonte === 3}
        aria-label={`Aumentar letra (atual: ${ROTULO_FONTE[p.fonte]})`}
        title={`Aumentar letra (atual: ${ROTULO_FONTE[p.fonte]})`}
      >
        A+
      </button>
      <button
        className={`${botao} ${p.contraste ? "border-emerald-400/60 bg-emerald-400/10 text-emerald-300" : ""}`}
        onClick={() => mudar({ contraste: !p.contraste })}
        aria-pressed={p.contraste}
        aria-label="Alto contraste"
        title="Alto contraste"
      >
        <svg viewBox="0 0 20 20" className="h-4 w-4" aria-hidden="true">
          <circle cx="10" cy="10" r="7.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path d="M10 2.5a7.5 7.5 0 0 1 0 15Z" fill="currentColor" />
        </svg>
      </button>
      <button
        className={botao}
        onClick={() => mudar({ tema: p.tema === "escuro" ? "claro" : "escuro" })}
        aria-label={p.tema === "escuro" ? "Ativar modo claro" : "Ativar modo escuro"}
        title={p.tema === "escuro" ? "Modo claro" : "Modo escuro"}
      >
        {p.tema === "escuro" ? (
          <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <circle cx="10" cy="10" r="3.5" />
            <path d="M10 1.8v2M10 16.2v2M1.8 10h2M16.2 10h2M4.2 4.2l1.4 1.4M14.4 14.4l1.4 1.4M4.2 15.8l1.4-1.4M14.4 5.6l1.4-1.4" strokeLinecap="round" />
          </svg>
        ) : (
          <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <path d="M16.5 12.3A7 7 0 0 1 7.7 3.5a7 7 0 1 0 8.8 8.8Z" strokeLinejoin="round" />
          </svg>
        )}
      </button>
    </div>
  );
}
