import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, BadgeCheck, Flower2, MapPin, ShieldCheck, UsersRound } from "lucide-react";
import { currentAccount } from "../lib/auth";
import { ServiceCards, T } from "./ui/common";
import { PublicFrame } from "./ui/public";

export default async function HomePage() {
  const account = await currentAccount();
  return <PublicFrame>
    <section className="hero">
      <div className="site-width hero-inner">
        <div className="hero-copy">
          <p className="eyebrow"><Flower2 size={17} aria-hidden="true"/><T en="Banglacraft member portal" bn="বাংলাক্রাফট সদস্য পোর্টাল"/></p>
          <h1><T en="Member services" bn="সদস্যসেবা"/><br/><em><T en="for Bangladesh’s" bn="বাংলাদেশের"/></em><br/><T en="craft industry." bn="হস্তশিল্প খাতের জন্য।"/></h1>
          <p className="hero-lead"><T en="Apply for membership, request export certificates, and manage your Banglacraft membership online." bn="সদস্যপদের আবেদন, রপ্তানি সনদের অনুরোধ এবং সদস্যপদ ব্যবস্থাপনা করুন অনলাইনে।"/></p>
          <div className="actions"><Link className="btn" href="#services"><T en="View services" bn="সেবাসমূহ দেখুন"/></Link>
            {account?.kind !== "member" && <Link className="btn btn-outline" href="/membership"><T en="Become a member" bn="সদস্য হোন"/></Link>}</div>
        </div>
        <div className="hero-art" aria-label="Handicrafts from Bangladesh">
          <div className="art-grid" aria-hidden="true"/>
          <figure className="art-main"><Image src="/brand/baskets.webp" alt="Three handwoven baskets in graduated sizes" fill priority sizes="(max-width: 640px) 70vw, 440px"/></figure>
          <figure className="art-small"><Image src="/brand/terracotta.webp" alt="Handcrafted terracotta pitcher" fill sizes="184px" priority/></figure>
          <div className="art-caption"><MapPin aria-hidden="true" size={14}/><T en="Crafted in Bangladesh" bn="বাংলাদেশে তৈরি"/></div>
        </div>
      </div>
    </section>
    <section className="site-width services-section" id="services">
      <div className="section-heading"><div><h2><T en="Member services" bn="সদস্যসেবা"/></h2><p><T en="Find the right certificate for your business or shipment." bn="আপনার ব্যবসা বা রপ্তানি চালানের জন্য প্রয়োজনীয় সনদ খুঁজুন।"/></p></div><Link className="text-link" href="/portal/sign-in"><T en="Sign in to track a request" bn="আবেদনের অবস্থা দেখতে প্রবেশ করুন"/><ArrowUpRight size={16}/></Link></div>
      <ServiceCards/>
    </section>
    <section className="site-width bottom-grid">
      <div className="feature"><span className="feature-icon"><UsersRound size={23}/></span><div><h2><T en="Join Banglacraft" bn="বাংলাক্রাফটে যোগ দিন"/></h2><p><T en="Review membership categories, required documents and joining fees." bn="সদস্যপদের ধরন, প্রয়োজনীয় কাগজপত্র ও ভর্তি ফি দেখুন।"/></p><Link className="text-link" href="/membership"><T en="Membership requirements" bn="সদস্যপদের শর্তাবলি"/><ArrowUpRight size={15}/></Link></div></div>
      <div className="feature"><span className="feature-icon"><ShieldCheck size={23}/></span><div><h2><T en="Check a certificate" bn="সনদ যাচাই করুন"/></h2><p><T en="Confirm the company, member ID, and validity of a membership certificate." bn="সদস্যপদ সনদের প্রতিষ্ঠান, সদস্য নম্বর ও মেয়াদ যাচাই করুন।"/></p><Link className="text-link" href="/verify"><BadgeCheck size={17}/><T en="Verify a certificate" bn="সনদ যাচাই করুন"/></Link></div></div>
    </section>
  </PublicFrame>;
}
