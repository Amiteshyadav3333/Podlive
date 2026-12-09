import type { Metadata } from "next";
import VideoFeed from "@/components/VideoFeed";

export const metadata: Metadata = {
  title: "Watch videos | PodLive",
  description: "Browse public videos, podcast recordings and live streams on PodLive.",
};

export default function VideosPage() {
  return <VideoFeed publicBrowse />;
}
