"use client";

import { useId, useRef, useState } from "react";
import { X } from "lucide-react";
import { officePaymentEmail, officePaymentMessageLimit } from "../../lib/catalog";
import { FormField } from "./form-validation";
import { ActionForm } from "./forms";

export function OfficePaymentDialog({ id,reference,publicApplication }: {id:string;reference:string;publicApplication:boolean}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [sent,setSent] = useState(false);

  function open() {
    dialog.current?.showModal();
    setSent(false);
  }

  function finish() {
    dialog.current?.querySelector("form")?.reset();
    dialog.current?.close();
    setSent(true);
  }

  return <>
    <button type="button" className="btn btn-outline" aria-haspopup="dialog" onClick={open}>Arrange office payment</button>
    {sent && <p className="notice" role="status">Your message was sent to the Secretariat.</p>}
    <dialog ref={dialog} className="office-payment-dialog" aria-labelledby={title}>
      <div className="stack">
        <div className="section-heading">
          <h2 id={title}>Arrange office payment</h2>
          <button type="button" className="icon-button" aria-label="Close" onClick={()=>dialog.current?.close()}><X size={20} aria-hidden="true"/></button>
        </div>
        <p className="muted">Send a message to {officePaymentEmail} about application <strong>{reference}</strong>.</p>
        <ActionForm operation={publicApplication ? "application-office-payment" : "office-payment"} base={{id}} label="Send message" onSuccess={finish}>
          <FormField as="textarea" name="message" label="Message" rows={5} maxLength={officePaymentMessageLimit} required autoFocus/>
        </ActionForm>
      </div>
    </dialog>
  </>;
}
