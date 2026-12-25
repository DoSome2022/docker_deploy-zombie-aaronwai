import type { Metadata } from "next";
import { Josefin_Sans, Nunito } from "next/font/google";
import { siteSettings } from "@/lib/db.mjs";
import "./globals.css";

const display = Josefin_Sans({ subsets: ["latin"], weight: ["400", "600", "700"], variable: "--font-display" });
const body = Nunito({ subsets: ["latin"], weight: ["400", "600", "700"], style: ["normal", "italic"], variable: "--font-body" });

export async function generateMetadata(): Promise<Metadata> {
  const settings = await siteSettings();
  return {
    metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://aaronwai.com"),
    title: { default: settings.siteTitle, template: "%s" },
    description: settings.siteDescription,
    alternates: { types: { "application/rss+xml": "/feed/" } },
  };
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-Hant" suppressHydrationWarning>
      <body className={`${display.variable} ${body.variable}`} suppressHydrationWarning>{children}</body>
    </html>
  );
}
