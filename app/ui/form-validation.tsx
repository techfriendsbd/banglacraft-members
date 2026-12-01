"use client";

import { createContext, createElement, useCallback, useContext, useEffect, useId, useRef, useState,
  type FormEvent, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { CalendarDays } from "lucide-react";
import { displayFormDate, documentError, documentMime, parseFormDate, type FieldIssue } from "../../lib/field-validation";

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
type Target = { name:string; row?:number };
const key = ({name,row}:Target) => `${name}:${row ?? ""}`;
const emptyIssues:FieldIssue[] = [];
type ValidationContext = { issues:FieldIssue[]; recheck:()=>void };
const FormValidationContext = createContext<ValidationContext>({issues:emptyIssues,recheck:()=>{}});
export const FormValidation = FormValidationContext.Provider;
export const useRecheckForm = () => useContext(FormValidationContext).recheck;

function isControl(value:EventTarget | Element | null):value is Control {
  return value instanceof HTMLInputElement || value instanceof HTMLSelectElement || value instanceof HTMLTextAreaElement;
}

function target(control:Control):Target {
  const row = control.dataset.validationRow;
  return {name:control.dataset.datePickerFor || control.name,row:row===undefined ? undefined : Number(row)};
}

function dateInputs(form:HTMLFormElement) {
  return Array.from(form.querySelectorAll<HTMLInputElement>("input[data-form-date]:enabled"));
}

export function portalFormData(form:HTMLFormElement) {
  const data = new FormData(form);
  for (const name of new Set(dateInputs(form).map(input=>input.name))) {
    const values = data.getAll(name);
    data.delete(name);
    for (const value of values) data.append(name,typeof value==="string" ? parseFormDate(value) ?? value.trim() : value);
  }
  return data;
}

export function dateFieldIssues(form:HTMLFormElement) {
  return dateInputs(form).filter(input=>input.value.trim() && !parseFormDate(input.value))
    .map(input=>({...target(input),message:"Enter a valid date in dd/MM/yyyy format."}));
}

export function nativeFieldIssues(form:HTMLFormElement) {
  const issues:FieldIssue[] = [];
  for (const control of Array.from(form.elements)) {
    if (!isControl(control) || !control.name || !control.willValidate || control.closest("[hidden]")) continue;
    const {validity} = control;
    const text = control instanceof HTMLTextAreaElement || control instanceof HTMLInputElement &&
      ["text","tel","search","url","email","password"].includes(control.type);
    let message = "";
    if (validity.badInput) message = control.validationMessage;
    else if (validity.valueMissing || (text && control.required && control.type!=="password" && control.name!=="password" && !control.value.trim())) {
      message = control instanceof HTMLSelectElement ? "Select an option." : control.type==="file" ? "Choose a file." :
        control.type==="checkbox" ? "Check this box to continue." : "Complete this field.";
    } else if (text && control.value.length>0 && control.minLength>0 && control.value.length<control.minLength) {
      message = `Use at least ${control.minLength} characters.`;
    } else if (!validity.valid) message = control.validationMessage;
    if (message) issues.push({...target(control),message});
  }
  return issues;
}

export async function uploadFieldIssue(name:string, files:File[], category:string) {
  const messages = await Promise.all(files.map(async file=>{
    let invalid:string|undefined;
    try {
      const mime = documentMime(new Uint8Array(await file.slice(0,8).arrayBuffer()));
      invalid = documentError(file.size,mime,category);
    } catch {
      invalid = "This file could not be read. Choose it again.";
    }
    return invalid && (files.length>1 ? `${file.name} — ${invalid}` : invalid);
  }));
  const message = messages.filter(Boolean).join(" ");
  return message ? {name,message} : undefined;
}

type Validator = (form:HTMLFormElement, mode:string)=>FieldIssue[]|Promise<FieldIssue[]>;

export function useFormValidation(validator:Validator) {
  const form = useRef<HTMLFormElement>(null);
  const validate = useRef(validator);
  validate.current = validator;
  const mode = useRef<string | null>(null);
  const version = useRef(0);
  const remote = useRef<FieldIssue[]>([]);
  const focus = useRef(false);
  const [issues,setIssues] = useState<FieldIssue[]>(emptyIssues);

  const run = useCallback(async (moveFocus:boolean) => {
    if (!form.current || !mode.current) return false;
    const attempt = ++version.current;
    const current = await validate.current(form.current,mode.current);
    if (attempt!==version.current) return false;
    const combined = new Map([...remote.current,...current].map(issue=>[key(issue),issue]));
    focus.current = moveFocus && combined.size>0;
    setIssues([...combined.values()]);
    return combined.size===0;
  },[]);

  const recheck = useCallback(()=>{
    if (!mode.current) return;
    remote.current = remote.current.filter(issue=>issue.row===undefined);
    void run(false);
  },[run]);
  useEffect(()=>{
    if (!focus.current) return;
    focus.current = false;
    const first = form.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (first instanceof HTMLFieldSetElement) first.querySelector<HTMLElement>("input:enabled, select:enabled, textarea:enabled")?.focus();
    else first?.focus();
  },[issues]);

  function onChange(event:FormEvent<HTMLFormElement>) {
    if (!isControl(event.target) || !mode.current) return;
    const edited = key(target(event.target));
    const group = event.target.closest<HTMLElement>("[data-validation-group]")?.dataset.validationGroup;
    remote.current = remote.current.filter(issue=>key(issue)!==edited && issue.name!==group);
    void run(false);
  }

  function submit(action="submit") {
    mode.current = action;
    remote.current = [];
    return run(true);
  }

  function showServerIssues(fields:FieldIssue[]) {
    const controls = Array.from(form.current?.querySelectorAll<HTMLElement>("[data-validation-row], [data-validation-field], [data-validation-group]") || []);
    remote.current = fields.filter(issue=>controls.some(control=>isControl(control) ? key(target(control))===key(issue) :
      control.dataset.validationGroup===issue.name));
    if (remote.current.length) void run(true);
    return remote.current.length===fields.length;
  }

  return {form,onChange,submit,showServerIssues,context:{issues,recheck}};
}

export function useFieldFeedback(name:string, row?:number, description?:string) {
  const id = useId();
  const {issues} = useContext(FormValidationContext);
  const message = issues.find(issue=>issue.name===name && issue.row===row)?.message;
  const errorId = `${id}-error`;
  const describedBy = [description,message && errorId].filter(Boolean).join(" ") || undefined;
  const control = {"data-validation-field":"", "data-validation-row":row, "aria-invalid":message ? true as const : undefined, "aria-describedby":describedBy};
  return {id,control,error:message ? <span className="field-error" id={errorId}>{message}</span> : null};
}

type FieldProps = {label?:ReactNode;className?:string;row?:number;name:string};
type ControlProps = ({as?:"input"} & InputHTMLAttributes<HTMLInputElement>) |
  ({as:"select"} & SelectHTMLAttributes<HTMLSelectElement>) | ({as:"textarea"} & TextareaHTMLAttributes<HTMLTextAreaElement>);

function DateControl({min,max,defaultValue,id,name,onBlur,row,labelId,...props}:InputHTMLAttributes<HTMLInputElement> & {row?:number;labelId?:string}) {
  const input = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [canPick,setCanPick] = useState(false);
  useEffect(()=>setCanPick(typeof HTMLInputElement.prototype.showPicker==="function"),[]);
  const hintId = `${id}-date-format`;
  const describedBy = [props["aria-describedby"],hintId].filter(Boolean).join(" ");

  function openCalendar() {
    if (!input.current || !picker.current) return;
    picker.current.value = parseFormDate(input.current.value) ?? "";
    try { picker.current.showPicker(); }
    catch { input.current.focus(); }
  }

  return <div className="date-control">
    <input {...props} id={id} name={name} ref={input} type="text" data-form-date="" inputMode="numeric"
      placeholder="dd/MM/yyyy" defaultValue={displayFormDate(String(defaultValue ?? ""))} aria-describedby={describedBy}
      onBlur={event=>{
        event.currentTarget.value = displayFormDate(event.currentTarget.value);
        onBlur?.(event);
      }}/>
    <span id={hintId} hidden>Date format dd/MM/yyyy.</span>
    {canPick && !props.disabled && !props.readOnly && <>
      <input type="date" className="date-picker" ref={picker} tabIndex={-1} aria-hidden="true" min={min} max={max}
        data-date-picker-for={name} data-validation-row={row}
        onChange={event=>{
          if (input.current) input.current.value = displayFormDate(event.currentTarget.value);
        }}/>
      <button className="icon-button" type="button" aria-label="Open calendar" aria-describedby={labelId} onClick={openCalendar}>
        <CalendarDays size={18} aria-hidden="true"/>
      </button>
    </>}
  </div>;
}

export function FormField({label,className="",row,as="input",...props}: FieldProps & ControlProps) {
  const feedback = useFieldFeedback(props.name,row,props["aria-describedby"]);
  const id = props.id || feedback.id;
  const labelId = label ? `${id}-label` : undefined;
  return <div className={`field ${className}`}>
    {label && <label id={labelId} htmlFor={id}>{label}</label>}
    {as==="input" && "type" in props && props.type==="date"
      ? <DateControl {...props as InputHTMLAttributes<HTMLInputElement>} id={id} row={row} labelId={labelId} {...feedback.control}/>
      : createElement(as,{...props,id,...feedback.control})}
    {feedback.error}
  </div>;
}

export function CheckField({children,className="",...props}:InputHTMLAttributes<HTMLInputElement> & {children:ReactNode;name:string}) {
  const feedback = useFieldFeedback(props.name,undefined,props["aria-describedby"]);
  return <div className={`field-wide ${className}`}><label className="check-field">
    <input {...props} type="checkbox" {...feedback.control}/>{children}
  </label>{feedback.error}</div>;
}

export function FieldGroup({name,legend,className="",children}: {name:string;legend:ReactNode;className?:string;children:ReactNode}) {
  const feedback = useFieldFeedback(name);
  return <fieldset className={`validation-group ${className}`} data-validation-group={name}
    aria-invalid={feedback.control["aria-invalid"]} aria-describedby={feedback.control["aria-describedby"]}>
    <legend>{legend}</legend>{children}{feedback.error}
  </fieldset>;
}
