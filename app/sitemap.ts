import type { MetadataRoute } from "next";
import { gym } from "@/lib/gym-config";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = process.env.NEXT_PUBLIC_SITE_URL ?? gym.siteUrl;
  const lastModified = new Date();
  return [
    { url: base, lastModified, changeFrequency: "monthly", priority: 1 },
    { url: `${base}/leaderboard`, lastModified, changeFrequency: "weekly", priority: 0.6 },
    { url: `${base}/challenges`, lastModified, changeFrequency: "weekly", priority: 0.6 },
  ];
}
