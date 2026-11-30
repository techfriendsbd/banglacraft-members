"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { CircleAlert, Eye, EyeOff, ImageIcon, LoaderCircle, Plus, Trash2, UploadCloud } from "lucide-react";
import {
  documents, forms, goodsFields, membershipActivities, membershipActivityLabel, membershipBankFields,
  membershipCategory, membershipClosingFields, membershipExports, membershipFirmFields, membershipOtherSociety,
  membershipProductionFields, membershipProductionLabel, membershipProducts, membershipRegistrationFields,
  membershipSignatureLabel, membershipStatus, moneyLabel, type Field,
} from "../../lib/catalog";
import type { PortalRequest } from "../../lib/db";
import { hasMembershipAttachment, missingMembershipItems, type MissingMembershipItem } from "../../lib/membership-validation";
import type { CheckoutMethod } from "../../lib/payments";
import { T } from "./common";

export async function send(operation: string, data: object | FormData) {
  const multipart = data instanceof FormData;
  const response = await fetch("/api/portal/"+operation, { method:"POST",
    headers:multipart ? undefined : { "Content-Type":"application/json" },
    body:multipart ? data : JSON.stringify(data) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "The submission failed. Please try again.");
  return result;
}
function Notice({ error }: {error:string}) {
  return error ? <div className="notice error" role="alert"><CircleAlert size={19}/>{error}</div> : null;
}
export function ActionForm({ operation, base, children, label, labelBn, secondary, multipart, className, onSuccess, disabled, confirmation }: {
  operation:string; base?:Record<string,string|number|boolean>; children?:ReactNode; label:string; labelBn?:string;
  secondary?:boolean; multipart?:boolean; className?:string; onSuccess?:()=>void; disabled?:boolean; confirmation?:string;
}) {
  const router = useRouter();
  const [pending,setPending] = useState(false);
  const [error,setError] = useState("");
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const clean = Object.fromEntries(data.entries());
    const form = event.currentTarget;
    if (operation === "member") Object.assign(clean,{verified:data.has("verified")});
    if ((operation === "checkout" || operation === "test-checkout") && !base?.id) Object.assign(clean,{ids:data.getAll("ids")});
    if (operation === "staff-accounts") Object.assign(clean,{ roles:data.getAll("roles"),enabled:data.has("enabled") });
    if (operation === "fees" && data.has("ceiling")) {
      const charges = data.getAll("charge");
      Object.assign(clean,{ bands:data.getAll("ceiling").map((ceiling,index)=>[ceiling,charges[index]]) });
    }
    if (multipart) Object.entries(base || {}).forEach(([key,value]) => data.set(key,String(value)));
    if (confirmation && !window.confirm(confirmation)) return;
    setPending(true);
    setError("");
    try {
      const result = await send(operation,multipart ? data : { ...base,...clean });
      if (typeof result.path === "string" && result.path.startsWith("https://")) return window.location.assign(result.path);
      if (result.path) router.push(result.path);
      router.refresh();
      if (operation === "fees" || operation === "historical" || operation === "member-signature") form.reset();
      onSuccess?.();
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Something went wrong."); }
    finally { setPending(false); }
  }
  return <form onSubmit={submit} className={className || "action-form"} aria-busy={pending}>
    {children}<Notice error={error}/><button className={secondary ? "btn btn-outline" : "btn"} type="submit" disabled={pending || disabled}>{pending && <LoaderCircle size={16} className="spin"/>}{labelBn ? <T en={label} bn={labelBn}/> : label}</button>
  </form>;
}
export function TestVerificationCode({ code }: {code:string}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    dialog.current?.showModal();
  }, [code]);
  return <>
    <dialog className="test-code-dialog" ref={dialog} aria-labelledby={heading}>
      <h2 id={heading}>Your test verification code</h2>
      <p className="test-code-value">{code}</p>
      <p>Enter this six-digit code in the verification form.</p>
      <form method="dialog"><button className="btn">Continue</button></form>
    </dialog>
    <button type="button" className="text-link" onClick={()=>dialog.current?.showModal()}>Show test code</button>
  </>;
}
export function CheckoutForm({ method, id, amount, disabled, children, publicApplication = false }: {
  method:Exclude<CheckoutMethod,null>; id?:string; amount:number; disabled?:boolean; children?:ReactNode; publicApplication?:boolean;
}) {
  const test = method === "test";
  const operation = (publicApplication ? "application-" : "") + (test ? "test-checkout" : "checkout");
  return <ActionForm operation={operation} base={{ ...(id ? {id} : {}), ...(test ? {confirmed:true} : {}) }}
    label={test ? "Pay with test confirmation" : "Pay with SSLCommerz"} disabled={disabled}
    confirmation={test ? `Confirm a test payment of ৳${moneyLabel(amount)}? No money will be collected.` : undefined}>
    {children}
  </ActionForm>;
}
export function NewPasswordInput({ label,minimum }: {label:string;minimum:number}) {
  const id = useId();
  const [visible,setVisible] = useState(false);
  const toggleLabel = visible ? "Hide password" : "Show password";
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    <div className="password-control">
      <input id={id} name="password" type={visible ? "text" : "password"} autoComplete="new-password"
        autoCapitalize="none" autoCorrect="off" spellCheck={false} minLength={minimum} maxLength={128} required/>
      <button type="button" className="icon-button" aria-controls={id} aria-label={toggleLabel}
        title={toggleLabel} onClick={()=>setVisible(current=>!current)}>
        {visible ? <EyeOff size={19} aria-hidden="true"/> : <Eye size={19} aria-hidden="true"/>}
      </button>
    </div>
  </div>;
}

