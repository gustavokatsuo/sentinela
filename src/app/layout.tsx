import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Sentinela: o agente que investiga golpes por você",
  description:
    "Cole a mensagem suspeita ou envie o print. A Sentinela confere CNPJ, link e chave Pix em fontes oficiais e diz, com provas, se é golpe.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col bg-[#0b0f14] text-slate-100">{children}</body>
    </html>
  );
}
