"use client";

import Link from "next/link";
import { LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { Story } from "../../lib/news";

import { send } from "./forms";
import { compressUpload } from "./upload-compression";

export function NewsEditor({item,today}:{item?:Story;today:string}) {
  const router = useRouter();
  const [error,setError] = useState("");
  const [progress,setProgress] = useState("");
  const [event,setEvent] = useState(!!item?.event_date);
  const hasImage = item?.has_photo || !!item?.images.length;
  async function save(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (progress) return;
    const button = (e.nativeEvent as SubmitEvent).submitter;
    const action = button?.getAttribute("value") || "draft";
    if (action==="delete" && !window.confirm("Delete this story and remove it from the website?")) return;
    setError("");
    const form = new FormData(e.currentTarget);
    form.set("action",action);
    const photo = form.get("photo");
    try {
      setProgress("Saving…");
      if (photo instanceof File && photo.size && action!=="delete") {
        if (photo.size>8*1024*1024) throw new Error("Choose a photo up to 8 MiB.");
        setProgress("Preparing "+photo.name);
        form.set("photo",await compressUpload(photo,"photo",()=>{}));
        setProgress("Uploading "+photo.name);
      }
      await send("news",form);
      router.push("/portal/news");
      router.refresh();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Unable to save. Try again.");
      setProgress("");
    }
  }
  return <>
    <Link className="text-link" href="/portal/news">All news and events</Link>
    <h1>{item ? "Edit story" : "Add news or event"}</h1>
    <form className="panel stack news-editor" onSubmit={save}>
      <input type="hidden" name="id" value={item?.id||""}/>
      <input type="hidden" name="revision" value={item?.revision||""}/>
      <label className="field">Title<input required name="title" maxLength={400} defaultValue={item?.title}/></label>
      <label className="field">Story in Bangla or English
        <textarea name="body" required rows={12} maxLength={40000} defaultValue={item?.body}/>
      </label>
      <div className="fields">
        <label className="field">Publication date<input type="date" name="day" required max={today} defaultValue={item?.day||today}/></label>
        <label className="check-field"><input type="checkbox" checked={event} onChange={e=>setEvent(e.target.checked)}/>This is an event</label>
        {event && <>
          <label className="field">Event date<input type="date" required name="eventDate" defaultValue={item?.event_date||""}/></label>
          <label className="field">Venue<input name="venue" maxLength={240} defaultValue={item?.venue}/></label>
        </>}
      </div>
      {hasImage && <div className="inline">
        <img width={120} alt={item?.photo_alt||""} src={item?.has_photo?"/api/news-media/"+item.id:"/api/resources/"+item?.images[0]}/>
        <label className="check-field"><input type="checkbox" name="remove"/>Remove existing images</label>
      </div>}
      <label className="field">{hasImage ? "Replace images" : "Cover photo"} (JPEG or PNG, up to 8 MiB)
        <input type="file" name="photo" accept="image/jpeg,image/png"/>
      </label>
      <label className="field">Image description<input name="alt" maxLength={400} defaultValue={item?.photo_alt}/></label>
      {item?.links.map((link,index)=><span key={index}>{link.text}</span>)}
      {error && <p role="alert" className="notice error">{error}</p>}
      <div className="actions">
        <button type="submit" className="btn" value="publish" disabled={!!progress}>{item?.published ? "Update published story" : "Publish"}</button>
        <button type="submit" className="btn btn-outline" value="draft" disabled={!!progress}>{item?.published ? "Unpublish and save draft" : "Save draft"}</button>
        {item && <button type="submit" formNoValidate className="text-link" value="delete" disabled={!!progress}>Delete</button>}
      </div>
      {progress && <p role="status"><LoaderCircle className="spin" size={18} aria-hidden="true"/> {progress}</p>}
    </form>
  </>;
}
