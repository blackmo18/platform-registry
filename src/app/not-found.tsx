import { getShell } from "@/server/registry";
import { NotFoundView } from "@/ui/NotFoundView";

export default async function NotFound() {
  const shell = await getShell();
  return <NotFoundView shell={shell} />;
}