export function FieldInput({ field, initial, prefix = "", disabled = false }: {field:Field;initial?:string|boolean;prefix?:string;disabled?:boolean}) {
  const { key,label,type,options,optional } = field;
  const name = prefix+key;
  const value = typeof initial === "string" ? initial : "";
  if (type === "checkbox") return <label className="check-field"><input name={name} type="checkbox" defaultChecked={initial===true} disabled={disabled}/><span>{label}</span></label>;
  return <label className={type === "textarea" ? "field field-wide" : "field"}><span>{label}{optional && <small>Optional</small>}</span>
    {options ? <select name={name} defaultValue={value} disabled={disabled}><option value="">Select</option>{options.map(item=><option key={item}>{item}</option>)}</select> :
      type === "textarea" ? <textarea name={name} rows={3} defaultValue={value} maxLength={4000} disabled={disabled}/> :
      <input name={name} type={["decimal","integer","capital","year"].includes(type || "") ? "text" : (type || "text")} defaultValue={value}
        maxLength={type === "year" ? 4 : 300} inputMode={type === "decimal" || type === "capital" ? "decimal" : type === "integer" || type === "year" ? "numeric" : undefined}
        autoCapitalize={field === membershipFirmFields[0] ? "characters" : undefined} disabled={disabled}/>}
  </label>;
}
export function VerifyForm() {
  const router = useRouter();
  const [error,setError] = useState("");
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get("code") || "").trim();
    const id = value.replace(/\/$/,"").split("/").at(-1);
    if (!id || !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id)) return setError("Enter a verification code or a certificate QR link.");
    router.push("/verify/"+id);
  }
  return <form className="action-form" onSubmit={submit}><label className="field"><span><T en="Verification code or QR link" bn="যাচাই কোড বা কিউআর লিংক"/></span><input required name="code" autoComplete="off"/></label>
    <Notice error={error}/><button className="btn"><T en="Verify certificate" bn="সনদ যাচাই করুন"/></button></form>;
}
type Attachment = {id:string;name:string;category:string;mime:string};

function MembershipRows({ table, initial }: {
  table:typeof membershipProducts; initial:PortalRequest["data"][string];
}) {
  const [rows,setRows] = useState(() => (Array.isArray(initial) && initial.length ? initial : [{} as Record<string,string>])
    .map((values,key) => ({ key,values })));
  const nextKey = useRef(rows.length);
  const rowName = table.rowLabel.toLowerCase();
  return <div className="membership-rows">
    <h3>{table.label}</h3>
    {rows.map(({key,values},index)=><fieldset className="membership-row" key={key}>
      <legend>{table.rowLabel} {index+1}</legend>
      <div className={`fields membership-row-fields membership-row-${table.key}`}>
        {table.fields.map(field=><FieldInput key={field.key} field={field} initial={values[field.key]} prefix={`${table.key}-`}/>)}
      </div>
      {rows.length>1 && <button type="button" className="text-link" onClick={()=>setRows(current=>current.filter(row=>row.key!==key))}>
        <Trash2 size={15}/> Remove {rowName} {index+1}
      </button>}
    </fieldset>)}
    <button type="button" className="btn btn-outline btn-small" disabled={rows.length>=table.limit} onClick={()=>{
      const key = nextKey.current++;
      setRows(current=>[...current,{key,values:{}}]);
    }}><Plus size={16}/> Add {rowName}</button>
  </div>;
}

