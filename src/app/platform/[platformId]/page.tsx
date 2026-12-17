import type { Metadata } from "next";
import type { Route } from "@/core/page";
import { getPage, getParams } from "@/server/registry";
import { RouteView } from "@/app/_view/RouteView";

type Props = PageProps<"/platform/[platformId]">;
const route = (params: Props["params"]) => params.then((p): Route => ({ view: "platform", platform: p.platformId }));

export async function generateStaticParams() {
  return (await getParams()).platforms;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await getPage(await route(params)))?.overview.title };
}

export default function PlatformPage({ params }: Props) {
  return <RouteView route={route(params)} />;
}
