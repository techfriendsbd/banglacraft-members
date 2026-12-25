import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { check, hasRole, isoDate, query, type Account } from "./db";
import { documentMime, validDate } from "./field-validation";

export type Story = {
  id:string;
  title:string;
  body:string;
  day:string;
  event_date:string|null;
  venue:string;
  published:boolean;
  revision:number;
  images:string[];
  links:{text:string;href?:string;file?:string}[];
  photo_alt:string;
  has_photo:boolean;
};

const fields = `id,title,body,day::text,event_date::text,venue,published,revision,
  images,links,photo_alt,photo is not null as has_photo`;

export async function stories(limit:number, editor = false, offset = 0) {
  return query<Story>(`select ${fields} from news where not deleted and (published or $1)
    order by day desc,id desc limit $2 offset $3`,[editor,limit,offset]);
}

export async function story(id:string, editor = false) {
  const [row] = await query<Story>(`select ${fields} from news where id=$1 and not deleted and (published or $2)`,[id,editor]);
  return row;
}

export async function saveStory(account:Account, form:FormData) {
  check(hasRole(account,"admin"),"Only Back Office Admins can manage news and events.",403);
  const value = (field:string) => String(form.get(field) ?? "").trim();
  const id = value("id");
  const revision = Number(value("revision"));
  const action = value("action");
  check(["draft","publish","delete"].includes(action),"Choose a publishing action.");
  if (id) check(Number.isSafeInteger(revision) && revision>0,"Reload this story before editing.");
  if (action==="delete") {
    check(!!id,"Select a story to delete.");
    const rows = await query(`update news set deleted=true,published=false,title='',body='',venue='',event_date=null,
      images='{}',links='[]',photo=null,photo_mime=null,photo_alt='',revision=revision+1,updated_by=$3
      where id=$1 and revision=$2 and not deleted returning id`,[id,revision,account.id]);
    check(rows.length>0,"This story has changed. Reload the page.",409);
    return {id};
  }
  const title = value("title");
  const body = value("body");
  const day = value("day");
  const eventDate = value("eventDate");
  const venue = value("venue");
  const alt = value("alt");
  check(title.length>0 && title.length<=400,"Enter a title of up to 400 characters.");
  check(body.length>0 && body.length<=40000,"Enter up to 40,000 characters of content.");
  check(validDate(day) && day<=isoDate(),"Choose a publication date up to today.");
  check(!eventDate || validDate(eventDate),"Choose a valid event date.");
  check(venue.length<=240 && alt.length<=400,"Shorten the venue or image description.");
  const file = form.get("photo");
  const remove = form.has("remove");
  let photo:Buffer|null = null;
  let mime = "";
  if (file instanceof File && file.size) {
    check(file.size<=8*1024*1024,"Choose a photo up to 8 MiB.");
    photo = Buffer.from(await file.arrayBuffer());
    mime = documentMime(photo);
    check(["image/png","image/jpeg"].includes(mime),"Choose a JPEG or PNG image.");
    try {
      await sharp(photo,{limitInputPixels:24000000}).raw().toBuffer();
    } catch {
      check(false,"Choose a readable image with at most 24 million pixels.");
    }
  }
  const values = [title,body,day,eventDate||null,eventDate?venue:"",action==="publish",photo,mime||null,alt,account.id];
  if (!id) {
    const newId = randomUUID();
    await query(`insert into news(title,body,day,event_date,venue,published,photo,photo_mime,photo_alt,updated_by,id)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,[...values,newId]);
    return {id:newId};
  }
  const rows = await query(`update news set title=$1,body=$2,day=$3,event_date=$4,venue=$5,published=$6,
    photo=case when $13 then $7 else photo end,photo_mime=case when $13 then $8 else photo_mime end,
    photo_alt=$9,updated_by=$10,revision=revision+1,images=case when $13 then '{}' else images end
    where id=$11 and revision=$12 and not deleted returning id`,[...values,id,revision,remove||!!photo]);
  check(rows.length>0,"This story has changed. Reload the page before saving.",409);
  return {id};
}
