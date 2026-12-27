import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { notFound } from "next/navigation";
import { homeItems, homeSections, type HomeSection } from "../../lib/homepage";
import { HomepageEditor, HomepageList } from "./homepage-editor";

export async function HomepageDesk({section="slider",entry}:{section?:string;entry?:string}) {
  if (!Object.hasOwn(homeSections,section)) notFound();
  const key = section as HomeSection;
  const items = await homeItems(key);
  const label = key==="slider" ? "slide" : key==="members" ? "member" : "partner";
  const path = "/portal/homepage/"+key;
  if (entry) {
    const item = items.find(row=>row.id===entry);
    if (!item && entry!=="new") notFound();
    return <>
      <Link className="text-link" href={path}>Back to {homeSections[key]}</Link>
      <h1>{item?"Edit":"Add"} {label}</h1>
      <HomepageEditor key={entry} section={key} item={item}/>
    </>;
  }
  return <>
    <div className="workspace-title">
      <div><h1>Homepage</h1><p>Changes appear on the website as soon as you save.</p></div>
      <a href="/" className="text-link" target="_blank" rel="noopener">View homepage <ArrowUpRight size={16}/></a>
    </div>
    <nav className="homepage-tabs" aria-label="Homepage sections">
      {Object.entries(homeSections).map(([id,name])=>
        <Link key={id} href={"/portal/homepage/"+id} aria-current={id===key?"page":undefined}>{name}</Link>)}
    </nav>
    <div className="section-heading">
      <h2>{homeSections[key]}</h2>
      <Link className="btn btn-small" href={path+"/new"}>Add {label}</Link>
    </div>
    <HomepageList key={key} items={items} path={path}/>
  </>;
}
