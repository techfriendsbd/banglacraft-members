"use client";

import { useEffect, useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { maximumFeeBands } from "../../lib/catalog";
import { ActionForm } from "./forms";
import { FormField, useRecheckForm } from "./form-validation";

type Row = { id:number; ceiling?:number; charge?:number };

function initialRows(bands: number[][]): Row[] {
  return bands.length ? bands.map(([ceiling,charge],id)=>({ id,ceiling,charge })) : [{id:0}];
}

function FeeRows({rows,canAdd,insert,remove}: {rows:Row[];canAdd:boolean;insert:(index:number)=>void;remove:(index:number)=>void}) {
  const recheck = useRecheckForm();
  useEffect(recheck,[rows,recheck]);
  return <tbody>{rows.map(({id,ceiling,charge},index)=><tr key={id} data-band-id={id}>
    <td><FormField row={index} aria-label={`FOB ceiling (USD), row ${index+1}`} name="ceiling" inputMode="numeric" autoComplete="off" defaultValue={ceiling ?? ""}/></td>
    <td><FormField row={index} aria-label={`Flat service charge (BDT), row ${index+1}`} name="charge" inputMode="numeric" autoComplete="off" defaultValue={charge ?? ""}/></td>
    <td><div className="fee-band-actions">
      <button type="button" className="icon-button" title="Insert band below" aria-label={`Insert band after row ${index+1}`} disabled={!canAdd} onClick={()=>insert(index+1)}><Plus size={17}/></button>
      <button type="button" className="icon-button" title="Remove band" aria-label={`Remove row ${index+1}`} onClick={()=>remove(index)}><Minus size={17}/></button>
    </div></td>
  </tr>)}</tbody>;
}

export function FeeDraftForm({ effective,bands,id,minDate=effective }: {effective:string;bands:number[][];id?:string;minDate?:string}) {
  const [rows,setRows] = useState(()=>initialRows(bands));
  const [saved,setSaved] = useState(false);
  const nextId = useRef(rows.length);
  const focusRow = useRef<number | null>(null);
  const table = useRef<HTMLTableElement>(null);
  const canAdd = rows.length < maximumFeeBands;

  useEffect(()=>{
    if (focusRow.current===null) return;
    table.current?.querySelector<HTMLInputElement>(`tr[data-band-id="${focusRow.current}"] input`)?.focus();
    focusRow.current = null;
  },[rows]);

  function insert(index: number) {
    const id = nextId.current++;
    focusRow.current = id;
    setRows(current=>[...current.slice(0,index),{id},...current.slice(index)]);
    setSaved(false);
  }

  function remove(index: number) {
    if (rows.length===1) {
      const id = nextId.current++;
      focusRow.current = id;
      setRows([{id}]);
    } else {
      focusRow.current = (rows[index+1] || rows[index-1]).id;
      setRows(current=>current.filter((_,position)=>position!==index));
    }
    setSaved(false);
  }

  return <ActionForm operation="fees" base={id ? {id} : undefined} label="Save draft" onSuccess={()=>{
    if (!id) setRows(initialRows(bands));
    setSaved(true);
  }}>
    <FormField className="fee-effective" label="Effective date" type="date" name="effective" defaultValue={effective} min={minDate} required/>
    <div onChange={()=>setSaved(false)}>
      <p className="muted fee-band-help" id="fee-band-help">Enter fee bands in ascending USD order. Fully blank rows are skipped when you save.</p>
      <div className="fee-band-scroll">
        <table ref={table} className="fee-band-table" aria-label="Fee draft bands" aria-describedby="fee-band-help">
          <thead><tr><th scope="col">FOB ceiling (USD)</th><th scope="col">Flat service charge (BDT)</th><th scope="col" aria-label="Row actions"/></tr></thead>
          <FeeRows rows={rows} canAdd={canAdd} insert={insert} remove={remove}/>
        </table>
      </div>
    </div>
    <button type="button" className="btn btn-outline" disabled={!canAdd} onClick={()=>insert(rows.length)}><Plus size={17}/>Add band</button>
    {saved && <div className="notice success" role="status">Fee draft saved.</div>}
  </ActionForm>;
}
