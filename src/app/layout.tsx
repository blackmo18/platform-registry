import type { Metadata } from "next";
import { Red_Hat_Display, Red_Hat_Mono, Red_Hat_Text } from "next/font/google";
import "@xyflow/react/dist/style.css";
import "@/ui/theme.css";
import { reloadArchitecture } from "@/app/actions";
import { DevReload } from "@/ui/DevReload";

const display = Red_Hat_Display({ subsets: ["latin"], variable: "--f-display" });
const text = Red_Hat_Text({ subsets: ["latin"], variable: "--f-text" });
const mono = Red_Hat_Mono({ subsets: ["latin"], variable: "--f-mono" });

export const metadata: Metadata = {
  title: { default: "Platform Registry", template: "%s · Platform Registry" },
  description: "Architecture as code: platforms, services, features and functions, drawn from YAML.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${display.variable} ${text.variable} ${mono.variable}`}>
      <body>
        {children}
        {process.env.NODE_ENV === "development" && <DevReload reloadAction={reloadArchitecture} />}
      </body>
    </html>
  );
}