function MembershipFields({ initial, photo, signature }: {
  initial:PortalRequest["data"]; photo?:ReactNode; signature?:ReactNode;
}) {
  const [manufacturer,setManufacturer] = useState(initial.manufacturer === true);
  const [firmStatus,setFirmStatus] = useState(initial.firmStatus || (initial.limited ? "Limited Company" : ""));
  function input(field:Field, disabled = false) {
    const value = initial[field.key];
    return <FieldInput key={field.key} field={field} initial={Array.isArray(value) ? undefined : value} disabled={disabled}/>;
  }
  return <>
    <section className="panel membership-panel">
      <h2>Firm and representative</h2>
      <div className={photo ? "membership-firm" : undefined}>
        {photo}
        <div className="fields">{membershipFirmFields.map(field=>input(field))}</div>
      </div>
    </section>
    <section className="panel membership-panel">
      <h2>Registration and banking</h2>
      <div className="fields">
        <fieldset className="membership-options field-wide">
          <legend>{membershipStatus.label}</legend>
          <div className="membership-choices">
            {membershipStatus.options?.map(option=><label className="check-field" key={option}>
              <input type="radio" name={membershipStatus.key} value={option} checked={firmStatus===option} onChange={()=>setFirmStatus(option)}/>
              {option}
            </label>)}
          </div>
          <div hidden={firmStatus!=="Other society"}>{input(membershipOtherSociety,firmStatus!=="Other society")}</div>
        </fieldset>
        {membershipRegistrationFields.map(field=>input(field))}
        <fieldset className="membership-options field-wide">
          <legend>{membershipActivityLabel}</legend>
          <div className="membership-choices">
            {membershipActivities.map(field=><label className="check-field" key={field.key}>
              <input name={field.key} type="checkbox" defaultChecked={initial[field.key]===true}
                onChange={field.key==="manufacturer" ? event=>setManufacturer(event.currentTarget.checked) : undefined}/>
              {field.label}
            </label>)}
          </div>
        </fieldset>
        {membershipBankFields.map(field=>input(field))}
      </div>
    </section>
    <section className="panel membership-panel">
      <h2>Production and exports</h2>
      <MembershipRows table={membershipProducts} initial={initial[membershipProducts.key]}/>
      <div className="membership-rows">
        <h3>{membershipProductionLabel}</h3>
        {!manufacturer && <p className="muted">Select Manufacturer under Established as to enter your production units.</p>}
        <div hidden={!manufacturer}><div className="fields membership-units">
          {membershipProductionFields.map(field=>input(field,!manufacturer))}
        </div></div>
      </div>
      <MembershipRows table={membershipExports} initial={initial[membershipExports.key]}/>
    </section>
    <section className="panel membership-panel">
      <h2>Applicant’s signature and recommendation</h2>
      <div className="fields">
        {input(membershipClosingFields[0])}
        {signature}
        {membershipClosingFields.slice(1).map(field=>input(field))}
      </div>
    </section>
    <section className="panel membership-panel">
      <div className="fields">{input(membershipCategory)}</div>
    </section>
  </>;
}

function MembershipMissingItems({ items }: {items:MissingMembershipItem[]}) {
  const summary = useRef<HTMLDivElement>(null);
  useEffect(()=>{ if (items.length) summary.current?.focus(); },[items]);
  if (!items.length) return null;
  return <div className="notice error membership-errors" role="alert" tabIndex={-1} ref={summary}>
    <CircleAlert size={19} aria-hidden="true"/>
    <div>
      <h2>Complete the required fields and uploads</h2>
      <ul>{items.map(({name,label,row})=><li key={`${name}-${row ?? 0}`}>
        <button type="button" onClick={event=>{
          const controls = event.currentTarget.closest("form")?.querySelectorAll<HTMLElement>(`[name="${name}"]`);
          controls?.[row ?? 0]?.focus();
        }}>{label}</button>
      </li>)}</ul>
    </div>
  </div>;
}

