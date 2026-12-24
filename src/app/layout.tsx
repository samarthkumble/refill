import type { Metadata, Viewport } from "next";
// One family in all three scripts, so a Kannada or Hindi reply is set as carefully as an English one.
import "@fontsource-variable/anek-latin/wght.css";
import "@fontsource-variable/anek-kannada/wght.css";
import "@fontsource-variable/anek-devanagari/wght.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Refill: finds a slot for urgent patients when the dental clinic is full",
  description: "An AI assistant for the front desk. It works out who could move, asks them on WhatsApp, and changes nothing until everyone has said yes.",
};
export const viewport: Viewport = { themeColor: "#F1F4F5" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
