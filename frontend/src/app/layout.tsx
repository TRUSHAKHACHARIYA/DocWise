import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans, Newsreader } from "next/font/google";
import "./globals.css";
import { ToastContainer } from "@/components/ui/Toast";
import { ThemeProvider } from "@/components/providers/ThemeProvider";
import AuthInitializer from "@/components/auth/AuthInitializer";

// Newsreader: a serif drawn for long-form reading, used for headings and
// quoted document text. IBM Plex Sans carries the interface.
const serif = Newsreader({
  variable: "--font-serif",
  subsets: ["latin"],
  style: ["normal", "italic"],
});

const sans = IBM_Plex_Sans({
  variable: "--font-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const mono = IBM_Plex_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
});

export const metadata: Metadata = {
  title: {
    default: "DocWise — Secure Multi-Document AI Workspace",
    template: "%s | DocWise",
  },
  description:
    "Grounded answers with citations across your document library. Multi-doc chat, 3-panel citation workspace, and document comparison for legal, compliance, and research teams.",
  keywords: [
    "document intelligence",
    "multi-document AI",
    "contract review",
    "RAG",
    "cited answers",
    "document comparison",
    "compliance",
  ],
  openGraph: {
    title: "DocWise — Secure Multi-Document AI Workspace",
    description:
      "Chat across your library with cited answers, verify sources in a 3-panel workspace, and compare documents side by side.",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${serif.variable} ${sans.variable} ${mono.variable} h-full antialiased`}
    >
      <head>
        <link rel="manifest" href="/manifest.json" />
        <meta name="theme-color" content="#16203a" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <meta name="apple-mobile-web-app-title" content="DocWise" />
      </head>
      <body className="min-h-full flex flex-col bg-[var(--cream)] text-[var(--ink)] transition-colors duration-300">
        <ThemeProvider
          attribute="class"
          defaultTheme="light"
          enableSystem
          disableTransitionOnChange
        >
          <AuthInitializer />
          {children}
          <ToastContainer />
        </ThemeProvider>
      </body>
    </html>
  );
}
