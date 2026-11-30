// Análise de números de telefone brasileiros, sem chamadas externas.

const DDD_UF: Record<string, string> = {};
const faixa = (uf: string, ddds: number[]) => ddds.forEach((d) => (DDD_UF[String(d)] = uf));
faixa("SP", [11, 12, 13, 14, 15, 16, 17, 18, 19]);
faixa("RJ", [21, 22, 24]);
faixa("ES", [27, 28]);
faixa("MG", [31, 32, 33, 34, 35, 37, 38]);
faixa("PR", [41, 42, 43, 44, 45, 46]);
faixa("SC", [47, 48, 49]);
faixa("RS", [51, 53, 54, 55]);
faixa("DF", [61]);
faixa("GO", [62, 64]);
faixa("TO", [63]);
faixa("MT", [65, 66]);
faixa("MS", [67]);
faixa("AC", [68]);
faixa("RO", [69]);
faixa("BA", [71, 73, 74, 75, 77]);
faixa("SE", [79]);
faixa("PE", [81, 87]);
faixa("AL", [82]);
faixa("PB", [83]);
faixa("RN", [84]);
faixa("CE", [85, 88]);
faixa("PI", [86, 89]);
faixa("PA", [91, 93, 94]);
faixa("AM", [92, 97]);
faixa("RR", [95]);
faixa("AP", [96]);
faixa("MA", [98, 99]);

export type AnaliseTelefone = {
  numero: string;
  tipo: string;
  ddd?: string;
  uf?: string;
  alertas: string[];
  observacoes: string[];
};

export function analisarTelefone(entrada: string): AnaliseTelefone {
  const bruto = entrada.trim();
  let d = bruto.replace(/\D/g, "");
  const alertas: string[] = [];
  const observacoes: string[] = [];

  // Internacional que não é do Brasil
  if (bruto.startsWith("+") && !d.startsWith("55")) {
    return {
      numero: bruto,
      tipo: "internacional",
      alertas: [`Número estrangeiro (código +${d.slice(0, d.length > 11 ? 3 : 2)}). Golpistas usam muito números de fora no WhatsApp.`],
      observacoes: [],
    };
  }
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) d = d.slice(2);
  if (d.length >= 11 && d.startsWith("0") && !/^0[38]00/.test(d)) d = d.replace(/^0\d{2}/, ""); // código de operadora

  if (/^0800\d{6,7}$/.test(d)) {
    return { numero: bruto, tipo: "0800 (central gratuita)", alertas, observacoes: ["Números 0800 são centrais de atendimento. Confira se é o mesmo número do site oficial ou do verso do cartão."] };
  }
  if (/^(4003|4004|4020|4090|3003|3004)\d{4}$/.test(d)) {
    return { numero: bruto, tipo: "número de capitais (4004/3003)", alertas, observacoes: ["Bancos e empresas usam esse formato. Confira se é o número publicado no site oficial."] };
  }

  const ddd = d.slice(0, 2);
  const uf = DDD_UF[ddd];
  let tipo = "desconhecido";
  if (d.length === 11 && d[2] === "9") tipo = "celular";
  else if (d.length === 10 && /[2-5]/.test(d[2])) tipo = "fixo";
  else alertas.push(`Formato inválido para telefone brasileiro (${d.length} dígitos).`);

  if (d.length >= 10 && !uf) alertas.push(`DDD ${ddd} não existe no Brasil.`);
  if (tipo === "celular")
    observacoes.push("Número de celular de pessoa física. Bancos e empresas não costumam cobrar ou pedir dados por celular pessoal.");

  return { numero: bruto, tipo, ddd: uf ? ddd : undefined, uf, alertas, observacoes };
}
