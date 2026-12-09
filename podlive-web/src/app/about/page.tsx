import type { Metadata } from "next";
import MarketingLanding from "@/components/MarketingLanding";

export const metadata: Metadata = { title: "About PodLive", description: "Explore PodLive features, Creator Studio and subscription plans." };

export default function AboutPage() {
  return <MarketingLanding />;
}
