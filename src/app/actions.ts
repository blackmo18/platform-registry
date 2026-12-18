"use server";
import { updateTag } from "next/cache";
import { ARCHITECTURE_TAG } from "@/server/registry";

/** Expires every cached read of the architecture and re-renders the calling page. Dev only. */
export async function reloadArchitecture() {
  if (process.env.NODE_ENV !== "development") return;
  updateTag(ARCHITECTURE_TAG);
}
