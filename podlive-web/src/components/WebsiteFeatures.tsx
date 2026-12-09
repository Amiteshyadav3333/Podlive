import Link from "next/link";
import {
  ArrowUpRight, BarChart3, BookOpen, Crown, Film, GraduationCap, ListVideo,
  Mic, Palette, Radio, Settings, UploadCloud, Users, Video,
} from "lucide-react";
import type { SupportedLanguage } from "@/lib/language";

const groups = [
  {
    title: { en: "Watch and connect", hi: "देखें और जुड़ें" },
    items: [
      { icon: Film, href: "/videos", en: ["Videos and replays", "Watch uploads and podcast replays by category. The player includes captions when available, speed controls and fullscreen."], hi: ["वीडियो और रीप्ले", "कैटेगरी के हिसाब से वीडियो और पॉडकास्ट रीप्ले देखें। प्लेयर में स्पीड, फुलस्क्रीन और उपलब्ध कैप्शन इस्तेमाल करें।"] },
      { icon: Radio, href: "/discover", en: ["Live streams", "Join live podcasts, chat with viewers and see who’s watching. Accept a host’s invitation to join the stage."], hi: ["लाइव स्ट्रीम", "लाइव पॉडकास्ट देखें, चैट करें और होस्ट का आमंत्रण स्वीकार करके स्टेज पर आएँ।"] },
      { icon: ListVideo, href: "/search", en: ["Search and community", "Find creators and videos. Follow channels, like and comment, share videos or save them to playlists."], hi: ["सर्च और कम्युनिटी", "क्रिएटर और वीडियो खोजें। चैनल फॉलो करें, लाइक या कमेंट करें, वीडियो शेयर करें या प्लेलिस्ट में सेव करें।"] },
      { icon: GraduationCap, href: "/courses", en: ["Courses and live classes", "Browse courses, watch lessons, join scheduled classes and access resources or certificates when offered."], hi: ["कोर्स और लाइव क्लास", "कोर्स खोजें, लेसन देखें, लाइव क्लास में भाग लें और उपलब्ध संसाधन या सर्टिफिकेट पाएँ।"] },
    ],
  },
  {
    title: { en: "Create and manage", hi: "बनाएँ और मैनेज करें" },
    items: [
      { icon: Mic, href: "/dashboard/setup", en: ["Host a live podcast", "Set up a stream, manage your stage and invite guests using their PodLive handles."], hi: ["लाइव पॉडकास्ट होस्ट करें", "स्ट्रीम सेट करें, स्टेज मैनेज करें और PodLive हैंडल से मेहमानों को बुलाएँ।"] },
      { icon: UploadCloud, href: "/dashboard/upload", en: ["Upload a video", "Add a title, category, description and thumbnail before publishing a video."], hi: ["वीडियो अपलोड करें", "वीडियो पब्लिश करने से पहले टाइटल, कैटेगरी, विवरण और थंबनेल जोड़ें।"] },
      { icon: Video, href: "/dashboard/recordings", en: ["Recordings and access", "Manage uploads and processed live replays, and set who can watch each video."], hi: ["रिकॉर्डिंग और एक्सेस", "अपलोड और लाइव रीप्ले मैनेज करें और तय करें कि वीडियो कौन देख सकता है।"] },
      { icon: Palette, href: "/dashboard/channel", en: ["Channel branding", "Update your channel’s name, description, avatar and banner."], hi: ["चैनल ब्रांडिंग", "चैनल का नाम, विवरण, प्रोफ़ाइल फ़ोटो और बैनर अपडेट करें।"] },
      { icon: BarChart3, href: "/dashboard/creator", en: ["Creator analytics", "Review channel activity and video performance from Creator Studio."], hi: ["क्रिएटर एनालिटिक्स", "क्रिएटर स्टूडियो से चैनल की गतिविधि और वीडियो का प्रदर्शन देखें।"] },
      { icon: Users, href: "/dashboard/audience", en: ["Audience", "View your channel’s audience activity from the Studio."], hi: ["ऑडियंस", "स्टूडियो में अपने चैनल की ऑडियंस की गतिविधि देखें।"] },
      { icon: Crown, href: "/dashboard/memberships", en: ["Channel memberships", "Set up membership tiers and configure access for channel members."], hi: ["चैनल मेंबरशिप", "मेंबरशिप टियर बनाएँ और सदस्यों के लिए एक्सेस तय करें।"] },
      { icon: BookOpen, href: "/dashboard/courses", en: ["Teach on PodLive", "Create courses and manage their lessons, resources and live classes."], hi: ["PodLive पर पढ़ाएँ", "कोर्स बनाएँ और लेसन, संसाधन और लाइव क्लास मैनेज करें।"] },
      { icon: Settings, href: "/dashboard/settings", en: ["Account and profile", "Manage your profile, account preferences and plan."], hi: ["अकाउंट और प्रोफ़ाइल", "अपनी प्रोफ़ाइल, अकाउंट की पसंद और प्लान मैनेज करें।"] },
    ],
  },
] as const;

export default function WebsiteFeatures({ language }: { language: SupportedLanguage }) {
  return (
    <section id="features" className="scroll-mt-32 border-y border-white/10 bg-[#101014] px-4 py-12 sm:px-6 sm:py-16">
      <div className="mx-auto max-w-7xl">
        <h2 className="text-3xl font-black tracking-tight sm:text-5xl">
          {language === "hi" ? "PodLive के फ़ीचर" : "Explore PodLive features"}
        </h2>
        {groups.map(({ title, items }, index) => (
          <div key={title.en} className="mt-9 sm:mt-12">
            <h3 className="text-xl font-bold sm:text-2xl">{title[language]}</h3>
            {index === 1 && <p className="mt-2 text-sm text-zinc-400">{language === "hi" ? "स्टूडियो के टूल इस्तेमाल करने के लिए लॉग इन करें।" : "Sign in to use Creator Studio tools."}</p>}
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {items.map(({ icon: Icon, href, ...content }) => {
                const [name, description] = content[language];
                return (
                  <Link key={href} href={index === 1 ? `/login?next=${encodeURIComponent(href)}` : href} className="group flex min-w-0 gap-4 rounded-2xl border border-white/10 bg-white/[.035] p-4 hover:border-indigo-400/50 hover:bg-indigo-400/10 sm:p-5">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-indigo-400/15 text-indigo-200">
                      <Icon aria-hidden="true" className="size-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h4 className="flex items-start justify-between gap-2 font-semibold">
                        {name}<ArrowUpRight aria-hidden="true" className="size-4 shrink-0 text-zinc-400 group-hover:text-indigo-200" />
                      </h4>
                      <p className="mt-1 text-sm leading-6 text-zinc-400">{description}</p>
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
