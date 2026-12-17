import type { Metadata } from "next";
import { getFunctionCatalogue, getShell } from "@/server/registry";
import { FunctionCatalogue } from "@/ui/FunctionCatalogue";

export const metadata: Metadata = { title: "Functions" };

export default async function FunctionsPage() {
  const [catalogue, shell] = await Promise.all([getFunctionCatalogue(), getShell()]);
  return <FunctionCatalogue catalogue={catalogue} shell={shell} />;
}
