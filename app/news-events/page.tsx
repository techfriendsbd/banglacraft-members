import { PublicFrame } from "../ui/public";
import Link from "next/link";
import { T } from "../ui/common";
import { StoryList } from "../ui/stories";
import { stories } from "../../lib/news";

export const metadata = {title:"News & Events"};
export default async function NewsPage({searchParams}:{searchParams:Promise<{page?:string}>}) {
  const number = Number((await searchParams).page);
  const page = Number.isSafeInteger(number) && number>0 && number<=100000 ? number : 1;
  const items = await stories(13,false,(page-1)*12);
  return <PublicFrame><section className="site-width page-body news-page">
    <h1><T en="News & Events" bn="সংবাদ ও অনুষ্ঠান"/></h1>
    <StoryList items={items.slice(0,12)}/>
    <nav className="pager" aria-label="News pages">
      {page>1 && <Link className="text-link" href={"?page="+(page-1)}><T en="Previous" bn="আগের পৃষ্ঠা"/></Link>}
      {items.length>12 && <Link className="text-link" href={"?page="+(page+1)}><T en="Next" bn="পরের পৃষ্ঠা"/></Link>}
    </nav>
  </section></PublicFrame>;
}
