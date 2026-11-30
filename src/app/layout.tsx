import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

const DESCRICAO =
  "Cole a mensagem suspeita ou envie o print. A Sentinela confere CNPJ, link, chave Pix, boleto e telefone em fontes oficiais e diz, com provas, se é golpe.";

export const metadata: Metadata = {
  metadataBase: new URL("https://sentinela-topaz.vercel.app"),
  title: "Sentinela: o agente que investiga golpes por você",
  description: DESCRICAO,
  openGraph: {
    title: "Sentinela: recebeu uma mensagem estranha? A Sentinela investiga.",
    description: DESCRICAO,
    locale: "pt_BR",
    type: "website",
  },
  twitter: { card: "summary_large_image" },
};

// Aplica as preferências de acessibilidade antes da primeira pintura (sem piscar).
const PREFERENCIAS = `(function(){try{var p=JSON.parse(localStorage.getItem("sentinela-prefs")||"{}");var r=document.documentElement;
r.dataset.tema=p.tema||(matchMedia("(prefers-color-scheme: light)").matches?"claro":"escuro");
if(p.contraste)r.dataset.contraste="alto";r.dataset.fonte=String(p.fonte||0);}catch(e){}})();`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="pt-BR"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: PREFERENCIAS }} />
      </head>
      <body className="min-h-full flex flex-col text-slate-100">{children}</body>
    </html>
  );
}
