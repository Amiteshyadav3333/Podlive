"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { BookOpen, Loader2, Search, Star, Users } from "lucide-react";
import BrowseNavigation from "@/components/BrowseNavigation";
import { buildApiUrl } from "@/lib/api";
import type { CourseSummary } from "@/lib/models";

const categories = ["All", "Technology", "Business", "Education", "Music", "Fitness", "Language", "Design"];

export default function Marketplace() {
  const [courses, setCourses] = useState<CourseSummary[]>([]);
  const [category, setCategory] = useState("All");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const filter = category === "All" ? "" : `?category=${encodeURIComponent(category)}`;

    async function loadCourses() {
      try {
        const response = await fetch(buildApiUrl(`/api/courses${filter}`), { signal: controller.signal });
        if (!response.ok) throw new Error("Course request failed");
        const data = await response.json();
        if (!controller.signal.aborted) setCourses(data.courses || []);
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    void loadCourses();
    return () => controller.abort();
  }, [category, attempt]);

  const shown = courses.filter((course) =>
    `${course.title} ${course.instructor.display_name}`.toLowerCase().includes(query.trim().toLowerCase())
  );

  return (
    <div className="min-h-dvh bg-[#0f0f0f] text-white">
      <BrowseNavigation />
      <main className="browse-content mx-auto max-w-[1600px] px-4 pt-6 sm:px-6 md:pt-10 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight sm:text-4xl">Courses</h1>
            <p className="mt-2 text-sm text-zinc-400">Explore recorded courses and live classes from PodLive creators.</p>
          </div>
          <Link href="/dashboard/courses" className="inline-flex min-h-11 items-center rounded-full border border-white/15 px-4 text-sm font-semibold hover:bg-white/10">
            Teach on PodLive
          </Link>
        </div>
        <label className="relative mt-6 block max-w-md">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-400" />
          <input type="search" aria-label="Filter courses" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Filter by course or instructor" className="h-11 w-full rounded-full border border-white/15 bg-zinc-900 px-4 pl-10 text-base sm:text-sm" />
        </label>
        <div aria-label="Course categories" className="mt-4 flex gap-2 overflow-x-auto pb-3">
          {categories.map((item) => (
            <button key={item} aria-pressed={category === item} onClick={() => {
              if (category === item) return;
              setError(false);
              setLoading(true);
              setCategory(item);
            }} className="min-h-10 shrink-0 rounded-lg bg-white/10 px-4 text-sm font-medium hover:bg-white/15 aria-pressed:bg-white aria-pressed:text-black">
              {item}
            </button>
          ))}
        </div>

        <section aria-label="Course results" aria-busy={loading} className="pt-5">
          {loading ? (
            <div role="status" className="flex items-center justify-center gap-2 py-10 text-sm text-zinc-300">
              <Loader2 className="size-5 animate-spin" /> Loading courses
            </div>
          ) : error ? (
            <div role="status" className="rounded-2xl border border-white/10 p-6 text-sm text-zinc-300">
              <p>Courses couldn’t load.</p>
              <button className="mt-3 min-h-11 rounded-lg bg-white/10 px-4 font-semibold hover:bg-white/15" onClick={() => {
                setError(false);
                setLoading(true);
                setAttempt((value) => value + 1);
              }}>Try again</button>
            </div>
          ) : shown.length === 0 ? (
            <p role="status" className="rounded-2xl border border-white/10 p-6 text-sm text-zinc-300">No courses match your filters.</p>
          ) : (
            <div className="grid gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              {shown.map((course) => (
                <Link key={course.id} href={`/course/${course.slug}`} className="group min-w-0 rounded-xl">
                  <div className="relative grid aspect-video place-items-center overflow-hidden rounded-xl bg-zinc-900 ring-1 ring-white/10 group-hover:ring-indigo-400/60">
                    {course.thumbnail_url ? (
                      <Image unoptimized fill sizes="(max-width: 639px) 100vw, (max-width: 1023px) 50vw, 33vw" src={course.thumbnail_url} alt="" className="object-cover" />
                    ) : <BookOpen className="size-10 text-zinc-600" />}
                  </div>
                  <h2 className="mt-3 line-clamp-2 font-semibold group-hover:text-indigo-200">{course.title}</h2>
                  <p className="mt-1 truncate text-sm text-zinc-400">{course.instructor.display_name}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
                    <span className="flex items-center gap-1 text-amber-300"><Star className="size-3.5" />{course.rating_average || "New"}</span>
                    <span className="flex items-center gap-1"><Users className="size-3.5" />{course.enrollment_count}</span>
                    <span className="text-sm font-bold text-white">{course.price_amount ? `₹${(course.price_amount / 100).toLocaleString()}` : "Free"}</span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
