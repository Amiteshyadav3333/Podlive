"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronDown, ExternalLink, Languages, Play, Radio } from "lucide-react";
import { detectLanguage, saveLanguage, type SupportedLanguage } from "@/lib/language";
import BrandLogo from "@/components/BrandLogo";
import WebsiteFeatures from "@/components/WebsiteFeatures";

const copy = {
  hi: {
    about: "परिचय", plans: "प्लान", projects: "PodLive के अन्य प्रोजेक्ट", signIn: "लॉग इन", signUp: "साइन अप",
    badge: "भारत का वीडियो शेयरिंग और लाइव पॉडकास्ट मंच", title: "वीडियो देखें।", titleAccent: "बातचीत में जुड़ें।",
    intro: "टेक्नोलॉजी, फिल्में, कॉमेडी, शिक्षा, फाइनेंस, गेमिंग, सामान्य ज्ञान, पॉडकास्ट, ब्लॉग और लाइव मनोरंजन—सब एक जगह।",
    start: "अभी शुरू करें", free: "मुफ़्त अकाउंट बनाएँ। प्रीमियम प्लान वैकल्पिक हैं।", what: "PodLive क्या है?",
    stage: "भारत की कहानियों, हुनर और बातचीत का डिजिटल मंच।", aboutBody: "PodLive वीडियो, लाइव पॉडकास्ट, सीखने वाले कंटेंट और कम्युनिटी के माध्यम से creators और viewers को जोड़ता है। मोबाइल, टैबलेट या ब्राउज़र से देखें, बनाएँ, लाइव जाएँ और अपना चैनल बढ़ाएँ।",
    founded: "संस्थापक Amitesh Kumar Yadav; सह-संस्थापक Adarsh Kumar और Aman Nawhar।", premium: "प्रीमियम प्लान", more: "ज़्यादा देखें। ज़्यादा बनाएँ।", payment: "मासिक प्लान। सुरक्षित सत्यापन के बाद ही भुगतान सक्रिय होगा।", choose: "चुनें", month: "महीना", faqTitle: "अक्सर पूछे जाने वाले सवाल", faqHeading: "सवाल? जवाब यहाँ है।"
  },
  en: {
    about: "About", plans: "Plans", projects: "Other Projects of PodLive", signIn: "Sign in", signUp: "Sign up",
    badge: "India-first video sharing and live podcast platform", title: "Watch videos.", titleAccent: "Join the conversation.",
    intro: "Technology, movies, comedy, education, finance, gaming, general knowledge, podcasts, blogs and live fun—all in one place.",
    start: "Get started", free: "Create a free account. Premium plans are optional.", what: "What is PodLive?",
    stage: "A digital stage for India’s stories, skills and conversations.", aboutBody: "PodLive connects creators and viewers through videos, live podcasts, learning content and communities. Watch, create, go live and grow your channel from a phone, tablet or browser.",
    founded: "Founded by Amitesh Kumar Yadav, with co-founders Adarsh Kumar and Aman Nawhar.", premium: "Premium plans", more: "Watch more. Create more.", payment: "Monthly plans. Payment activates only after secure verification.", choose: "Choose", month: "month", faqTitle: "Frequently asked questions", faqHeading: "Questions? Find answers here."
  }
} as const;

const faq = {
  hi: [["PodLive क्या है?", "PodLive भारत का वीडियो शेयरिंग और लाइव पॉडकास्ट प्लेटफॉर्म है, जहाँ लोग देख सकते हैं, सीख सकते हैं, content बना सकते हैं और community बढ़ा सकते हैं।"], ["PodLive की कीमत क्या है?", "पब्लिक वीडियो मुफ़्त देखें। Plus, Max और Pro के मासिक और वार्षिक प्लान उपलब्ध हैं।"], ["मैं कहाँ देख सकता हूँ?", "Supported मोबाइल, टैबलेट और desktop browser पर responsive player के साथ देखें।"], ["मैं क्या देख सकता हूँ?", "Technology, movies, comedy, education, finance, gaming, general knowledge, podcasts, blogs और creators के live conversations देखें।"], ["क्या PodLive बच्चों के लिए अच्छा है?", "सामान्य सेवा 13+ users के लिए है। नाबालिगों को guardian की अनुमति चाहिए और माता-पिता को viewing supervise करनी चाहिए।"]],
  en: [["What is PodLive?", "PodLive is an India-first video-sharing and live podcast platform where people can watch, learn, create and build communities."], ["How much does PodLive cost?", "Watch public videos for free. Plus, Max and Pro are available with monthly or annual billing."], ["Where can I watch?", "Watch with a responsive player on supported phones, tablets and desktop browsers."], ["What can I watch?", "Explore technology, movies, comedy, education, finance, gaming, general knowledge, podcasts, blogs and creators’ live conversations."], ["Is PodLive good for kids?", "The general service is for users aged 13+. Minors need guardian permission and parents should supervise viewing."]]
} as const;

