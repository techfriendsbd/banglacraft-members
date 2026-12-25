import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import type { Story } from "../../lib/news";
import { T } from "./common";

export const languageOf = (text:string) => /[\u0980-\u09ff]/.test(text) ? "bn" : "en";

export function StoryDate({item}:{item:Story}) {
  const date = item.event_date || item.day;
  const format = (locale:string) => new Intl.DateTimeFormat(locale,{dateStyle:"long",timeZone:"UTC"}).format(new Date(date));
  return <div className="story-date">
    {item.event_date && <><T en="Event" bn="অনুষ্ঠান"/> · </>}
    <time dateTime={date}><T en={format("en-GB")} bn={format("bn-BD")}/></time>
    {item.venue && <span> · {item.venue}</span>}
  </div>;
}

export function StoryImage({item,full=false}:{item:Story;full?:boolean}) {
  const sources = item.has_photo ? ["/api/news-media/"+item.id] : item.images.map(id=>"/api/resources/"+id);
  return (full ? sources : sources.slice(0,1)).map((src,index)=>
    <img key={src} src={src} alt={full && !index ? item.photo_alt : ""} loading={full && !index ? "eager" : "lazy"}/>);
}

export function StoryList({items}:{items:Story[]}) {
  return <div className="story-list">
    {items.map(item=><Link key={item.id} href={"/news-events/"+item.id}>
      <StoryImage item={item}/>
      <div><StoryDate item={item}/><h2 lang={languageOf(item.title)}>{item.title}</h2></div>
      <ArrowUpRight size={20} aria-hidden="true"/>
    </Link>)}
    {!items.length && <p><T en="No published stories yet." bn="এখনও কোনো সংবাদ প্রকাশিত হয়নি।"/></p>}
  </div>;
}