export function RequestForm({ kind, id, initial, assets = [], staff = false, correction = false, publicApplication = false }: {
  kind:string; id?:string; initial:PortalRequest["data"]; assets?:Attachment[]; staff?:boolean; correction?:boolean;
  publicApplication?:boolean;
}) {
  const router = useRouter();
  const [files,setFiles] = useState(assets);
  const [pending,setPending] = useState("");
  const [error,setError] = useState("");
  const [missing,setMissing] = useState<MissingMembershipItem[]>([]);
  const [saved,setSaved] = useState("");
  const [photo,setPhoto] = useState<File>();
  const [photoPreview,setPhotoPreview] = useState("");
  useEffect(() => {
    if (!photo) { setPhotoPreview(""); return; }
    const preview = URL.createObjectURL(photo);
    setPhotoPreview(preview);
    return () => URL.revokeObjectURL(preview);
  }, [photo]);
  const [goods,setGoods] = useState(() => Array.isArray(initial.lines) && initial.lines.length ?
    initial.lines.map((data,index) => ({ key:index,data })) : [{ key:0,data:{} as Record<string,string> }]);
  const lineKey = useRef(goods.length);
  const savedId = useRef(id);
  const operationPrefix = publicApplication ? "application-" : "";
  const requestPath = publicApplication ? "/portal/application" : "/portal/request";
  const fieldDefinitions = forms[kind].flatMap(section => section.fields);
  const membership = kind === "membership";
  const requestDocuments = documents[kind] || [];
  const photoDoc = membership ? requestDocuments.find(doc=>doc.key==="photo") : undefined;
  const signatureDoc = membership ? requestDocuments.find(doc=>doc.key==="signature") : undefined;
  const savedPhoto = files.findLast(asset=>asset.category==="photo" && asset.mime.startsWith("image/"));
  const supporting = requestDocuments.filter(doc=>doc !== photoDoc && doc !== signatureDoc);
  const legacyApplication = files.filter(asset=>membership && asset.category==="application");
  function href(asset:Attachment) {
    return `/api/files/${asset.id}${publicApplication ? "?application=1" : ""}`;
  }
  const portrait = photoPreview || (savedPhoto ? `${href(savedPhoto)}${publicApplication ? "&" : "?"}inline=1` : "");
  function uploadField(doc:typeof requestDocuments[number], label = doc.label) {
    const image = doc.key === "signature" || doc.key === "photo";
    return <div className="upload-field" key={doc.key}><label className="field">
      <span>{label}{doc.optional && <small>{doc.hint || "Optional"}</small>}</span>
      <input name={"file-"+doc.key} type="file" accept={image ? ".png,.jpg,.jpeg" : ".pdf,.png,.jpg,.jpeg"} multiple={!image}
        onChange={doc.key==="photo" ? event=>setPhoto(event.currentTarget.files?.[0]) : undefined}/>
    </label>
    {doc.key==="photo" && <small className="muted">JPEG or PNG, up to 35 MB.</small>}
    {doc.key==="signature" && membership && <small className="muted">JPEG or PNG under 5 MB.</small>}
    {files.filter(asset=>asset.category===doc.key).map(asset=><a className="file-link" key={asset.id} href={href(asset)}>{asset.name}</a>)}
    </div>;
  }
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const mode = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") || "submit";
    const data:Record<string,unknown> = Object.fromEntries(fieldDefinitions.map(field => [field.key,
      field.type === "checkbox" ? values.has(field.key) : String(values.get(field.key) || "")]));
    if (membership) {
      for (const table of [membershipProducts,membershipExports]) {
        const columns = table.fields.map(field=>values.getAll(`${table.key}-${field.key}`));
        data[table.key] = columns[0].map((_,index)=>Object.fromEntries(table.fields.map((field,column)=>[field.key,columns[column][index]])));
      }
    }
    if (kind === "noc") data.lines = goods.map(({ key }) => Object.fromEntries(goodsFields.map(field => [field.key,String(values.get(`line-${key}-${field.key}`) || "")])));
    setError(""); setSaved("");
    if (membership && !staff && mode === "submit") {
      const items = missingMembershipItems(data,category=>hasMembershipAttachment(files,category) ||
        values.getAll(`file-${category}`).some(value=>value instanceof File && value.size>0));
      setMissing(items);
      if (items.length) return;
    } else if (missing.length) setMissing([]);
    setPending(staff || mode === "submit" ? "Saving and checking…" : "Saving draft…");
    try {
      if (staff) {
        await send("decision",{ action:"edit",id,data });
        setSaved("Request details saved.");
        router.refresh();
        return;
      }
      const result = await send(operationPrefix+"save",{id:savedId.current,kind,data});
      savedId.current = result.id;
      for (const doc of requestDocuments) {
        const input = form.elements.namedItem("file-"+doc.key) as HTMLInputElement;
        const selected = Array.from(input.files || []);
        for (const [index,file] of selected.entries()) {
          setPending(`Uploading ${file.name}…`);
          const upload = new FormData();
          upload.append("id",result.id); upload.append("category",doc.key); upload.append("file",file);
          const asset = await send(operationPrefix+"upload",upload);
          setFiles(current => [...current,asset]);
          if (doc.key === "photo") setPhoto(undefined);
          // Keep files still awaiting upload if a later request fails.
          const remaining = new DataTransfer();
          selected.slice(index+1).forEach(value => remaining.items.add(value));
          input.files = remaining.files;
        }
      }
      if (mode === "submit") {
        setPending("Submitting request…");
        const submitted = await send(operationPrefix+"submit",{id:result.id});
        router.push(submitted.path);
        router.refresh();
      } else if (!id || !correction) {
        router.replace(`${requestPath}/${result.id}/edit`);
        router.refresh();
      } else setSaved("Draft saved.");
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Unable to save the request."); }
    finally { setPending(""); }
  }
  return <form className="request-form" onSubmit={submit} noValidate aria-busy={!!pending}>
    {membership ? <MembershipFields initial={initial}
      photo={photoDoc && (!staff || savedPhoto) && <div className="membership-photo">
        <div className="membership-portrait">
          {portrait ? <img src={portrait} alt="Representative’s passport-size photograph"/> :
            <ImageIcon size={29} aria-hidden="true"/>}
        </div>
        {staff ? <span>{photoDoc.label}</span> : uploadField(photoDoc)}
      </div>}
      signature={!staff && signatureDoc ? uploadField(signatureDoc,membershipSignatureLabel) : undefined}
    /> : forms[kind].map(section => <section className="panel" key={section.title}><h2>{section.title}</h2><div className="fields">{section.fields.map(field =>
      <FieldInput key={field.key} field={field} initial={typeof initial[field.key] !== "object" ? initial[field.key] as string|boolean : undefined}/>)}</div></section>)}
    {kind === "noc" && <section className="panel"><h2>Goods lines</h2>
      {goods.map(({ key,data },index)=><fieldset className="goods-group" key={key}><legend>Goods line {index+1}</legend><div className="fields">
        {goodsFields.map(field=><FieldInput key={field.key} field={field} initial={data[field.key]} prefix={`line-${key}-`}/>)}</div>
        {goods.length>1 && <button type="button" className="text-link" onClick={() => setGoods(goods.filter(item=>item.key!==key))}><Trash2 size={16}/>Remove goods line {index+1}</button>}</fieldset>)}
      <button type="button" className="btn btn-outline" disabled={goods.length>=25} onClick={() => setGoods([...goods,{key:lineKey.current++,data:{}}])}><Plus size={18}/>Add goods line</button>
    </section>}
    {!staff && supporting.length>0 && <section className="panel"><div className="section-heading"><div><h2><UploadCloud size={21}/>Supporting documents</h2>
      <p>PDF, JPEG or PNG, up to 35 MB each.{kind==="profile" && " Signature images must be under 5 MB."}</p></div></div>
      <div className="fields">{supporting.map(doc=>uploadField(doc))}
        {legacyApplication.length>0 && <div><strong>Previously uploaded application form</strong>
          {legacyApplication.map(asset=><a className="file-link" key={asset.id} href={href(asset)}>{asset.name}</a>)}</div>}
      </div></section>}
    {kind === "renewal" && <div className="panel"><h2>Annual membership dues</h2><p>৳5,000 for the current July–June membership year.</p></div>}
    <MembershipMissingItems items={missing}/><Notice error={error}/>{saved && <div className="notice" role="status">{saved}</div>}
    {savedId.current && !id && error && <p><a className="text-link" href={`${requestPath}/${savedId.current}/edit`}>Reopen saved draft</a></p>}
    <div className="actions form-actions">
      <button className="btn" disabled={!!pending} value="submit">{pending && <LoaderCircle size={17} className="spin"/>}{pending || (staff ? "Save staff changes" : correction ? "Resubmit request" : kind==="renewal" ? "Continue to payment" : publicApplication ? "Submit application" : "Submit request")}</button>
      {!staff && kind!=="renewal" && <button className="btn btn-outline" value="draft" disabled={!!pending}>Save draft</button>}
    </div>
  </form>;
}

export function AwaitIssuance() {
  const router = useRouter();
  useEffect(() => {
    const refresh = window.setInterval(() => { if (document.visibilityState==="visible") router.refresh(); },3500);
    const stop = window.setTimeout(() => window.clearInterval(refresh),30000);
    return () => { window.clearInterval(refresh); window.clearTimeout(stop); };
  },[router]);
  return null;
}
