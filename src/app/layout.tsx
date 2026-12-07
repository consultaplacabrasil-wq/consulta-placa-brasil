import type { Metadata } from "next";
import { Lexend } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { AnalyticsScripts } from "@/components/layout/analytics-scripts";
import { CookieConsentLoader } from "@/components/layout/cookie-consent-loader";
import { AuthProvider } from "@/components/providers/session-provider";
import "./globals.css";

const lexend = Lexend({
  variable: "--font-lexend",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://consultaplacabrasil.com"),
  title: {
    default: "Consulta Placa Brasil | Consultar Placa de Veículo",
    template: "%s | Consulta Placa Brasil",
  },
  description:
    "Consulte um veículo pela placa. Relatório com dados da base nacional (SENATRAN): características, situação, licenciamento, restrições, roubo/furto, leilão e recall.",
  keywords: [
    "consulta placa",
    "consultar placa",
    "consulta veicular",
    "consultar placa de veículo",
    "consultar placa de carro",
    "pesquisar placa de carro",
    "puxar placa de carro",
    "buscar placa",
    "consulta placa moto",
    "verificar placa",
    "relatório veicular",
    "roubo e furto",
    "leilão",
    "restrições do veículo",
    "recall",
    "consulta placa mercosul",
  ],
  authors: [{ name: "Consulta Placa Brasil" }],
  openGraph: {
    type: "website",
    locale: "pt_BR",
    url: "https://consultaplacabrasil.com",
    siteName: "Consulta Placa Brasil",
    title: "Consulta Placa Brasil | Consultar Placa de Veículo",
    description:
      "Consulte um veículo pela placa. Relatório com dados da base nacional (SENATRAN): características, situação, licenciamento, restrições, roubo/furto, leilão e recall.",
  },
  twitter: {
    card: "summary_large_image",
    title: "Consulta Placa Brasil | Consultar Placa de Veículo",
    description:
      "Consulte um veículo pela placa. Relatório com dados da base nacional (SENATRAN): características, situação, licenciamento, restrições, roubo/furto, leilão e recall.",
  },
  alternates: {
    canonical: "https://consultaplacabrasil.com",
  },
  icons: {
    icon: [
      { url: "/favicon-16x16.png?v=2", sizes: "16x16", type: "image/png" },
      { url: "/favicon-32x32.png?v=2", sizes: "32x32", type: "image/png" },
      { url: "/favicon-96x96.png?v=2", sizes: "96x96", type: "image/png" },
      { url: "/favicon.png?v=2", type: "image/png" },
    ],
    apple: [
      { url: "/apple-touch-icon.png?v=2", sizes: "180x180", type: "image/png" },
    ],
  },
  manifest: "/site.webmanifest",
  robots: {
    index: true,
    follow: true,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR">
      <head>
        <meta name="msapplication-TileColor" content="#FF4D30" />
        <meta name="theme-color" content="#FF4D30" />
        <AnalyticsScripts />
      </head>
      <body className={`${lexend.variable} font-sans antialiased`}>
        <AuthProvider>
          {children}
          <Toaster />
          <CookieConsentLoader />
        </AuthProvider>
      </body>
    </html>
  );
}
