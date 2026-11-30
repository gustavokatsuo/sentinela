// Validação de boletos brasileiros (padrão FEBRABAN), sem chamadas externas.
//  - Boleto bancário: linha digitável de 47 dígitos.
//  - Arrecadação (contas de consumo, tributos): 48 dígitos começando com 8.

const so = (s: string) => s.replace(/\D/g, "");

export function mod10(num: string) {
  let soma = 0;
  let peso = 2;
  for (let i = num.length - 1; i >= 0; i--) {
    let p = Number(num[i]) * peso;
    if (p > 9) p = Math.floor(p / 10) + (p % 10);
    soma += p;
    peso = peso === 2 ? 1 : 2;
  }
  return (10 - (soma % 10)) % 10;
}

function somaMod11(num: string) {
  let soma = 0;
  let peso = 2;
  for (let i = num.length - 1; i >= 0; i--) {
    soma += Number(num[i]) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  return soma % 11;
}

/**
 * DV geral do código de barras de boleto bancário.
 * Limitação do padrão: restos que dariam 0, 10 ou 11 viram "1", então uma parte das
 * adulterações não muda o DV. Por isso o resultado sempre orienta conferir o beneficiário.
 */
export function mod11Bancario(num: string) {
  const dv = 11 - somaMod11(num);
  return dv === 0 || dv === 10 || dv === 11 ? 1 : dv;
}

/** DV do padrão de arrecadação. */
export function mod11Arrecadacao(num: string) {
  const r = somaMod11(num);
  return r <= 1 ? 0 : 11 - r;
}

const DIA = 86_400_000;

/** Fator de vencimento: a FEBRABAN reiniciou a contagem em 22/02/2025 (fator 1000). */
export function vencimentoPorFator(fator: number, hoje = new Date()) {
  if (fator === 0) return null;
  const antigo = new Date(Date.UTC(1997, 9, 7) + fator * DIA);
  const novo = new Date(Date.UTC(2025, 1, 22) + (fator - 1000) * DIA);
  const maisProximo = Math.abs(novo.getTime() - hoje.getTime()) < Math.abs(antigo.getTime() - hoje.getTime()) ? novo : antigo;
  return maisProximo.toISOString().slice(0, 10);
}

const SEGMENTOS: Record<string, string> = {
  "1": "Prefeituras",
  "2": "Saneamento (água e esgoto)",
  "3": "Energia elétrica e gás",
  "4": "Telecomunicações",
  "5": "Órgãos governamentais",
  "6": "Carnês e empresas identificadas por CNPJ",
  "7": "Multas de trânsito",
  "9": "Uso exclusivo do banco",
};

export type AnaliseBoleto =
  | {
      tipo: "bancario";
      valido: boolean;
      problemas: string[];
      codigo_banco: string;
      valor: number | null;
      vencimento: string | null;
      codigo_barras: string;
    }
  | {
      tipo: "arrecadacao";
      valido: boolean;
      problemas: string[];
      segmento: string;
      valor: number | null;
      codigo_barras: string;
    }
  | { tipo: "desconhecido"; valido: false; problemas: string[] };

export function analisarLinhaDigitavel(entrada: string): AnaliseBoleto {
  const d = so(entrada);

  if (d.length === 47) {
    const problemas: string[] = [];
    const campos = [
      { num: d.slice(0, 9), dv: Number(d[9]), nome: "1º campo" },
      { num: d.slice(10, 20), dv: Number(d[20]), nome: "2º campo" },
      { num: d.slice(21, 31), dv: Number(d[31]), nome: "3º campo" },
    ];
    for (const c of campos) if (mod10(c.num) !== c.dv) problemas.push(`Dígito verificador do ${c.nome} não confere`);

    const barras = d.slice(0, 4) + d[32] + d.slice(33, 47) + d.slice(4, 9) + d.slice(10, 20) + d.slice(21, 31);
    if (mod11Bancario(barras.slice(0, 4) + barras.slice(5)) !== Number(barras[4]))
      problemas.push("Dígito verificador geral não confere");

    const valor = Number(d.slice(37, 47)) / 100;
    return {
      tipo: "bancario",
      valido: problemas.length === 0,
      problemas,
      codigo_banco: d.slice(0, 3),
      valor: valor > 0 ? valor : null,
      vencimento: vencimentoPorFator(Number(d.slice(33, 37))),
      codigo_barras: barras,
    };
  }

  if (d.length === 48 && d[0] === "8") {
    const problemas: string[] = [];
    const blocos = [0, 1, 2, 3].map((i) => d.slice(i * 12, i * 12 + 12));
    const barras = blocos.map((b) => b.slice(0, 11)).join("");
    const usaMod10 = barras[2] === "6" || barras[2] === "7";
    const dvDe = usaMod10 ? mod10 : mod11Arrecadacao;
    blocos.forEach((b, i) => {
      if (dvDe(b.slice(0, 11)) !== Number(b[11])) problemas.push(`Dígito verificador do bloco ${i + 1} não confere`);
    });
    if (dvDe(barras.slice(0, 3) + barras.slice(4)) !== Number(barras[3])) problemas.push("Dígito verificador geral não confere");
    const valorReal = barras[2] === "6" || barras[2] === "8";
    const valor = valorReal ? Number(barras.slice(4, 15)) / 100 : null;
    return {
      tipo: "arrecadacao",
      valido: problemas.length === 0,
      problemas,
      segmento: SEGMENTOS[barras[1]] ?? "Segmento desconhecido",
      valor: valor && valor > 0 ? valor : null,
      codigo_barras: barras,
    };
  }

  return {
    tipo: "desconhecido",
    valido: false,
    problemas: [`A linha tem ${d.length} dígitos. Boletos têm 47 (bancário) ou 48 (contas de consumo e tributos).`],
  };
}

/** Monta uma linha digitável bancária válida (usado só para gerar o exemplo da demo). */
export function montarLinhaBancaria(banco: string, fator: number, valorCentavos: number, campoLivre: string) {
  const valor = String(valorCentavos).padStart(10, "0");
  const fatorStr = String(fator).padStart(4, "0");
  const semDv = banco + "9" + fatorStr + valor + campoLivre;
  const dv = mod11Bancario(semDv);
  const c1 = banco + "9" + campoLivre.slice(0, 5);
  const c2 = campoLivre.slice(5, 15);
  const c3 = campoLivre.slice(15, 25);
  const f = (c: string) => c + mod10(c);
  const [a, b, c] = [f(c1), f(c2), f(c3)];
  return `${a.slice(0, 5)}.${a.slice(5)} ${b.slice(0, 5)}.${b.slice(5)} ${c.slice(0, 5)}.${c.slice(5)} ${dv} ${fatorStr}${valor}`;
}
