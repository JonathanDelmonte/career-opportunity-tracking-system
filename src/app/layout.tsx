import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Farol", template: "%s · Farol" },
  description: "Plataforma pessoal de inteligência e automação de oportunidades profissionais e eventos.",
  robots: { index: false, follow: false },
  appleWebApp: { title: "Farol", statusBarStyle: "black" },
};

export const viewport: Viewport = {
  themeColor: "#07080a",
  colorScheme: "dark",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body>
        <div aria-hidden className="nav-progress" />
        {children}
      </body>
    </html>
  );
}
