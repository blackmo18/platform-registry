import type { Metadata } from "next";
import type { Route } from "@/core/page";
import { getPage, getParams } from "@/server/registry";
import { RouteView } from "@/app/_view/RouteView";

type Props = PageProps<"/platform/[platformId]/service/[serviceId]/feature/[featureId]">;
const route = (params: Props["params"]) => params.then((p): Route => ({ view: "feature", platform: p.platformId, service: p.serviceId, feature: decodeURIComponent(p.featureId) }));

export async function generateStaticParams() {
  return (await getParams()).features;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await getPage(await route(params)))?.overview.title };
}

export default function FeaturePage({ params }: Props) {
  return <RouteView route={route(params)} />;
}
