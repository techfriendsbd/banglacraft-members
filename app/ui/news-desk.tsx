import Link from "next/link";
import { notFound } from "next/navigation";
import { stories, story } from "../../lib/news";
import { isoDate } from "../../lib/db";
import { NewsEditor } from "./news-editor";

export async function NewsDesk({id}:{id?:string}) {
  if (id) {
    const item = id==="new" ? undefined : await story(id,true);
    if (id!=="new" && !item) notFound();
    return <NewsEditor item={item} today={isoDate()}/>;
  }
  const rows = await stories(10000,true);
  return <>
    <div className="workspace-title">
      <h1>News &amp; Events</h1>
      <Link href="/portal/news/new" className="btn">Add news or event</Link>
    </div>
    <div className="panel table-scroll">
      <table>
        <thead><tr><th>Title</th><th>Published on</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>{rows.map(item=><tr key={item.id}>
          <td lang={/[\u0980-\u09ff]/.test(item.title)?"bn":"en"}>{item.title}</td>
          <td>{item.published ? item.day : "—"}</td>
          <td>{item.published ? "Published" : "Draft"}</td>
          <td><Link href={"/portal/news/"+item.id}>Edit</Link>
            {item.published && <Link href={"/news-events/"+item.id}>View</Link>}</td>
        </tr>)}</tbody>
      </table>
      {!rows.length && <p className="empty">Add your first story or event.</p>}
    </div>
  </>;
}
