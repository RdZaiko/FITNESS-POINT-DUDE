import type { Metadata } from "next";
import type { CSSProperties } from "react";
import "./globals.css";
import "./fitness-point-design.css";
import { gym } from "@/lib/gym-config";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? gym.siteUrl),
  title: `${gym.name} | Fitness & Training in New Delhi`,
  description: gym.description,
  alternates: { canonical: "/" },
  openGraph: {
    title: `${gym.name} | ${gym.tagline}`,
    description: gym.description,
    siteName: gym.name,
    type: "website",
    url: "/",
    images: [{ url: "/images/gym-hero.jpg", width: 1603, height: 981, alt: "Fitness Point Dude gym floor" }],
  },
  twitter: { card: "summary_large_image", title: `${gym.name} | ${gym.tagline}`, description: gym.description, images: ["/images/gym-hero.jpg"] },
  icons: { icon: "/fitness-mark.svg" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const brandStyle = {
    "--bg": gym.brandColors.background,
    "--white": gym.brandColors.text,
    "--red": gym.brandColors.accent,
  } as CSSProperties;
  return <html lang="en" style={brandStyle}><body>{children}</body></html>;
}
