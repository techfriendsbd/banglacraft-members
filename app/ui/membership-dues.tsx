"use client";

import Link from "next/link";
import { useEffect, useId, useRef } from "react";
import { moneyLabel } from "../../lib/catalog";
import type { DuesLine } from "../../lib/membership-dues";

export function DuesBreakdown({lines}: {lines:DuesLine[]}) {
  return <dl className="fee-list">{lines.map(({year,amount})=><div key={year}>
    <dt>July {year-1} – June {year}</dt><dd>৳{moneyLabel(amount)}</dd>
  </div>)}</dl>;
}

export function DuesReminder({lines,year,upcoming,renewalHref,unverified,sessionKey}: {
  lines:DuesLine[];year:number;upcoming:number;renewalHref?:string;unverified:boolean;sessionKey?:string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  useEffect(()=>{
    const key = "membership-dues-"+sessionKey;
    if (!sessionKey || sessionStorage.getItem(key) || !dialog.current || dialog.current.open) return;
    sessionStorage.setItem(key,"shown");
    dialog.current.showModal();
  },[sessionKey]);
  const overdue = lines.filter(line=>line.year<year);
  const current = lines.filter(line=>line.year===year);
  return <dialog ref={dialog} className="membership-dues-dialog" aria-labelledby={title}>
    <div className="stack">
      <h2 id={title}>Membership dues</h2>
      {upcoming>0 && <><h3>Upcoming from July 1</h3><DuesBreakdown lines={[{year:year+1,amount:upcoming}]}/></>}
      {current.length>0 && <><h3>Current dues</h3><DuesBreakdown lines={current}/></>}
      {overdue.length>0 && <><h3>Long overdue</h3><DuesBreakdown lines={overdue}/></>}
      {unverified && <p>Contact the Secretariat to reconcile your historical records.</p>}
      <div className="actions">
        {renewalHref && <Link href={renewalHref} className="btn">Review and pay dues</Link>}
        <button type="button" className="btn btn-outline" onClick={()=>dialog.current?.close()}>Dismiss</button>
      </div>
    </div>
  </dialog>;
}
