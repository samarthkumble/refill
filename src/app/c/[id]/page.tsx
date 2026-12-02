import type { Metadata } from "next";
import Console from "@/components/Console";

export const metadata: Metadata = { title: "Refill · clinic console" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Console id={id} />;
}
