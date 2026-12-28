import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowUpRight, Download } from "lucide-react";
import content from "../../../content/association.json";
import { PublicFrame } from "../../ui/public";
import { T, officeAddress } from "../../ui/common";
import { sections, publicPath } from "../../ui/sections";
import { languageOf } from "../../ui/stories";

type Block = {kind:string;text:string;links?:{text:string;href:string}[]};
const pages:Record<string,Block[]> = content;
type Props = {params:Promise<{slug:string}>};

function resolvePage(slug:string) {
  const section = sections.find(s=>s.slug===slug || s.pages.some(p=>p[0]===slug));
  if (!section) notFound();
  const page = section.pages.find(p=>p[0]===slug);
  return {section, en:page?.[1]||section.en, bn:page?.[2]||section.bn};
}
export async function generateMetadata({params}:Props) {
  const {slug} = await params;
  return {title:slug==="contact-us" ? "Contact" : resolvePage(slug).en};
}
function Contact() {
  return <section className="site-width page-body story-body">
    <h1><T en="Contact the Secretariat" bn="সচিবালয়ে যোগাযোগ"/></h1>
    <p>{officeAddress}</p>
    <p><a className="text-link" href="mailto:info@banglacraft.org">info@banglacraft.org</a></p>
    <p><a className="text-link" href="tel:+880241062526">+88-02-41062526</a></p>
    <a className="btn" href={"https://www.google.com/maps/search/?api=1&query="+encodeURIComponent("Banglacraft, "+officeAddress)}>
      <T en="Get directions" bn="অবস্থান দেখুন"/><ArrowUpRight size={16}/>
    </a>
  </section>;
}
function Reading({slug}:{slug:string}) {
  if (slug==="all-member-list" || slug==="exporter-list") return <>
    <p><T en="October 2026 edition" bn="অক্টোবর ২০২৬ সংস্করণ"/></p>
    <a className="btn" href={"/api/resources/"+slug}><Download size={18}/><T en="Open directory (PDF)" bn="তালিকা দেখুন (PDF)"/></a>
  </>;
  if (slug==="executive-committee" || slug==="export-data") {
    const label = slug==="export-data" ? "Export Promotion Bureau, Bangladesh · FY 2022–23" : "Board of Directors · 2025–27";
    const src = "/api/resources/"+(slug==="export-data"?"export-report0":"executive-committee0");
    return <><p>{label}</p><a href={src}><img src={src} alt={label}/></a></>;
  }
  const rows = pages[slug];
  if (!rows) notFound();
  if (slug==="team") return <div className="people">{rows.filter((_,i)=>i%2===0).map((person,i)=>
    <div key={i}><img src={"/api/resources/team"+i} alt=""/><div><h2>{person.text}</h2><p>{rows[2*i+1].text}</p></div></div>)}</div>;
  return <>
    {rows.map((row,i)=>{
      if (row.kind==="heading") return <h2 key={i}>{row.text}</h2>;
      return <p className={row.kind==="li"?"reading-list":undefined} key={i}>
        {row.text}
        {row.links?.map((link,n)=><a key={n} className="text-link" href={link.href}>{link.text}<ArrowUpRight size={14}/></a>)}
      </p>;
    })}
    {slug==="members-benefit" && <Link className="btn" href="/membership"><T en="Become a member" bn="সদস্য হোন"/></Link>}
  </>;
}
export default async function AssociationPage({params}:Props) {
  const {slug} = await params;
  if (slug==="contact-us") return <PublicFrame><Contact/></PublicFrame>;
  const {section,en,bn} = resolvePage(slug);
  const active = slug===section.slug ? section.pages[0][0] : slug;
  if (["membership","verify","#services"].includes(active)) notFound();
  return <PublicFrame><div className="site-width page-body association-layout">
    <nav aria-label={section.en}>
      <h2><T en={section.en} bn={section.bn}/></h2>
      {section.pages.map(([path,label,translation])=><Link key={path} href={publicPath(path)} aria-current={path===active?"page":undefined}>
        <T en={label} bn={translation}/>
      </Link>)}
    </nav>
    <article className="reading" lang={languageOf(pages[active]?.[0]?.text||"")}>
      {active==="presidents-message" && <img className="portrait" src="/api/resources/presidents-message0" alt="Belal Hossain"/>}
      <h1><T en={en} bn={bn}/></h1>
      <Reading slug={active}/>
    </article>
  </div></PublicFrame>;
}
