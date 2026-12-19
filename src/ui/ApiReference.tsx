"use client";
import { useEffect, useRef } from "react";
import "swagger-ui-dist/swagger-ui.css";
import type { Shell } from "@/core/search";
import { TopBar } from "./shell/TopBar";

/** Swagger UI, prebuilt. It is large and needs the browser, so it loads only when this is shown. */
function SwaggerView({ spec }: { spec: Record<string, unknown> }) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // A node of its own for each run, so a second run never draws into the first one's.
    const mount = host.current!.appendChild(document.createElement("div"));
    mount.className = "swagger-mount";
    let gone = false;
    void import("swagger-ui-dist/swagger-ui-es-bundle").then(({ default: SwaggerUI }) => {
      // No validator badge: it would send this page's address to validator.swagger.io.
      if (!gone) SwaggerUI({ domNode: mount, spec, deepLinking: true, docExpansion: "list", supportedSubmitMethods: [], validatorUrl: null });
    });
    return () => {
      gone = true;
      mount.remove();
    };
  }, [spec]);

  return <div ref={host} className="swagger-host" />;
}

/** A service's OpenAPI contract, to read. "Try it out" is off: the contracts name no server to call. */
export function ApiReference({ crumbs, spec, shell }: { crumbs: { label: string; href: string }[]; spec: Record<string, unknown>; shell: Shell }) {
  return (
    <div className="app page">
      <TopBar crumbs={crumbs} hint="From the service's contracts/v<n>/api.openapi.yaml" shell={shell} />
      <main className="doc">
        <SwaggerView spec={spec} />
      </main>
    </div>
  );
}
