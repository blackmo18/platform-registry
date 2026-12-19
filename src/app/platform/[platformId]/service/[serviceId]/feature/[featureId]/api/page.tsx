import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { LoadingView } from "@/app/_view/RouteView";
import { getApiDocument, getParams, getShell } from "@/server/registry";
import { ApiReference } from "@/ui/ApiReference";

type Props = PageProps<"/platform/[platformId]/service/[serviceId]/feature/[featureId]/api">;

export async function generateStaticParams() {
  return (await getParams()).features;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { platformId, serviceId, featureId } = await params;
  const api = await getApiDocument(platformId, serviceId, decodeURIComponent(featureId));
  return { title: api && `${api.feature} API` };
}

export default function ApiPage({ params }: Props) {
  return (
    <Suspense fallback={<LoadingView />}>
      <Resolved params={params} />
    </Suspense>
  );
}

async function Resolved({ params }: { params: Props["params"] }) {
  const { platformId, serviceId, featureId } = await params;
  const [api, shell] = await Promise.all([getApiDocument(platformId, serviceId, decodeURIComponent(featureId)), getShell()]);
  if (!api) notFound();
  const service = `/platform/${platformId}/service/${serviceId}`;
  const feature = `${service}/feature/${featureId}`;
  const crumbs = [
    { label: "Platforms", href: "/" },
    { label: api.platform, href: `/platform/${platformId}` },
    { label: api.service, href: service },
    { label: api.feature, href: feature },
    { label: "API reference", href: `${feature}/api` },
  ];
  return <ApiReference crumbs={crumbs} spec={api.spec} shell={shell} />;
}
