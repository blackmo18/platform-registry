import { RouteView } from "@/app/_view/RouteView";

export default function Home() {
  return <RouteView route={Promise.resolve({ view: "home" })} />;
}
