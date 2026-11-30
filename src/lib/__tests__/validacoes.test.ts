import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { cnpjValido, cpfValido } from "../documentos";
import { analisarLinhaDigitavel, montarLinhaBancaria, mod10, mod11Arrecadacao, vencimentoPorFator } from "../boleto";
import { analisarTelefone } from "../telefone";

describe("CPF e CNPJ", () => {
  it("aceita documentos com dígitos verificadores corretos", () => {
    assert.equal(cnpjValido("18.236.120/0001-58"), true); // Nu Pagamentos (público)
    assert.equal(cpfValido("529.982.247-25"), true); // CPF de exemplo usado em documentação
  });
  it("recusa dígitos errados e sequências repetidas", () => {
    assert.equal(cnpjValido("12.345.678/0001-00"), false);
    assert.equal(cnpjValido("11.111.111/1111-11"), false);
    assert.equal(cpfValido("111.111.111-11"), false);
    assert.equal(cpfValido("529.982.247-26"), false);
  });
});

describe("boleto bancário (47 dígitos)", () => {
  it("valida um boleto real de exemplo do Banco do Brasil", () => {
    const r = analisarLinhaDigitavel("00190.50095 40144.816069 06809.350314 3 37370000000100");
    assert.equal(r.tipo, "bancario");
    assert.equal(r.valido, true);
    if (r.tipo === "bancario") {
      assert.equal(r.codigo_banco, "001");
      assert.equal(r.valor, 1);
    }
  });

  it("lê banco, valor e vencimento de uma linha montada", () => {
    const fator = 1000 + Math.round((Date.UTC(2026, 11, 2) - Date.UTC(2025, 1, 22)) / 86_400_000);
    const linha = montarLinhaBancaria("290", fator, 28743, "1234567890123456789012345");
    const r = analisarLinhaDigitavel(linha);
    assert.equal(r.valido, true);
    if (r.tipo === "bancario") {
      assert.equal(r.codigo_banco, "290");
      assert.equal(r.valor, 287.43);
      assert.equal(r.vencimento, "2026-12-02");
    }
  });

  it("detecta boleto com valor adulterado", () => {
    // Obs.: o DV do padrão FEBRABAN converte os restos 0, 10 e 11 em "1", então algumas
    // adulterações são indetectáveis por qualquer validador (ex.: R$ 100 -> R$ 900 nesta linha).
    // Por isso a Sentinela também orienta a conferir o beneficiário no app do banco.
    const linha = montarLinhaBancaria("341", 1500, 10000, "9".repeat(25));
    const adulterada = linha.replace(/0000010000$/, "0000020000");
    const r = analisarLinhaDigitavel(adulterada);
    assert.equal(r.valido, false);
    assert.ok(r.problemas.some((p) => p.includes("geral")));
  });

  it("detecta erro de digitação em um campo", () => {
    const linha = montarLinhaBancaria("104", 1500, 5000, "1".repeat(25));
    const trocada = linha.replace(/^(\d{4})\d/, "$15"); // altera o 5º dígito do 1º campo
    assert.equal(analisarLinhaDigitavel(trocada).valido, linha === trocada);
  });
});

describe("conta de consumo (arrecadação, 48 dígitos)", () => {
  const montar = (id: string, dv: (s: string) => number) => {
    const sem = id + "00000015000" + "0001" + "1".repeat(25);
    const barras = sem.slice(0, 3) + dv(sem) + sem.slice(3);
    return [0, 1, 2, 3].map((i) => barras.slice(i * 11, i * 11 + 11)).map((b) => b + dv(b)).join(" ");
  };
  it("valida energia (módulo 10) e telecom (módulo 11)", () => {
    const energia = analisarLinhaDigitavel(montar("836", mod10));
    const telecom = analisarLinhaDigitavel(montar("848", mod11Arrecadacao));
    assert.equal(energia.valido, true);
    assert.equal(telecom.valido, true);
    if (energia.tipo === "arrecadacao") assert.equal(energia.segmento, "Energia elétrica e gás");
    if (telecom.tipo === "arrecadacao") assert.equal(telecom.valor, 150);
  });
  it("recusa linha com tamanho errado", () => {
    assert.equal(analisarLinhaDigitavel("123").tipo, "desconhecido");
  });
});

describe("fator de vencimento", () => {
  it("usa a nova base de 22/02/2025 (fator 1000)", () => {
    assert.equal(vencimentoPorFator(1000, new Date("2025-03-01")), "2025-02-22");
  });
  it("sem vencimento quando o fator é zero", () => {
    assert.equal(vencimentoPorFator(0), null);
  });
});

describe("telefone", () => {
  it("identifica celular com DDD e estado", () => {
    const r = analisarTelefone("(11) 98765-4321");
    assert.equal(r.tipo, "celular");
    assert.equal(r.uf, "SP");
  });
  it("identifica fixo com +55", () => {
    const r = analisarTelefone("+55 (21) 3456-7890");
    assert.equal(r.tipo, "fixo");
    assert.equal(r.uf, "RJ");
  });
  it("alerta número estrangeiro e DDD inexistente", () => {
    assert.equal(analisarTelefone("+234 803 123 4567").tipo, "internacional");
    assert.ok(analisarTelefone("(20) 99999-1234").alertas.some((a) => a.includes("DDD 20")));
  });
  it("reconhece 0800 e números de capitais", () => {
    assert.match(analisarTelefone("0800 726 0101").tipo, /0800/);
    assert.match(analisarTelefone("4004-4828").tipo, /4004/);
  });
});
