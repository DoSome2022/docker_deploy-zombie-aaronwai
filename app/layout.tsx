import type { Metadata } from "next";
import { Josefin_Sans, Nunito } from "next/font/google";
import "./globals.css";

const display = Josefin_Sans({ subsets: ["latin"], weight: ["400", "600", "700"], variable: "--font-display" });
const body = Nunito({ subsets: ["latin"], weight: ["400", "600", "700"], style: ["normal", "italic"], variable: "--font-body" });

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000"),
  title: { default: "Aaron 世界", template: "%s" },
  description: "Aaron 世界",
  alternates: { types: { "application/rss+xml": "/feed/" } },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-Hant">
      <body className={`${display.variable} ${body.variable}`}>{children}</body>
    </html>
  );
}
