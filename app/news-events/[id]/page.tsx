import Link from "next/link";
import { notFound } from "next/navigation";
import { story } from "../../../lib/news";
import { PublicFrame } from "../../ui/public";
import { T } from "../../ui/common";
import { languageOf, StoryDate, StoryImage } from "../../ui/stories";

type Props = {params:Promise<{id:string}>};
export async function generateMetadata({params}:Props) {
  return {title:(await story((await params).id))?.title};
}
export default async function StoryPage({params}:Props) {
  const item = await story((await params).id);
  if (!item) notFound();
  return <PublicFrame><article className="site-width page-body story-body">
    <Link href="/news-events" className="text-link"><T en="All news and events" bn="সব সংবাদ ও অনুষ্ঠান"/></Link>
    <h1 lang={languageOf(item.title)}>{item.title}</h1>
    <StoryDate item={item}/>
    <StoryImage item={item} full/>
    {item.body!==item.title && <p lang={languageOf(item.body)} className="pre-line">{item.body}</p>}
    {item.links.map((link,index)=><p key={index}><a className="text-link" href={link.file?"/api/resources/"+link.file:link.href}>{link.text}</a></p>)}
  </article></PublicFrame>;
}
