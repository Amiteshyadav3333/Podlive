"use client";

import { useSyncExternalStore } from "react";
import MarketingLanding from "@/components/MarketingLanding";
import VideoFeed from "@/components/VideoFeed";

function subscribe(onChange: () => void) {
  window.addEventListener("podlive-auth-change", onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener("podlive-auth-change", onChange);
    window.removeEventListener("storage", onChange);
  };
}

function readSession() {
  try {
    return Boolean(localStorage.getItem("accessToken"));
  } catch {
    return false;
  }
}
const readServerSession = () => false;

export default function HomePage() {
  const signedIn = useSyncExternalStore(subscribe, readSession, readServerSession);
  return signedIn ? <VideoFeed title="Home" /> : <MarketingLanding />;
}
