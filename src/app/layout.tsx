import type { Metadata } from "next";
import { Instrument_Sans, Noto_Sans_Kannada, Noto_Sans_Devanagari } from "next/font/google";
import "./globals.css";

const sans = Instrument_Sans({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
const kn = Noto_Sans_Kannada({ subsets: ["kannada"], variable: "--font-kn", display: "swap", weight: ["400", "600"] });
const hi = Noto_Sans_Devanagari({ subsets: ["devanagari"], variable: "--font-hi", display: "swap", weight: ["400", "600"] });

export const metadata: Metadata = {
  title: "Refill",
  description: "Agents that refill cancelled dental appointments over WhatsApp, without ever double-booking a chair.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${kn.variable} ${hi.variable}`}>
      <body>{children}</body>
    </html>
  );
}
