import { homeItems, type HomeItem } from "../lib/homepage";
import { HomepageSlider } from "./ui/homepage-slider";
import Link from "next/link";
import { ArrowUpRight, ArrowRight } from "lucide-react";
import { currentAccount } from "../lib/auth";
import { stories } from "../lib/news";
import { ServiceCards, T } from "./ui/common";
import { PublicFrame } from "./ui/public";
import { StoryList } from "./ui/stories";

function Organizations({items,partners=false}:{items:HomeItem[];partners?:boolean}) {
  if (!items.length) return null;
  return <section className="site-width home-organizations">
    <div className="section-heading">
      <h2>{partners ? <T en="Partners" bn="অংশীদার"/> : <T en="Featured Members" bn="নির্বাচিত সদস্য"/>}</h2>
      {!partners && <Link className="text-link" href="/association/all-member-list">
        <T en="All members" bn="সব সদস্য"/><ArrowUpRight size={16}/>
      </Link>}
    </div>
    <ul className="organization-grid">{items.map(item=>{
      const logo = <img loading="lazy" src={"/api/homepage-media/"+item.id+"?v="+item.revision} alt={item.title}/>;
      return <li key={item.id}>{item.href ? <a href={item.href} referrerPolicy="no-referrer">{logo}</a> : logo}</li>;
    })}</ul>
  </section>;
}

export default async function HomePage() {
  const [account,items,entries] = await Promise.all([currentAccount(),stories(3),homeItems()]);
  const slides = entries.filter(item=>item.section==="slider");
  const actions = <div className="actions">
    <Link className="btn" href="#services"><T en="Member services" bn="সদস্যসেবা"/><ArrowRight size={17}/></Link>
    {account?.kind!=="member" && <Link className="btn btn-outline" href="/membership"><T en="Become a member" bn="সদস্য হোন"/></Link>}
  </div>;
  return <PublicFrame>
    {slides.length ? <HomepageSlider slides={slides}>{actions}</HomepageSlider> :
      <section className="site-width home-intro">
        <h1><T en="Bangladesh’s craft community" bn="বাংলাদেশের হস্তশিল্পের মানুষ"/></h1>
        {actions}
      </section>}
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
    <Organizations items={entries.filter(item=>item.section==="members")}/>
    {items.length>0 && <section className="site-width home-stories">
      <div className="section-heading">
        <h2><T en="News & Events" bn="সংবাদ ও অনুষ্ঠান"/></h2>
        <Link href="/news-events" className="text-link"><T en="View all" bn="সব দেখুন"/><ArrowRight size={16}/></Link>
      </div>
      <StoryList items={items}/>
    </section>}
    <Organizations partners items={entries.filter(item=>item.section==="partners")}/>
  </PublicFrame>;
}
