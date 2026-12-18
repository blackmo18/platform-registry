// The prebuilt Swagger UI bundle ships no types of its own. Only what ApiReference uses is declared.
declare module "swagger-ui-dist/swagger-ui-es-bundle" {
  export default function SwaggerUI(options: {
    domNode: HTMLElement;
    spec: Record<string, unknown>;
    deepLinking?: boolean;
    docExpansion?: "list" | "full" | "none";
    supportedSubmitMethods?: string[];
    validatorUrl?: string | null;
  }): unknown;
}
