"use client";

import { useState } from "react";
import Link from "next/link";
import { moneyLabel } from "../../lib/catalog";

type Exception = {href:string; label:string; count:number; amount:number};

export function ExceptionChart({ items }: {items:Exception[]}) {
  const [metric,setMetric] = useState<"count"|"amount">("count");
  const order = [...items].sort((a,b)=>b[metric]-a[metric]);
  const max = Math.max(1,...order.map(item=>item[metric]));

  if (!items.length) return <p className="dashboard-empty">No payment exceptions to reconcile.</p>;

  return <>
    <div className="dashboard-toggle" role="group" aria-label="Payment exceptions measure">
      <button type="button" aria-pressed={metric==="count"} onClick={()=>setMetric("count")}>Count</button>
      <button type="button" aria-pressed={metric==="amount"} onClick={()=>setMetric("amount")}>Amount</button>
    </div>
    <ul className="dashboard-amount-list" aria-label={metric==="count" ? "Exceptions by count" : "Exceptions by amount"}>
      {order.map(item=><li key={item.href}>
        <Link href={item.href} prefetch={false} className="dashboard-amount-row">
          <span>{item.label}</span>
          <strong>{metric==="amount" ? "৳" : ""}{moneyLabel(item[metric])}</strong>
          <span className="dashboard-track" aria-hidden="true"><span className="dashboard-fill tone-amber" style={{width:`${item[metric]/max*100}%`}}/></span>
        </Link>
      </li>)}
    </ul>
  </>;
}
