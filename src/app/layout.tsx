import type { Metadata, Viewport } from "next";
import { Cinzel, Inter } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { RecoveryCatcher } from "@/components/auth/recovery-catcher";
import { BrandFlight } from "@/components/layout/brand-flight";
import { PwaRegister } from "@/components/layout/pwa-register";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const cinzel = Cinzel({
  variable: "--font-cinzel",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Jigokubara-Gumi — Administrasi Organisasi",
    template: "%s | Jigokubara-Gumi",
  },
  description:
    "Sistem administrasi internal organisasi Jigokubara-Gumi untuk server FiveM Kotakita.",
  applicationName: "Jigokubara-Gumi",
  appleWebApp: {
    capable: true,
    title: "Jigokubara",
    statusBarStyle: "black-translucent",
  },
  icons: {
    apple: "/icons/icon-192.png",
  },
  robots: {
    index: false,
    follow: false,
  },
};

export const viewport: Viewport = {
  themeColor: "#0B0614",
  colorScheme: "dark",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="id"
      className={`dark ${inter.variable} ${cinzel.variable} h-full`}
      data-scroll-behavior="smooth"
      suppressHydrationWarning
    >
      <body className="flex min-h-full flex-col">
        <RecoveryCatcher />
        {children}
        <BrandFlight />
        <PwaRegister />
        <Toaster position="top-right" theme="dark" richColors closeButton />
      </body>
    </html>
  );
}