const projects = [
  { name: "IndiaSearch", url: "https://indiasearch.site", hi: "भारतीय users के लिए बनाया गया AI voice search engine", en: "AI voice search engine designed for Indian users" },
  { name: "CHEETCHAT", url: "https://chat.indiasearch.site/", hi: "भारतीय users के लिए बनाया गया all-in-one app", en: "An all-in-one app designed for Indian users" },
  { name: "Arundhati App", url: "https://downloader.indiasearch.site/", hi: "भाषा की बाधा खत्म करने के लिए real-time language translator", en: "A real-time translator designed to remove language barriers" },
] as const;

export default function MarketingLanding() {
  const [language, setLanguage] = useState<SupportedLanguage>("en");
  const [openFaq, setOpenFaq] = useState(0);
  useEffect(() => {
    const timer = window.setTimeout(() => setLanguage(detectLanguage()), 0);
    return () => window.clearTimeout(timer);
  }, []);
  const text = copy[language];
  const chooseLanguage = (value: SupportedLanguage) => { saveLanguage(value); setLanguage(value); };
  return <div className="min-h-screen overflow-hidden bg-[#050505] text-white">
    <header className="sticky top-0 z-50 border-b border-white/10 bg-zinc-950/95 backdrop-blur-xl">
      <div className="mx-auto flex min-h-16 max-w-7xl items-center gap-2 px-4 sm:gap-4 sm:px-6">
        <Link href="/" className="mr-auto flex shrink-0 items-center" aria-label="PodLive home">
          <BrandLogo textClassName="hidden text-lg min-[380px]:inline" />
        </Link>
        <nav aria-label="PodLive overview" className="hidden items-center gap-5 text-sm font-semibold text-zinc-300 lg:flex">
          <a href="#about">{text.about}</a>
          <a href="#features">{language === "hi" ? "फ़ीचर" : "Features"}</a>
          <a href="#plans">{text.plans}</a>
          <a href="#faq">FAQ</a>
        </nav>
        <label className="relative shrink-0">
          <Languages aria-hidden="true" className="pointer-events-none absolute left-2 top-1/2 size-4 -translate-y-1/2 text-zinc-400" />
          <select aria-label="Language" value={language} onChange={(event) => chooseLanguage(event.target.value as SupportedLanguage)} className="min-h-11 rounded-lg border border-white/15 bg-zinc-900 pl-7 pr-1 text-xs">
            <option value="hi">हिन्दी</option><option value="en">English</option>
          </select>
        </label>
        <Link href="/login" className="inline-flex min-h-11 shrink-0 items-center rounded-lg px-1 text-xs font-bold sm:px-3 sm:text-sm">{text.signIn}</Link>
        <Link href="/register" className="inline-flex min-h-11 shrink-0 items-center rounded-lg bg-indigo-600 px-2 text-xs font-bold text-white sm:px-4 sm:text-sm">{text.signUp}</Link>
      </div>
      <nav aria-label="Explore PodLive" className="flex justify-center gap-4 border-t border-white/10 px-3 text-xs font-semibold text-zinc-300 lg:hidden">
        <a href="#about" className="inline-flex min-h-10 items-center">{text.about}</a>
        <a href="#features" className="inline-flex min-h-10 items-center">{language === "hi" ? "फ़ीचर" : "Features"}</a>
        <a href="#plans" className="inline-flex min-h-10 items-center">{text.plans}</a>
        <a href="#faq" className="inline-flex min-h-10 items-center">FAQ</a>
      </nav>
    </header>
    <main><section className="relative grid place-items-center px-5 py-14 sm:py-24 text-center"><div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_30%,rgba(220,38,38,.3),transparent_32%),radial-gradient(circle_at_20%_70%,rgba(124,58,237,.2),transparent_30%)]"/><div className="relative mx-auto max-w-5xl"><span className="inline-flex items-center gap-2 rounded-full border border-red-400/25 bg-red-500/10 px-4 py-2 text-xs font-bold text-red-200"><Radio className="size-4"/>{text.badge}</span><h1 className="mt-7 text-4xl font-black leading-[1.05] sm:text-6xl lg:text-8xl">{text.title} <span className="bg-gradient-to-r from-red-400 via-fuchsia-400 to-indigo-400 bg-clip-text text-transparent">{text.titleAccent}</span></h1><p className="mx-auto mt-6 max-w-3xl text-base leading-7 text-zinc-300 sm:text-xl">{text.intro}</p><div className="mt-9 flex flex-col justify-center gap-3 sm:flex-row"><Link href="/videos" className="inline-flex min-h-13 items-center justify-center gap-2 rounded-xl bg-red-600 px-7 font-black"><Play className="size-5 fill-current"/>{language === "hi" ? "वीडियो देखें" : "Watch videos"}</Link><Link href="/discover" className="inline-flex min-h-13 items-center justify-center rounded-xl border border-white/20 bg-white/10 px-7 font-bold">{language === "hi" ? "लाइव देखें" : "Browse live streams"}</Link></div></div></section>
      <section id="about" className="scroll-mt-32 border-t border-white/10 px-5 py-12 sm:py-16">
        <div className="mx-auto max-w-7xl">
          <h2 className="text-2xl font-black tracking-tight sm:text-4xl">{text.what}</h2>
          <p className="mt-4 max-w-3xl leading-7 text-zinc-300">{text.aboutBody}</p>
          <p className="mt-4 text-sm text-zinc-400">{text.founded}</p>
        </div>
      </section>
      <WebsiteFeatures language={language} />
      <section id="projects" className="px-5 py-20"><div className="mx-auto max-w-6xl"><h2 className="text-3xl font-black sm:text-5xl">{text.projects}</h2><div className="mt-8 grid gap-4 md:grid-cols-3">{projects.map(project=><a key={project.name} href={project.url} target="_blank" rel="noopener noreferrer" className="group rounded-3xl border border-white/10 bg-gradient-to-br from-white/[.06] to-transparent p-6 hover:border-red-400/30"><ExternalLink className="size-5 text-red-400"/><h3 className="mt-8 text-xl font-black">{project.name}</h3><p className="mt-3 text-sm leading-6 text-zinc-400">{project[language]}</p></a>)}</div></div></section>
      <section id="plans" className="scroll-mt-32 border-y border-white/10 bg-zinc-950 px-5 py-12 sm:py-16">
        <div className="mx-auto grid max-w-7xl gap-5 sm:grid-cols-[1fr_auto] sm:items-center">
          <div>
            <h2 className="text-2xl font-black tracking-tight sm:text-4xl">{text.premium}</h2>
            <p className="mt-3 max-w-2xl text-zinc-400">{language === "hi"
              ? "Plus, Max और Pro के मासिक और वार्षिक प्लान में लाइव स्ट्रीमिंग, वीडियो अपलोड और प्लेबैक की सुविधाएँ देखें।"
              : "Compare monthly and annual Plus, Max and Pro plans, including live streaming time, video upload limits and playback quality."}</p>
          </div>
          <Link href="/subscribe" className="inline-flex min-h-12 items-center justify-center rounded-xl bg-indigo-600 px-6 text-sm font-bold text-white hover:bg-indigo-500">
            {language === "hi" ? "प्लान की तुलना करें" : "Compare plans"}
          </Link>
        </div>
      </section>
      <section id="faq" className="scroll-mt-32 px-5 py-20"><div className="mx-auto max-w-3xl"><p className="text-xs font-black uppercase tracking-[.25em] text-indigo-400">{text.faqTitle}</p><h2 className="mt-4 text-3xl font-black sm:text-5xl">{text.faqHeading}</h2><div className="mt-9 space-y-3">{faq[language].map(([question,answer],index)=><article key={question} className="rounded-2xl border border-white/[.08] bg-zinc-950"><button aria-expanded={openFaq===index} onClick={()=>setOpenFaq(openFaq===index?-1:index)} className="flex w-full items-center justify-between gap-4 p-5 text-left font-bold"><span>{question}</span><ChevronDown className={`size-5 transition ${openFaq===index?"rotate-180":""}`}/></button>{openFaq===index&&<p className="border-t border-white/[.07] p-5 text-sm leading-7 text-zinc-400">{answer}</p>}</article>)}</div></div></section>
    </main><footer className="border-t border-white/[.08] px-5 py-10"><div className="mx-auto flex max-w-7xl gap-5 text-xs text-zinc-500"><p>© 2026 PodLive</p><Link className="ml-auto" href="/terms">Terms</Link><Link href="/privacy">Privacy</Link></div></footer>
  </div>;
}
