import { RouteView } from "@/app/_view/RouteView";
import { homeRoute } from "@/server/registry";

/** The landscape. `?platforms=fees,student` opens those platforms up to their services; `&only=1` hides the ones they connect to. */
export default function Home({ searchParams }: PageProps<"/">) {
  return <RouteView route={searchParams.then(homeRoute)} />;
}
