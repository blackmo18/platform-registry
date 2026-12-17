import type { Metadata } from "next";
import type { Route } from "@/core/page";
import { getPage, getParams } from "@/server/registry";
import { RouteView } from "@/app/_view/RouteView";

type Props = PageProps<"/platform/[platformId]/service/[serviceId]">;
const route = (params: Props["params"]) => params.then((p): Route => ({ view: "service", platform: p.platformId, service: p.serviceId }));

export async function generateStaticParams() {
  return (await getParams()).services;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await getPage(await route(params)))?.overview.title };
}

export default function ServicePage({ params }: Props) {
  return <RouteView route={route(params)} />;
}
