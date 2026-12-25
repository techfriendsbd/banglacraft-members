import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, ArrowRight } from "lucide-react";
import { currentAccount } from "../lib/auth";
import { stories } from "../lib/news";
import { ServiceCards, T } from "./ui/common";
import { PublicFrame } from "./ui/public";
import { StoryList } from "./ui/stories";

export default async function HomePage() {
  const [account,items] = await Promise.all([currentAccount(),stories(3)]);
  return <PublicFrame>
    <section className="hero association-hero">
      <div className="site-width hero-inner">
        <div className="hero-copy">
          <h1><T en="Bangladesh’s craft community" bn="বাংলাদেশের হস্তশিল্পের মানুষ"/></h1>
          <p className="hero-lead"><T
            en="Since 1979, Banglacraft has brought together the people who make, design and export handicrafts across Bangladesh."
            bn="১৯৭৯ সাল থেকে বাংলাক্রাফট সারা দেশের হস্তশিল্প প্রস্তুতকারক, নকশাবিদ ও রপ্তানিকারকদের একত্র করছে।"/></p>
          <div className="actions">
            <Link className="btn" href="#services"><T en="Member services" bn="সদস্যসেবা"/><ArrowRight size={17}/></Link>
            {account?.kind!=="member" && <Link className="btn btn-outline" href="/membership"><T en="Become a member" bn="সদস্য হোন"/></Link>}
          </div>
        </div>
        <div className="hero-art">
          <figure className="art-main"><Image src="/brand/baskets.webp" alt="Handwoven baskets" fill priority sizes="(max-width: 700px) 70vw, 440px"/></figure>
          <figure className="art-small"><Image src="/brand/terracotta.webp" alt="Terracotta pitcher" fill sizes="184px" priority/></figure>
        </div>
      </div>
    </section>
    <section className="site-width services-section" id="services">
      <div className="section-heading">
        <h2><T en="Member services" bn="সদস্যসেবা"/></h2>
        <Link className="text-link" href="/verify"><T en="Verify a certificate" bn="সনদ যাচাই করুন"/><ArrowUpRight size={16}/></Link>
      </div>
      <ServiceCards/>
    </section>
    <section className="site-width association-links">
      <Link href="/association/about"><T en="About Banglacraft" bn="বাংলাক্রাফট পরিচিতি"/><ArrowRight size={18}/></Link>
      <Link href="/association/all-member-list"><T en="Member directory" bn="সদস্য তালিকা"/><ArrowRight size={18}/></Link>
      <Link href="/association/export-readiness-tool"><T en="Export readiness guide" bn="রপ্তানি প্রস্তুতি"/><ArrowRight size={18}/></Link>
      <a href="https://www.youtube.com/watch?v=ExGre5lObZ0"><T en="Watch the documentary" bn="প্রামাণ্যচিত্র দেখুন"/><ArrowUpRight size={18}/></a>
    </section>
    {items.length>0 && <section className="site-width home-stories">
      <div className="section-heading">
        <h2><T en="News & Events" bn="সংবাদ ও অনুষ্ঠান"/></h2>
        <Link href="/news-events" className="text-link"><T en="View all" bn="সব দেখুন"/><ArrowRight size={16}/></Link>
      </div>
      <StoryList items={items}/>
    </section>}
  </PublicFrame>;
}
