import type { Metadata } from "next";
import type { Route } from "@/core/page";
import { getPage, getParams } from "@/server/registry";
import { RouteView } from "@/app/_view/RouteView";

type Props = PageProps<"/platform/[platformId]/service/[serviceId]/function/[functionId]">;
const route = (params: Props["params"]) => params.then((p): Route => ({ view: "function", owner: `${p.platformId}/${p.serviceId}`, fn: p.functionId }));

export async function generateStaticParams() {
  const list = (await getParams()).serviceFunctions;
  return list.length ? list : [{ platformId: "_", serviceId: "_", functionId: "_" }];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await getPage(await route(params)))?.overview.title };
}

export default function ServiceFunctionPage({ params }: Props) {
  return <RouteView route={route(params)} />;
}
