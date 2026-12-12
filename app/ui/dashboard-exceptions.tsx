"use client";

import { useState } from "react";
import Link from "next/link";
import { moneyLabel } from "../../lib/catalog";

type Exception = {issue:string; href:string; label:string; count:number; amount:number};

const colors:Record<string,string> = {
  recorded:"var(--chart-forest)",
  reviewed:"var(--chart-gold)",
  duplicate:"var(--chart-rust)",
  "refund due":"var(--chart-mint)",
  "risk review":"var(--chart-blue)",
  uncredited:"var(--chart-violet)",
};
const percent = new Intl.NumberFormat("en-BD",{style:"percent",maximumFractionDigits:1});

export function ExceptionChart({ items }: {items:Exception[]}) {
  const [metric,setMetric] = useState<"count"|"amount">("count");
  if (!items.length) return <p className="dashboard-empty">No payment exceptions to reconcile.</p>;

  const format = (value:number) => (metric==="amount" ? "৳" : "")+moneyLabel(value);
  const order = [...items].sort((a,b)=>b[metric]-a[metric] || a.label.localeCompare(b.label,"en"));
  const total = order.reduce((sum,item)=>sum+item[metric],0);
  let angle = 0;
  const slices = order.map(item=>{
    const color = colors[item.issue] ?? "var(--muted)";
    const share = total>0 ? item[metric]/total : 0;
    const start = angle;
    angle += share*100;
    return {...item,color,share,arc:`${color} ${start}% ${angle}%`};
  });
  const gradient = slices.filter(slice=>slice.share>0).map(slice=>slice.arc).join(", ");
  const summary = metric==="amount" ? `${format(total)} total` : `${format(total)} ${total===1 ? "exception" : "exceptions"}`;

  return <>
    <div className="dashboard-toggle" role="group" aria-label="Payment exceptions measure">
      <button type="button" aria-pressed={metric==="count"} onClick={()=>setMetric("count")}>Count</button>
      <button type="button" aria-pressed={metric==="amount"} onClick={()=>setMetric("amount")}>Amount</button>
    </div>
    <div className="dashboard-exception-breakdown">
      <figure className="dashboard-exception-figure">
        {total>0 && <div className="dashboard-exception-pie" role="img" aria-label={`Payment exceptions pie chart by ${metric}. ${summary}.`}
          style={{backgroundImage:`conic-gradient(${gradient})`}}/>}
        <figcaption>{total>0 ? summary : "No amounts recorded"}</figcaption>
      </figure>
      <ul className="dashboard-exception-legend" aria-label={`Exceptions by ${metric}`}>
        {slices.map(slice=><li key={slice.issue}>
          <Link href={slice.href} prefetch={false} className="dashboard-exception-category">
            <span className="dashboard-key" aria-hidden="true" style={{backgroundColor:slice.color}}/>
            <span>{slice.label}</span>
            <span className="dashboard-exception-value">
              <strong>{format(slice[metric])}</strong>
              {total>0 && <small>{slice.share>0 && slice.share<.001 ? "<0.1%" : percent.format(slice.share)}</small>}
            </span>
          </Link>
        </li>)}
      </ul>
    </div>
  </>;
}
