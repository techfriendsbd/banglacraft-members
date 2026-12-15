"use client";

import { useRouter } from "next/navigation";
import { Fragment, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { CircleAlert, Eye, EyeOff, ImageIcon, LoaderCircle, Plus, Trash2, UploadCloud } from "lucide-react";
import {
  annualMembershipDues, cashBuyerFields, cashExporterDeclaration, cashFeeBand, cashInvoiceFields, cashInvoiceSection, goodsFields, membershipActivities, membershipActivityLabel, membershipAdmissionFee, membershipBankFields,
  membershipCategory, membershipClosingFields, membershipExports, membershipFirmFields, membershipOtherSociety,
  membershipJoiningFee, membershipProductionFields, membershipProductionLabel, membershipProducts, membershipRegistrationFields,
  membershipSignatureLabel, membershipStatus, moneyLabel, nocAttachmentApplication, nocBondedApplication, prepaidCertificateFees, requestDocuments, requestSections, type Field,
} from "../../lib/catalog";
import { cashInvoiceTotals, displayCashInvoice, parseCashInvoiceDate, readCashInvoices } from "../../lib/cash-invoices";
import type { CashBuyer } from "../../lib/cash-buyers";
import type { PortalRequest } from "../../lib/db";
import { hasMembershipAttachment } from "../../lib/membership-validation";
import { nocGoodsColumns } from "../../lib/noc-goods";
import { actionFieldIssues } from "../../lib/action-validation";
import { decimalPattern, documentError, documentMime, type FieldIssue } from "../../lib/field-validation";
import { requestFieldIssues } from "../../lib/request-validation";
import type { DuesLine } from "../../lib/membership-dues";
import { DuesBreakdown } from "./membership-dues";
import type { CheckoutMethod } from "../../lib/payments";
import { T } from "./common";
import { SupportingDocuments, type SupportingFile } from "./attachment-viewer";
import { CheckField, dateFieldIssues, FieldGroup, FormField, FormValidation, nativeFieldIssues, portalFormData, uploadFieldIssue,
  useFieldFeedback, useFormValidation, useRecheckForm } from "./form-validation";
import { CashInvoiceFields, type CashInvoiceEntry } from "./cash-invoice-fields";
import { compressUpload } from "./upload-compression";

class SubmissionError extends Error {
  constructor(message:string,public fields:FieldIssue[] = []) { super(message); }
}

export async function send(operation: string, data: object | FormData) {
  const multipart = data instanceof FormData;
  const response = await fetch("/api/portal/"+operation, { method:"POST",
    headers:multipart ? undefined : { "Content-Type":"application/json" },
    body:multipart ? data : JSON.stringify(data) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new SubmissionError(result.error || "The submission failed. Please try again.",Array.isArray(result.fields) ? result.fields : []);
  return result;
}
function Notice({ error }: {error:string}) {
  return error ? <div className="notice error" role="alert"><CircleAlert size={19}/>{error}</div> : null;
}

function actionValues(operation:string, data:FormData, base?:Record<string,string|number|boolean>) {
  const values:Record<string,unknown> = {...base,...Object.fromEntries(data.entries())};
  if (operation==="member") values.verified = data.has("verified");
  if (operation==="dues-proposal") values.waive = data.has("waive");
  if ((operation==="checkout" || operation==="test-checkout") && !base?.id) values.ids = data.getAll("ids");
  if (operation==="staff-accounts") Object.assign(values,{roles:data.getAll("roles"),enabled:data.has("enabled")});
  if (operation==="fees" && data.has("ceiling")) {
    const charges = data.getAll("charge");
    values.bands = data.getAll("ceiling").map((ceiling,index)=>[ceiling,charges[index]]);
  }
  if (operation==="decision" && data.has("nocGoodsEdited")) {
    const columns = nocGoodsColumns.map(({key})=>({key,cells:data.getAll(`nocGoods-${key}`)}));
    values.nocGoods = columns[0].cells.map((_,index)=>Object.fromEntries(columns.map(({key,cells})=>[key,cells[index]])));
    for (const {key} of columns) delete values[`nocGoods-${key}`];
    delete values.nocGoodsEdited;
  }
  return values;
}

export function ActionForm({ operation, base, children, label, labelBn, secondary, multipart, className, onSuccess, disabled, confirmation }: {
  operation:string; base?:Record<string,string|number|boolean>; children?:ReactNode; label:string; labelBn?:string;
  secondary?:boolean; multipart?:boolean; className?:string; onSuccess?:(result:{id?:string})=>void; disabled?:boolean; confirmation?:string;
}) {
  const router = useRouter();
  const [pending,setPending] = useState(false);
  const [uploadName,setUploadName] = useState("");
  const [error,setError] = useState("");
  const validation = useFormValidation(async form=>{
    const data = portalFormData(form);
    const issues = [...nativeFieldIssues(form),...actionFieldIssues(operation,actionValues(operation,data,base)),...dateFieldIssues(form)];
    const file = data.get("file");
    if (file instanceof File && file.name && (operation==="member-signature" || operation==="historical")) {
      const issue = await uploadFieldIssue("file",[file],operation==="member-signature" ? "signature" : "pdf");
      if (issue) issues.push(issue);
    }
    if (operation==="staff-accounts") {
      const signature = data.get("signature");
      if (signature instanceof File && signature.name) {
        const issue = await uploadFieldIssue("signature",[signature],"signature");
        if (issue) issues.push(issue);
      }
    }
    return issues;
  });
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setError("");
    if (pending || !await validation.submit()) return;
    if (confirmation && !window.confirm(confirmation)) return;
    const data = portalFormData(form);
    if (multipart) Object.entries(base || {}).forEach(([key,value]) => data.set(key,String(value)));
    setPending(true);
    try {
      const signature = operation==="staff-accounts" && data.get("signature");
      if (signature instanceof File && signature.name) {
        setUploadName(signature.name);
        data.set("signature",await compressUpload(signature,"signature",()=>{}));
      }
      const result = await send(operation,multipart ? data : actionValues(operation,data,base));
      if (typeof result.path === "string" && result.path.startsWith("https://")) return window.location.assign(result.path);
      if (result.path) router.push(result.path);
      router.refresh();
      if (operation === "fees" || operation === "historical" || operation === "member-signature") form.reset();
      onSuccess?.(result);
    } catch (failure) {
      if (!(failure instanceof SubmissionError && failure.fields.length && validation.showServerIssues(failure.fields))) {
        setError(failure instanceof Error ? failure.message : "Something went wrong.");
      }
    }
    finally { setPending(false); setUploadName(""); }
  }
  return <FormValidation value={validation.context}><form ref={validation.form} onChange={validation.onChange} onSubmit={submit} noValidate className={className || "action-form"} aria-busy={pending}>
    {children}<Notice error={error}/><button className={secondary ? "btn btn-outline" : "btn"} type="submit" disabled={pending || disabled}>{pending && <LoaderCircle size={16} className="spin" aria-hidden="true"/>}{uploadName ? `Uploading ${uploadName}…` : labelBn ? <T en={label} bn={labelBn}/> : label}</button>
  </form></FormValidation>;
}

export function CashBuyerForm({buyerId,initial = {},onSaved}: {
  buyerId?:string;initial?:Record<string,unknown>;onSaved?:(id:string)=>void;
}) {
  const router = useRouter();
  return <ActionForm operation="cash-buyer" base={buyerId ? {id:buyerId} : undefined} label="Save buyer" onSuccess={({id})=>{
    if (onSaved && id) onSaved(id);
    else router.push("/portal/buyers");
  }}>
    <div className="fields">{cashBuyerFields.map(({key,label,type})=>{
      const props = {name:key,label,required:true,defaultValue:String(initial[key] ?? "")};
      return type==="textarea" ? <FormField key={key} {...props} as="textarea" className="field-wide" rows={3} maxLength={4000}/> :
        <FormField key={key} {...props} maxLength={300} autoFocus={Boolean(onSaved) && key==="buyer"}/>;
    })}</div>
  </ActionForm>;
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
export function CheckoutForm({ method, id, amount, testAmount, disabled, children, publicApplication = false, label }: {
  method:Exclude<CheckoutMethod,null>; id?:string; amount:number; disabled?:boolean; children?:ReactNode; publicApplication?:boolean; label?:string;
  testAmount?:number | null;
}) {
  const test = method === "test";
  const liveCharge = !test && testAmount ? `৳${moneyLabel(testAmount)}` : null;
  const operation = (publicApplication ? "application-" : "") + (test ? "test-checkout" : "checkout");
  return <ActionForm operation={operation} base={{ ...(id ? {id} : {}), ...(test ? {confirmed:true} : {}) }}
    label={test ? "Pay with test confirmation" : label ?? (liveCharge ? `Pay ${liveCharge} online` : "Pay with SSLCommerz")} disabled={disabled}
    confirmation={test ? `Confirm a test payment of ৳${moneyLabel(amount)}? No money will be collected.` : undefined}>
    {children}
    {liveCharge && <p className="muted" aria-live="polite">SSLCommerz test charge · {liveCharge}</p>}
  </ActionForm>;
}
export function NewPasswordInput({ label,minimum }: {label:string;minimum:number}) {
  const {id,control,error} = useFieldFeedback("password");
  const [visible,setVisible] = useState(false);
  const toggleLabel = visible ? "Hide password" : "Show password";
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    <div className="password-control">
      <input id={id} name="password" type={visible ? "text" : "password"} autoComplete="new-password"
        autoCapitalize="none" autoCorrect="off" spellCheck={false} minLength={minimum} maxLength={128} required {...control}/>
      <button type="button" className="icon-button" aria-controls={id} aria-label={toggleLabel}
        title={toggleLabel} onClick={()=>setVisible(current=>!current)}>
        {visible ? <EyeOff size={19} aria-hidden="true"/> : <Eye size={19} aria-hidden="true"/>}
      </button>
    </div>{error}
  </div>;
}

export function FieldInput({ field, initial, prefix = "", disabled = false, row, onSelect }: {field:Field;initial?:string|boolean;prefix?:string;disabled?:boolean;row?:number;onSelect?:(value:string)=>void}) {
  const { key,label,type,options,optional } = field;
  const name = prefix+key;
  const value = typeof initial === "string" ? initial : "";
  if (type === "checkbox") return <CheckField name={name} defaultChecked={initial===true} disabled={disabled}>{label}</CheckField>;
  const props = {row,name,defaultValue:value,disabled,label:<>{label}{optional && <small>Optional</small>}</>};
  if (options) return <FormField {...props} as="select" onChange={onSelect && (event=>onSelect(event.target.value))}><option value="">Select</option>{options.map(item=><option key={item}>{item}</option>)}</FormField>;
  if (type === "textarea") return <FormField {...props} as="textarea" className="field-wide" rows={3} maxLength={4000}/>;
  return <FormField {...props} type={["decimal","integer","capital","year"].includes(type || "") ? "text" : (type || "text")}
    maxLength={type === "year" ? 4 : 300} inputMode={type === "decimal" || type === "capital" ? "decimal" : type === "integer" || type === "year" ? "numeric" : undefined}
    autoCapitalize={field === membershipFirmFields[0] ? "characters" : undefined}/>;
}
export function VerifyForm() {
  const router = useRouter();
  const code = (form:HTMLFormElement) => String(new FormData(form).get("code") || "").trim().replace(/\/$/,"").split("/").at(-1) || "";
  const validation = useFormValidation(form=>/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(code(form)) ? [] :
    [{name:"code",message:"Enter a verification code or a certificate QR link."}]);
  return <FormValidation value={validation.context}><form ref={validation.form} className="action-form" noValidate onChange={validation.onChange} onSubmit={async event=>{
    event.preventDefault();
    const form = event.currentTarget;
    if (await validation.submit()) router.push("/verify/"+code(form));
  }}><FormField label={<T en="Verification code or QR link" bn="যাচাই কোড বা কিউআর লিংক"/>} required name="code" autoComplete="off"/>
    <button className="btn"><T en="Verify certificate" bn="সনদ যাচাই করুন"/></button></form></FormValidation>;
}

export function ReportFilterForm({children,dateRange=false,anchor}:{children:ReactNode;dateRange?:boolean;anchor?:string}) {
  const validation = useFormValidation(form=>{
    const data = Object.fromEntries(portalFormData(form));
    if (dateRange) {
      const dates = dateFieldIssues(form);
      if (!dates.length && typeof data.start==="string" && typeof data.end==="string" && data.start && data.end && data.end<data.start) {
        dates.push({name:"end",message:"Choose a date on or after the start date."});
      }
      return [...nativeFieldIssues(form),...dates];
    }
    return data.range==="custom" ? [...actionFieldIssues("report-range",data),...dateFieldIssues(form)] : [];
  });
  return <FormValidation value={validation.context}><form ref={validation.form} className="filter-bar" method="get" noValidate
    onChange={validation.onChange} onSubmit={async event=>{
      event.preventDefault();
      const form = event.currentTarget;
      if (await validation.submit()) {
        const search = new URLSearchParams();
        for (const [name,value] of portalFormData(form)) if (typeof value==="string") search.append(name,value);
        if (anchor) window.location.assign(`${window.location.pathname}?${search}#${anchor}`);
        else window.location.search = search.toString();
      }
    }}>{children}</form></FormValidation>;
}
type Attachment = {id:string;name:string;category:string;mime:string};

function UploadPreviews({category,saved,selection}: {category:string;saved:SupportingFile[];selection?:File[]}) {
  const [local,setLocal] = useState<{selection:File[];files:SupportingFile[]}>();
  useEffect(() => {
    if (!selection?.length) return;
    const urls:string[] = [];
    let active = true;
    void Promise.all(selection.map(async item => {
      const bytes = await item.slice(0,8).arrayBuffer().catch(() => null);
      if (!active || !bytes) return null;
      const mime = documentMime(new Uint8Array(bytes));
      if (documentError(item.size,mime,category)) return null;
      const href = URL.createObjectURL(new Blob([item],{type:mime}));
      urls.push(href);
      return {name:item.name,mime,href,label:"Ready to upload"};
    })).then(results => {
      if (active) setLocal({selection,files:results.filter(item => item!==null)});
    });
    return () => { active = false; urls.forEach(href => URL.revokeObjectURL(href)); };
  },[category,selection]);
  const files = [...saved,...(local && local.selection === selection ? local.files : [])];
  return files.length ? <SupportingDocuments groups={[{files}]}/> : null;
}

function MembershipRows({ table, initial }: {
  table:typeof membershipProducts; initial:PortalRequest["data"][string];
}) {
  const [rows,setRows] = useState(() => (Array.isArray(initial) && initial.length ? initial : [{} as Record<string,string>])
    .map((values,key) => ({ key,values })));
  const nextKey = useRef(rows.length);
  const recheck = useRecheckForm();
  useEffect(recheck,[rows,recheck]);
  const rowName = table.rowLabel.toLowerCase();
  return <div className="membership-rows">
    <h3>{table.label}</h3>
    {rows.map(({key,values},index)=><fieldset className="membership-row" key={key}>
      <legend>{table.rowLabel} {index+1}</legend>
      <div className={`fields membership-row-fields membership-row-${table.key}`}>
        {table.fields.map(field=><FieldInput key={field.key} field={field} initial={values[field.key]} prefix={`${table.key}-`} row={index}/>)}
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
        <FieldGroup className="membership-options field-wide" name={membershipStatus.key} legend={membershipStatus.label}>
          <div className="membership-choices">
            {membershipStatus.options?.map(option=><label className="check-field" key={option}>
              <input type="radio" name={membershipStatus.key} value={option} checked={firmStatus===option} onChange={()=>setFirmStatus(option)}/>
              {option}
            </label>)}
          </div>
          <div hidden={firmStatus!=="Other society"}>{input(membershipOtherSociety,firmStatus!=="Other society")}</div>
        </FieldGroup>
        {membershipRegistrationFields.map(field=>input(field))}
        <FieldGroup className="membership-options field-wide" name="activities" legend={membershipActivityLabel}>
          <div className="membership-choices">
            {membershipActivities.map(field=><label className="check-field" key={field.key}>
              <input name={field.key} type="checkbox" defaultChecked={initial[field.key]===true}
                onChange={field.key==="manufacturer" ? event=>setManufacturer(event.currentTarget.checked) : undefined}/>
              {field.label}
            </label>)}
          </div>
        </FieldGroup>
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

export function RequestForm({ renewalDues = [], kind, id, initial, assets = [], staff = false, correction = false, publicApplication = false, declarationThreshold = null, cashBands = [], buyers = [] }: {
  renewalDues?: DuesLine[];
  kind:string; id?:string; initial:PortalRequest["data"]; assets?:Attachment[]; staff?:boolean; correction?:boolean;
  publicApplication?:boolean; declarationThreshold?:number|null; cashBands?:number[][]; buyers?:CashBuyer[];
}) {
  const router = useRouter();
  const [files,setFiles] = useState(assets);
  const [pending,setPending] = useState<{mode:"draft"|"submit";message:string}>();
  const submitting = useRef(false);
  const [error,setError] = useState("");
  const [saved,setSaved] = useState("");
  const [selections,setSelections] = useState<Record<string,File[]>>({});
  const [nocMode,setNocMode] = useState(String(initial.nocMode || nocBondedApplication));
  const bondedNoc = kind==="noc" && nocMode!==nocAttachmentApplication;
  const photo = selections.photo?.[0];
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
  const sections = requestSections(kind,nocMode);
  const fieldDefinitions = sections.flatMap(section => section.fields);
  const membership = kind === "membership";
  const joiningPayment = membership && !staff && !correction;
  const cash = kind === "cash-incentive";
  const cashDeclaration = cash && !staff;
  const buyerDialog = useRef<HTMLDialogElement>(null);
  const buyerHeading = useId();
  const [addingBuyer,setAddingBuyer] = useState(false);
  const [buyerId,setBuyerId] = useState(String(initial.cashBuyerId ?? ""));
  const selectedBuyer = buyers.find(buyer=>buyer.id===buyerId);
  const legacyBuyer = !initial.cashBuyerId && initial.buyer ? initial : undefined;
  const [invoices,setInvoices] = useState<CashInvoiceEntry[]>(()=>{
    const rows = cash ? readCashInvoices(initial) : [];
    return (rows.length ? rows : [{}]).map((values,id)=>({id,values:displayCashInvoice(values)}));
  });
  const invoiceTotals = cash ? cashInvoiceTotals(invoices.map(entry=>entry.values)) : undefined;
  const [netFob,setNetFob] = useState(String(initial.fob ?? ""));
  const fobValue = netFob.trim();
  const validFob = decimalPattern.test(fobValue) && Number(fobValue)>0;
  const charge = cashDeclaration && validFob ? cashFeeBand(cashBands,Number(fobValue))?.[1] : undefined;
  const documentFields = requestDocuments(kind,nocMode);
  const photoDoc = membership ? documentFields.find(doc=>doc.key==="photo") : undefined;
  const signatureDoc = membership ? documentFields.find(doc=>doc.key==="signature") : undefined;
  const savedPhoto = files.findLast(asset=>asset.category==="photo" && asset.mime.startsWith("image/"));
  const supporting = documentFields.filter(doc=>doc !== photoDoc && doc !== signatureDoc);
  const legacyApplication = files.filter(asset=>membership && asset.category==="application");
  function requestData(values:FormData) {
    const data:Record<string,unknown> = Object.fromEntries(fieldDefinitions.map(field=>[field.key,
      field.type==="checkbox" ? values.has(field.key) : String(values.get(field.key) || "")]));
    const tables = membership ? [membershipProducts,membershipExports] : bondedNoc ? [{key:"lines",fields:goodsFields}] : [];
    for (const table of tables) {
      const columns = table.fields.map(field=>values.getAll(`${table.key}-${field.key}`));
      data[table.key] = columns[0].map((_,index)=>Object.fromEntries(table.fields.map((field,column)=>[field.key,columns[column][index]])));
    }
    if (cash) {
      if (cashDeclaration) data.cashBuyerId = values.get("cashBuyerId") || "";
      data.invoices = invoices.map(({values}) => Object.fromEntries(cashInvoiceFields.map(({key,type})=>{
        const value = values[key]?.trim() ?? "";
        return [key,type==="date" ? parseCashInvoiceDate(value) ?? value : value];
      })));
    }
    return data;
  }
  const validation = useFormValidation(async (form,mode)=>{
    const values = portalFormData(form);
    const selected = new Map(documentFields.map(doc=>[doc.key,values.getAll(`file-${doc.key}`).filter((value):value is File=>value instanceof File && !!value.name)]));
    const issues = requestFieldIssues(kind,requestData(values),staff || mode==="submit",{
      legacyMembership:membership && staff && initial.officialForm!==true,
      memberCashBuyer:cashDeclaration,
      hasAttachment:staff ? undefined : category=>hasMembershipAttachment(files,category) || !!selected.get(category)?.length,
    });
    const uploads = await Promise.all([...selected].map(([category,uploads])=>uploadFieldIssue(`file-${category}`,uploads,category)));
    return [...issues,...dateFieldIssues(form),...uploads.filter((issue):issue is FieldIssue=>Boolean(issue))];
  });
  useEffect(validation.context.recheck,[goods,validation.context.recheck]);
  useEffect(validation.context.recheck,[invoices,validation.context.recheck]);
  useEffect(validation.context.recheck,[selectedBuyer?.id,validation.context.recheck]);
  function useInvoiceTotals() {
    if (!invoiceTotals?.completeQuantity || !invoiceTotals.completeValue) return;
    const fields = validation.form.current?.elements;
    const quantity = fields?.namedItem("goodsQuantity");
    const value = fields?.namedItem("goodsValue");
    if (quantity instanceof HTMLInputElement && value instanceof HTMLInputElement) {
      quantity.value = invoiceTotals.quantity;
      value.value = (invoiceTotals.invoiceCents / 100).toFixed(2);
      validation.context.recheck();
    }
  }
  function href(asset:Attachment) {
    return `/api/files/${asset.id}${publicApplication ? "?application=1" : ""}`;
  }
  function savedFiles(items:Attachment[]) {
    return items.map(asset=>({name:asset.name,mime:asset.mime,href:href(asset)}));
  }
  const portrait = photoPreview || (savedPhoto ? `${href(savedPhoto)}${publicApplication ? "&" : "?"}inline=1` : "");
  function uploadField(doc:typeof documentFields[number], label = doc.label) {
    const image = doc.key === "signature" || doc.key === "photo";
    return <div className="upload-field" key={doc.key}><FormField label={<>{label}{doc.optional && <small>{doc.hint || "Optional"}</small>}</>}
        name={"file-"+doc.key} type="file" accept={image ? ".png,.jpg,.jpeg" : ".pdf,.png,.jpg,.jpeg"} multiple={!image} disabled={!!pending}
        onChange={event=>{
          const selection = Array.from(event.currentTarget.files ?? []);
          setSelections(current=>({...current,[doc.key]:selection}));
        }}/>
    {doc.key==="photo" && <small className="muted">JPEG or PNG, up to 35 MB.</small>}
    {doc.key==="signature" && membership && <small className="muted">JPEG or PNG under 5 MB.</small>}
    <UploadPreviews category={doc.key} saved={savedFiles(files.filter(asset=>asset.category===doc.key))} selection={selections[doc.key]}/>
    </div>;
  }
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    const form = event.currentTarget;
    const mode = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value")==="draft" ? "draft" : "submit";
    const showProgress = (message:string) => setPending({mode,message});
    setError(""); setSaved("");
    try {
      if (!await validation.submit(mode)) return;
      const data = requestData(portalFormData(form));
      showProgress(staff || mode === "submit" ? "Saving and checking…" : "Saving draft…");
      if (staff) {
        await send("decision",{ action:"edit",id,data });
        setSaved("Request details saved.");
        router.refresh();
        return;
      }
      const result = await send(operationPrefix+"save",{id:savedId.current,kind,data});
      savedId.current = result.id;
      for (const doc of documentFields) {
        const input = form.elements.namedItem("file-"+doc.key) as HTMLInputElement;
        const selected = Array.from(input.files || []);
        for (const [index,file] of selected.entries()) {
          const prepared = membership || kind==="noc" || cashDeclaration
            ? await compressUpload(file,doc.key,()=>showProgress(`Optimizing ${file.name}…`))
            : file;
          showProgress(`Uploading ${file.name}…`);
          const upload = new FormData();
          upload.append("id",result.id); upload.append("category",doc.key); upload.append("file",prepared);
          const asset = await send(operationPrefix+"upload",upload);
          setFiles(current => [...current,asset]);
          // Keep files still awaiting upload if a later request fails.
          const awaitingUpload = selected.slice(index+1);
          const remaining = new DataTransfer();
          awaitingUpload.forEach(value => remaining.items.add(value));
          input.files = remaining.files;
          setSelections(current=>({...current,[doc.key]:awaitingUpload}));
        }
      }
      if (mode === "submit") {
        showProgress(kind === "enquiry" ? "Sending enquiry…" : "Submitting request…");
        const submitted = await send(operationPrefix+"submit",{id:result.id,...(cashDeclaration ? {declarationThreshold} : {})});
        router.push(submitted.path);
        router.refresh();
      } else if (!id || !correction) {
        router.replace(`${requestPath}/${result.id}/edit`);
        router.refresh();
      } else setSaved("Draft saved.");
    } catch (failure) {
      if (!(failure instanceof SubmissionError && failure.fields.length && validation.showServerIssues(failure.fields))) {
        setError(failure instanceof Error ? failure.message : "Unable to save the request.");
      }
    }
    finally { submitting.current = false; setPending(undefined); }
  }
  const submitLabel = staff ? "Save staff changes" : kind==="enquiry" ? "Send enquiry" : correction ? "Resubmit request" :
    cashDeclaration ? "Add to Cash Incentive cart" : joiningPayment || kind==="renewal" || prepaidCertificateFees.has(kind) ? "Continue to payment" : "Submit request";
  const formActions = <>
    <Notice error={error}/>{saved && <div className="notice" role="status">{saved}</div>}
    {savedId.current && !id && error && <p><a className="text-link" href={`${requestPath}/${savedId.current}/edit`}>Reopen saved draft</a></p>}
    <div className="actions form-actions">
      <button className="btn" disabled={!!pending} value="submit">
        {pending?.mode==="submit" ? <><LoaderCircle size={17} className="spin" aria-hidden="true"/>{pending.message}</> : submitLabel}
      </button>
      {!staff && kind!=="renewal" && <button className="btn btn-outline" value="draft" disabled={!!pending}>
        {pending?.mode==="draft" ? <><LoaderCircle size={17} className="spin" aria-hidden="true"/>{pending.message}</> : "Save draft"}
      </button>}
    </div>
    <span className="visually-hidden" role="status">{pending?.message}</span>
  </>;
  return <FormValidation value={validation.context}><form ref={validation.form} className="request-form" onChange={event=>{
    if (!(event.target instanceof HTMLInputElement && event.target.name.startsWith("invoices-"))) validation.onChange(event);
    if (cashDeclaration && event.target instanceof HTMLInputElement && event.target.name==="fob") setNetFob(event.target.value);
  }} onSubmit={submit} noValidate>
    {membership ? <MembershipFields initial={initial}
      photo={photoDoc && (!staff || savedPhoto) && <div className="membership-photo">
        <div className="membership-portrait">
          {portrait ? <img src={portrait} alt="Representative’s passport-size photograph"/> :
            <ImageIcon size={29} aria-hidden="true"/>}
        </div>
        {staff ? <span>{photoDoc.label}</span> : uploadField(photoDoc)}
      </div>}
      signature={!staff && signatureDoc ? uploadField(signatureDoc,membershipSignatureLabel) : undefined}
    /> : sections.map(section => <Fragment key={section.title}>{section===cashInvoiceSection ? <CashInvoiceFields
      entries={invoices} onChange={setInvoices} errorRow={validation.context.issues.find(issue=>issue.name.startsWith("invoices-"))?.row}/>
      : <section className="panel"><h2>{section.title}</h2>
      {invoiceTotals && section.fields.some(field=>field.key==="goodsValue") && <div className="actions cash-goods-totals">
        <button className="btn btn-outline" type="button" onClick={useInvoiceTotals}
          disabled={!invoiceTotals.completeQuantity || !invoiceTotals.completeValue}>Use invoice totals</button>
        <small className="muted">Fill exported quantity and value from the invoice rows.</small>
      </div>}
      <div className="fields">{section.fields.map(field => {
      if (cashDeclaration && cashBuyerFields.includes(field)) {
        if (field.key==="buyer") return <div key={field.key} className="field-wide">
          <FormField label={field.label} name="cashBuyerId" as="select" required value={selectedBuyer?.id ?? ""}
            onChange={event=>setBuyerId(event.target.value)}>
            <option value="">{buyers.length ? "Select a saved buyer" : "No saved buyers yet"}</option>
            {buyers.map(buyer=><option key={buyer.id} value={buyer.id}>{buyer.buyer} · {buyer.bank}</option>)}
          </FormField>
          <button type="button" className="text-link" onClick={()=>{
            setAddingBuyer(true);
            buyerDialog.current?.showModal();
          }}>
            <Plus size={16} aria-hidden="true"/>Add a buyer
          </button>
          {legacyBuyer && !selectedBuyer && <p className="muted">Select a saved buyer or add the buyer from this draft.</p>}
        </div>;
        const details:Record<string,unknown> | undefined = selectedBuyer ?? legacyBuyer;
        const props = {label:field.label,name:field.key,value:String(details?.[field.key] ?? ""),readOnly:true};
        return field.type==="textarea" ? <FormField key={field.key} {...props} as="textarea" className="field-wide" rows={3}/> :
          <FormField key={field.key} {...props}/>;
      }
      return field.key==="nocMode" ? <FieldInput key={field.key} field={field} initial={nocMode} onSelect={value=>{
        setNocMode(value);
        if (value===nocAttachmentApplication) {
          setSelections(current=>Object.fromEntries(Object.entries(current).filter(([key])=>key==="request" || key==="supporting")));
        }
      }}/> : <FieldInput key={field.key} field={field} initial={typeof initial[field.key] !== "object" ? initial[field.key] as string|boolean : undefined}/>;
      })}</div></section>}
    </Fragment>)}
    {bondedNoc && <section className="panel"><h2>Goods lines</h2>
      {goods.map(({ key,data },index)=><fieldset className="goods-group" key={key}><legend>Goods line {index+1}</legend><div className="fields">
        {goodsFields.map(field=><FieldInput key={field.key} field={field} initial={data[field.key]} prefix="lines-" row={index}/>)}</div>
        {goods.length>1 && <button type="button" className="text-link" onClick={() => setGoods(goods.filter(item=>item.key!==key))}><Trash2 size={16}/>Remove goods line {index+1}</button>}</fieldset>)}
      <button type="button" className="btn btn-outline" disabled={goods.length>=25} onClick={() => setGoods([...goods,{key:lineKey.current++,data:{}}])}><Plus size={18}/>Add goods line</button>
    </section>}
    {!staff && supporting.length>0 && <section className="panel"><div className="section-heading"><div><h2><UploadCloud size={21}/>Supporting documents</h2>
      <p>PDF, JPEG or PNG, up to 35 MB each.{kind==="profile" && " Signature images must be under 5 MB."}</p></div></div>
      {cash && <p className="muted">For multiple invoices, you can upload one combined packet in each document category.</p>}
      <div className="fields">{supporting.map(doc=>uploadField(doc))}
        {legacyApplication.length>0 && <div><strong>Previously uploaded application form</strong>
          <SupportingDocuments groups={[{files:savedFiles(legacyApplication)}]}/></div>}
      </div></section>}
    {kind === "renewal" && <div className="panel"><h2>Annual membership dues</h2><DuesBreakdown lines={renewalDues}/><p><strong>Total due ৳{moneyLabel(renewalDues.reduce((sum,line)=>sum+line.amount,0))}</strong></p></div>}
    {cashDeclaration && <section className="panel">
      <h2>Exporter declaration</h2>
      <p lang="bn">{cashExporterDeclaration(declarationThreshold)}</p>
      <p>Submitting applies your authorized signature to this declaration.</p>
      <p aria-live="polite">{charge !== undefined ? <strong>Service charge BDT {moneyLabel(charge)}</strong> :
        validFob ? "No published service charge covers this net FOB." : "Enter your net FOB in USD to see the service charge."}</p>
    </section>}
    {joiningPayment ? <section className="panel stack">
      <h2>Joining payment</h2>
      <p><strong>৳{moneyLabel(membershipJoiningFee)} due with your application.</strong> This includes ৳{moneyLabel(membershipAdmissionFee)} for lifetime admission and ৳{moneyLabel(annualMembershipDues)} for first-year dues.</p>
      <p className="muted">Your application goes to review after payment is confirmed.</p>
      {formActions}
    </section> : formActions}
  </form>{cashDeclaration && <dialog className="buyer-dialog" aria-labelledby={buyerHeading} ref={buyerDialog} onClose={()=>setAddingBuyer(false)}>
    <div className="payment-row"><h2 id={buyerHeading}>Add a buyer</h2>
      <button type="button" className="text-link" onClick={()=>buyerDialog.current?.close()}>Cancel</button></div>
    {addingBuyer && <CashBuyerForm initial={legacyBuyer} onSaved={id=>{
      setBuyerId(id);
      buyerDialog.current?.close();
    }}/>}
  </dialog>}</FormValidation>;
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
