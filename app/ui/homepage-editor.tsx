"use client";

import Link from "next/link";
import { ArrowDown, ArrowUp, LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { HomeItem, HomeSection } from "../../lib/homepage";
import { send } from "./forms";
import { compressUpload } from "./upload-compression";

function imagePath(item:HomeItem) {
  return "/api/homepage-media/"+item.id+"?v="+item.revision;
}

export function HomepageList({items,path}:{items:HomeItem[];path:string}) {
  const router = useRouter();
  const [busy,setBusy] = useState("");
  const [error,setError] = useState("");
  async function change(item:HomeItem,action:string,neighbor?:HomeItem) {
    if (busy) return;
    setError("");
    setBusy(item.id);
    const form = new FormData();
    form.set("id",item.id);
    form.set("revision",String(item.revision));
    form.set("section",item.section);
    form.set("action",action);
    if (neighbor) {
      form.set("neighbor",neighbor.id);
      form.set("neighborRevision",String(neighbor.revision));
    }
    try {
      await send("homepage",form);
      router.refresh();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not update this entry. Try again.");
    } finally {
      setBusy("");
    }
  }
  return <>
    {error && <p role="alert" className="notice error">{error}</p>}
    <ul className="panel homepage-list">
      {items.map((item,index)=><li key={item.id}>
        <img src={imagePath(item)} alt=""/>
        <div className="homepage-name">
          <strong>{item.title||item.alt}</strong>
          <small>{item.visible?"Visible":"Hidden"}</small>
        </div>
        <div className="homepage-row-actions">
          <button className="icon-button" aria-label="Move up" disabled={!!busy||index===0}
            onClick={()=>change(item,"up",items[index-1])}><ArrowUp size={18}/></button>
          <button className="icon-button" aria-label="Move down" disabled={!!busy||index===items.length-1}
            onClick={()=>change(item,"down",items[index+1])}><ArrowDown size={18}/></button>
          <button className="text-link" disabled={!!busy} onClick={()=>change(item,item.visible?"hide":"show")}>
            {busy===item.id ? <LoaderCircle size={18} className="spin"/> : item.visible?"Hide":"Show"}
          </button>
          <Link className="text-link" href={path+"/"+item.id}>Edit</Link>
        </div>
      </li>)}
      {!items.length && <li>No entries in this section.</li>}
    </ul>
  </>;
}

export function HomepageEditor({section,item}:{section:HomeSection;item?:HomeItem}) {
  const router = useRouter();
  const [error,setError] = useState("");
  const [progress,setProgress] = useState("");
  const slider = section==="slider";
  const path = "/portal/homepage/"+section;
  async function save(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (progress) return;
    const action = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") || "save";
    if (action==="delete" && !window.confirm("Permanently remove this entry from the homepage?")) return;
    const form = new FormData(event.currentTarget);
    form.set("action",action);
    form.set("section",section);
    if (item) {
      form.set("id",item.id);
      form.set("revision",String(item.revision));
    }
    const photo = form.get("photo");
    setError("");
    setProgress("Saving…");
    try {
      if (action==="delete") form.delete("photo");
      else if (photo instanceof File && photo.size) {
        if (photo.size>8*1024*1024) throw new Error("Choose an image up to 8 MiB.");
        setProgress("Preparing "+photo.name);
        form.set("photo",await compressUpload(photo,"photo",()=>{}));
        setProgress("Uploading "+photo.name);
      }
      await send("homepage",form);
      router.replace(path);
      router.refresh();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not save. Try again.");
      setProgress("");
    }
  }
  return <form className="panel stack news-editor" onSubmit={save}>
    {item && <img className="homepage-preview" src={imagePath(item)} alt={item.alt}/>}
    <label className="field">{item?"Replace image":"Image"} (JPEG, PNG or WebP, up to 8 MiB)
      <input type="file" required={!item} name="photo" accept="image/jpeg,image/png,image/webp"/>
    </label>
    <label className="field">{slider?"Caption in English (optional)":"Organization name"}
      <input name="title" required={!slider} maxLength={140} defaultValue={item?.title}/>
    </label>
    {slider && <>
      <label className="field">Caption in Bangla (optional)
        <input name="bangla" lang="bn" maxLength={140} defaultValue={item?.bangla}/>
      </label>
      <label className="field">Image description
        <input name="alt" maxLength={300} defaultValue={item?.alt}/>
      </label>
      <label className="check-field"><input type="checkbox" name="contain" defaultChecked={item?.contain}/>
        Show the full image without cropping
      </label>
    </>}
    <label className="field">Link (optional)
      <input name="href" maxLength={2048} placeholder="https://example.org or /membership" defaultValue={item?.href}
        onChange={()=>setError("")}/>
    </label>
    <label className="check-field"><input type="checkbox" name="visible" defaultChecked={item?.visible??true}/>
      Show on homepage
    </label>
    {error && <p role="alert" className="notice error">{error}</p>}
    <div className="actions">
      <button type="submit" className="btn" value="save" disabled={!!progress}>Save changes</button>
      <Link className="text-link" href={path}>Cancel</Link>
      {item && <button type="submit" formNoValidate className="text-link" value="delete" disabled={!!progress}>Delete</button>}
    </div>
    {progress && <p role="status"><LoaderCircle className="spin" size={18} aria-hidden="true"/> {progress}</p>}
  </form>;
}
