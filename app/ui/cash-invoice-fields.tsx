"use client";

import { useId, useRef, useState } from "react";
import { ChevronDown, ClipboardPaste, Plus, Trash2 } from "lucide-react";
import { cashInvoiceFields, cashInvoiceSection } from "../../lib/catalog";
import { cashInvoiceLimit, cashInvoiceMoney, cashInvoiceTotals, displayCashInvoice, displayCashInvoiceDate, hasCashInvoiceData,
  parseCashInvoicePaste, type CashInvoice } from "../../lib/cash-invoices";
import { cashInvoiceRowIssues } from "../../lib/request-validation";
import { FieldGroup, FormField } from "./form-validation";

export type CashInvoiceEntry = {id: number; values: CashInvoice};
const copyFields = ["invoiceDate", "shipmentDate", "destination", "expDate"];

export function CashInvoiceFields({entries, onChange, errorRow}: {
  entries: CashInvoiceEntry[];
  onChange: (entries: CashInvoiceEntry[]) => void;
  errorRow?: number;
}) {
  const nextId = useRef(entries.length);
  const [expanded,setExpanded] = useState<Set<number>>(() => new Set([entries[0].id]));
  const [pasteOpen,setPasteOpen] = useState(false);
  const pasteButton = useRef<HTMLButtonElement>(null);
  const [source,setSource] = useState("");
  const [preview,setPreview] = useState<ReturnType<typeof parseCashInvoicePaste>>();
  const [status,setStatus] = useState("");
  const rowId = useId();
  const values = entries.map(entry=>entry.values);
  const totals = cashInvoiceTotals(values);
  const available = cashInvoiceLimit - totals.count;
  const first = values[0];
  const sourceUnit = /^\d+(?:\.\d+)?\s+(.+)$/u.exec(first.invoiceQuantity?.trim() ?? "")?.[1];
  const references = new Map<string,number>();
  const refKey = (row:CashInvoice) => row.invoice?.trim().toLowerCase() ?? "";
  for (const row of values) {
    const key = refKey(row);
    if (key) references.set(key,(references.get(key) ?? 0) + 1);
  }

  function toggle(id:number, open:boolean) {
    setExpanded(current=>{
      const updated = new Set(current);
      if (open) updated.add(id);
      else updated.delete(id);
      return updated;
    });
  }

  function append(rows:CashInvoice[]) {
    const added = rows.map(values=>({id:nextId.current++,values:displayCashInvoice(values)}));
    onChange([...entries.filter(entry=>hasCashInvoiceData(entry.values)),...added]);
    toggle(added[0].id,true);
  }

  function fillFromFirst() {
    let count = 0;
    const updated = entries.map((entry,index)=>{
      if (index===0 || !hasCashInvoiceData(entry.values)) return entry;
      const values = {...entry.values};
      let filled = false;
      for (const key of copyFields) {
        if (!values[key]?.trim() && first[key]?.trim()) {
          values[key] = first[key];
          filled = true;
        }
      }
      const quantity = values.invoiceQuantity?.trim() ?? "";
      if (sourceUnit && /^\d+(?:\.\d+)?$/.test(quantity)) {
        values.invoiceQuantity = `${quantity} ${sourceUnit}`;
        filled = true;
      }
      if (filled) count++;
      return {...entry,values};
    });
    onChange(updated);
    setStatus(count ? `Filled blanks in ${count} invoice ${count===1 ? "row" : "rows"}.` : "No matching blanks to fill.");
  }

  function copyExpValues() {
    let count = 0;
    const updated = entries.map(entry=>{
      const {invoiceValue,expValue} = entry.values;
      if (expValue?.trim() || !invoiceValue?.trim()) return entry;
      count++;
      return {...entry,values:{...entry.values,expValue:invoiceValue}};
    });
    onChange(updated);
    setStatus(count ? `Filled ${count} blank EXP ${count===1 ? "value" : "values"}.` : "No blank EXP values to fill.");
  }

  function closePaste() {
    setPasteOpen(false);
    setSource("");
    setPreview(undefined);
    pasteButton.current?.focus();
  }

  return <section className="panel cash-invoices">
    <h2>{cashInvoiceSection.title}</h2>
    <p className="muted">Enter one row per invoice on this buyer order. For quantities, enter the number and unit, such as 110 PCS.</p>
    <div className="actions">
      <button className="btn btn-outline" type="button" ref={pasteButton} aria-expanded={pasteOpen}
        disabled={!available && !pasteOpen} onClick={()=>pasteOpen ? closePaste() : setPasteOpen(true)}>
        <ClipboardPaste size={17}/>Paste from spreadsheet
      </button>
      {entries.length > 1 && <button className="text-link" type="button" onClick={fillFromFirst}>
        Fill blank dates, destinations and units from first invoice
      </button>}
      {totals.count > 0 && <button className="text-link" type="button" onClick={copyExpValues}>Copy invoice values to blank EXP values</button>}
    </div>
    {pasteOpen && <div className="cash-paste">
      <p className="muted">Copy spreadsheet cells in the order shown below. Preview the rows before adding them. You can complete missing cells after adding the rows.</p>
      <div className="table-scroll" role="region" aria-label="Spreadsheet column order and preview" tabIndex={0}>
        <table className="cash-paste-table">
          <thead><tr>{cashInvoiceFields.map(field=><th key={field.key} scope="col">{field.label}</th>)}</tr></thead>
          <tbody>{preview?.rows.map((row,index)=>{
            const issues = cashInvoiceRowIssues(row,index,false);
            return <tr key={index}>{cashInvoiceFields.map(({key,type})=>{
              const issue = issues.find(item=>item.name===`invoices-${key}`);
              return <td key={key}>{(type==="date" ? displayCashInvoiceDate(row[key]) : row[key]) || "—"}
                {issue && <span className="field-error">Row {index+1}. {issue.message}</span>}</td>;
            })}</tr>;
          })}</tbody>
        </table>
      </div>
      <FormField name="cashInvoicePaste" label="Spreadsheet rows" as="textarea" rows={3}
        value={source} onChange={event=>{setSource(event.target.value);setPreview(undefined);}}/>
      {preview?.error && <p className="field-error" role="alert">{preview.error}</p>}
      <div className="actions">
        <button className="btn btn-outline" type="button" onClick={()=>{
          const parsed = parseCashInvoicePaste(source);
          setPreview(parsed.rows.length > available ? {rows:[],error:`There is room for ${available} more invoice rows.`} : parsed);
        }}>Preview rows</button>
        {preview && preview.rows.length > 0 && <button className="btn" type="button" disabled={preview.rows.length>available} onClick={()=>{
          append(preview.rows);
          setStatus(`Added ${preview.rows.length} invoice ${preview.rows.length===1 ? "row" : "rows"}.`);
          closePaste();
        }}>Add {preview.rows.length} {preview.rows.length===1 ? "row" : "rows"}</button>}
      </div>
    </div>}
    <FieldGroup name="invoices" legend={<span className="visually-hidden">Invoice rows</span>} className="cash-invoice-group">
      <div className="cash-invoice-scroll" role="region" aria-label="Invoice entry grid" tabIndex={0}>
        <div className="cash-invoice-grid">
          <div className="cash-invoice-columns" aria-hidden="true">
            {cashInvoiceFields.map(field=><span key={field.key}>{field.label}</span>)}<span/>
          </div>
          {entries.map(({id,values},index)=>{
            const open = expanded.has(id) || errorRow===index;
            const complete = !cashInvoiceRowIssues(values,index,true).length;
            const duplicate = (references.get(refKey(values)) ?? 0)>1;
            return <div className="cash-invoice-row" key={id}>
              <button type="button" className="cash-invoice-toggle" aria-expanded={open} aria-controls={`${rowId}-${id}`}
                onClick={()=>toggle(id,!open)}>
                <strong>{values.invoice?.trim() || `Invoice ${index+1}`}</strong>
                <span>{values.invoiceValue?.trim() ? `USD ${values.invoiceValue}` : "Amount pending"}</span>
                <span>{duplicate ? "Repeated reference" : complete ? "Complete" : "Incomplete"}</span>
                <ChevronDown size={16} aria-hidden="true"/>
              </button>
              <div id={`${rowId}-${id}`} className={`cash-invoice-cells${open ? " is-open" : ""}`}
                onFocus={()=>{if (errorRow===index && !expanded.has(id)) toggle(id,true);}}>
                {cashInvoiceFields.map(({key,label,type})=><div key={key}>
                  <FormField id={`${rowId}-${id}-${key}`} name={`invoices-${key}`} row={index}
                    label={<>{label}<span className="visually-hidden">, invoice {index+1}</span></>}
                    placeholder={type==="date" ? "dd/mm/yyyy" : key==="invoiceQuantity" ? "110 PCS" : undefined}
                    inputMode={type==="decimal" ? "decimal" : undefined} maxLength={300}
                    value={values[key] ?? ""} onChange={event=>{
                      const value = event.target.value;
                      onChange(entries.map(entry=>entry.id===id ? {...entry,values:{...values,[key]:value}} : entry));
                    }} onBlur={type==="date" ? event=>{
                      const value = displayCashInvoiceDate(event.target.value);
                      if (value!==event.target.value) {
                        onChange(entries.map(entry=>entry.id===id ? {...entry,values:{...values,[key]:value}} : entry));
                      }
                    } : undefined}/>
                  {key==="invoice" && duplicate && <small className="cash-invoice-warning">Repeated invoice number</small>}
                </div>)}
                <button className="icon-button cash-invoice-remove" type="button" aria-label={`Remove invoice ${index+1}`}
                  onClick={()=>{
                    if (entries.length===1) onChange([{id,values:{}}]);
                    else onChange(entries.filter(entry=>entry.id!==id));
                  }}><Trash2 size={17} aria-hidden="true"/><span>Remove invoice</span></button>
              </div>
            </div>;
          })}
        </div>
      </div>
    </FieldGroup>
    <div className="actions">
      <button className="btn btn-outline" type="button" disabled={entries.length>=cashInvoiceLimit}
        onClick={()=>{
          const entry = {id:nextId.current++,values:{}};
          onChange([...entries,entry]);
          toggle(entry.id,true);
          requestAnimationFrame(()=>document.getElementById(`${rowId}-${entry.id}-invoice`)?.focus());
        }}><Plus size={17}/>Add invoice</button>
      {entries.length>=cashInvoiceLimit && <span className="muted">Up to {cashInvoiceLimit} invoices per application.</span>}
    </div>
    <p className="cash-invoice-totals">
      <strong>{totals.count} {totals.count===1 ? "invoice" : "invoices"}</strong>
      {totals.quantity && <span>Quantity {totals.quantity}{!totals.completeQuantity && " (partial)"}</span>}
      <span>Invoice total USD {cashInvoiceMoney(totals.invoiceCents)}</span>
      <span>EXP total USD {cashInvoiceMoney(totals.expCents)}</span>
    </p>
    <span className="visually-hidden" role="status">{status}</span>
  </section>;
}
