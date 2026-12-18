import type { Metadata } from "next";
import type { Route } from "@/core/page";
import { getPage, getParams } from "@/server/registry";
import { RouteView } from "@/app/_view/RouteView";

/** A function in a service library: platforms/<p>/services/<s>/libraries/<l>/functions/<fn>.yaml. */
type Props = PageProps<"/platform/[platformId]/service/[serviceId]/library/[libraryId]/function/[functionId]">;
const route = (params: Props["params"]) =>
  params.then((p): Route => ({ view: "function", owner: `${p.platformId}/${p.serviceId}/lib/${p.libraryId}`, fn: p.functionId }));

export async function generateStaticParams() {
  const list = (await getParams()).serviceLibraryFunctions;
  return list.length ? list : [{ platformId: "_", serviceId: "_", libraryId: "_", functionId: "_" }];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await getPage(await route(params)))?.overview.title };
}

export default function ServiceLibraryFunctionPage({ params }: Props) {
  return <RouteView route={route(params)} />;
}
