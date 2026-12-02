"use client";

import Link from "next/link";
import { useState } from "react";
import { cardTestAmount, moneyLabel } from "../../lib/catalog";
import type { CheckoutMethod } from "../../lib/payments";
import { CheckoutForm } from "./forms";
import { FieldGroup } from "./form-validation";
import { Status } from "./common";

type Application = {
  id:string; reference:string; state:string; amount:number; payment_id:string | null; payment_stage:string | null; cardTest:boolean;
};

export function CashCart({ applications, method }: {applications:Application[];method:CheckoutMethod}) {
  const [selection,setSelection] = useState<Set<string> | null>(null);
  const cardTest = method === "sslcommerz" && applications.some(row => row.cardTest);
  const isPayable = (row:Application) => row.state === "payment" && !row.payment_id && (!cardTest || row.cardTest);
  const selected = applications.filter(row => isPayable(row) && (selection?.has(row.id) ?? true));
  const approvedTotal = selected.reduce((amount,row) => amount + row.amount,0);
  const total = cardTest ? cardTestAmount(approvedTotal) : approvedTotal;
  const hasPayable = applications.some(isPayable);
  const showSelection = method && hasPayable;

  function toggle(id:string, checked:boolean) {
    const next = new Set(selected.map(row => row.id));
    if (checked) next.add(id);
    else next.delete(id);
    setSelection(next);
  }

  const table = <div className="table-scroll"><table className="cart-table">
      <thead><tr>{showSelection && <th scope="col">Select</th>}<th scope="col">Application</th><th scope="col">Status</th><th scope="col">Approved charge</th></tr></thead>
      <tbody>{applications.map(row => <tr key={row.id}>
        {showSelection && <td>{isPayable(row) && <label className="cart-selection"><input type="checkbox" name="ids" value={row.id}
          aria-label={`Select application ${row.reference}`} checked={selection?.has(row.id) ?? true}
          onChange={event => toggle(row.id,event.currentTarget.checked)}/></label>}</td>}
        <th scope="row"><Link href={`/portal/request/${row.id}`}>{row.reference}</Link></th>
        <td><Status value={row.state}/>
          {row.payment_id && (["created","started","risk review"].includes(row.payment_stage || "") ?
            <small><Link href={`/portal/cart/payment/${row.payment_id}`}>View checkout</Link></small> : <small>Office receipt under review</small>)}
        </td>
        <td>{["payment","issuing"].includes(row.state) ? `৳${moneyLabel(row.amount)}` : "—"}</td>
      </tr>)}</tbody>
    </table></div>;

  return method && hasPayable ? <CheckoutForm method={method} amount={total} label={cardTest ? "Pay by card" : undefined}>
    <FieldGroup name="ids" legend="Applications to pay for" className="cart-checkout-options">{table}</FieldGroup>
    <div aria-live="polite" className="cart-total"><strong>{cardTest ? "Card test checkout total" : "Checkout total"}</strong><p className="amount">৳{moneyLabel(total)}</p></div>
  </CheckoutForm> : <>
    {table}
    {!method && hasPayable && <p className="muted">Contact the Secretariat to pay at the Banglacraft office.</p>}
  </>;
}
