import type { MetadataRoute } from "next";
import { SITE } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  // Built once per deploy, so lastModified is the deploy date.
  return [{ url: SITE.url, lastModified: new Date() }];
}
