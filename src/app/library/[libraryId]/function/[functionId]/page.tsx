import type { Metadata } from "next";
import type { Route } from "@/core/page";
import { getPage, getParams } from "@/server/registry";
import { RouteView } from "@/app/_view/RouteView";

type Props = PageProps<"/library/[libraryId]/function/[functionId]">;
const route = (params: Props["params"]) => params.then((p): Route => ({ view: "function", owner: `lib/${p.libraryId}`, fn: p.functionId }));

export async function generateStaticParams() {
  const list = (await getParams()).libraryFunctions;
  return list.length ? list : [{ libraryId: "_", functionId: "_" }];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await getPage(await route(params)))?.overview.title };
}

export default function LibraryFunctionPage({ params }: Props) {
  return <RouteView route={route(params)} />;
}
