"use client";

import { ChevronLeft, ChevronRight, FileText, Maximize, Minus, Plus, RotateCcw, RotateCw, X } from "lucide-react";
import type { PDFDocumentLoadingTask, PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import { useCallback, useEffect, useId, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";

export type SupportingFile = { name: string; mime: string; href: string; label?: string };
export type SupportingGroup = { label?: string; files: SupportingFile[] };
const previewTypes = ["application/pdf", "image/jpeg", "image/png"];
const unavailable = "This attachment could not be opened. Close the viewer and try again.";
const pdfChunkSize = 65536;
const fitView = {zoom:1,x:0,y:0};
const panKeys:Record<string,readonly [number,number]> = {ArrowLeft:[-40,0],ArrowRight:[40,0],ArrowUp:[0,-40],ArrowDown:[0,40]};

export function SupportingDocuments({ groups }: { groups: SupportingGroup[] }) {
  const [selected,setSelected] = useState<string|null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const title = useId();
  const files = groups.flatMap(group => group.files).filter(file => previewTypes.includes(file.mime));
  const index = files.findIndex(file => file.href === selected);
  const file = files[index];
  const open = !!file;
  useEffect(() => {
    if (open && dialog.current && !dialog.current.open) dialog.current.showModal();
  },[open]);

  return <>
    {groups.map(group => <div key={group.label ?? group.files[0].href}>
      {group.label && <h4>{group.label}</h4>}
      <ul className="file-list">{group.files.map(item => <li key={item.href}>
        <FileText size={17} aria-hidden="true"/>
        {previewTypes.includes(item.mime) ?
          <button className="text-link attachment-link" type="button" aria-haspopup="dialog" onClick={event => {
            opener.current = event.currentTarget;
            setSelected(item.href);
          }}>{item.name}</button> : <a href={item.href}>{item.name}</a>}
        {item.label && <small>{item.label}</small>}
      </li>)}</ul>
    </div>)}
    {file && createPortal(<dialog ref={dialog} className="attachment-dialog" aria-labelledby={title} onChange={event=>event.stopPropagation()} onClose={() => {
      setSelected(null);
      opener.current?.focus();
    }}>
      <header className="attachment-header"><h2 id={title}>{file.name}</h2>
        <button autoFocus className="icon-button" type="button" aria-label="Close preview" onClick={() => dialog.current?.close()}><X size={22}/></button>
      </header>
      {files.length>1 && <div className="attachment-toolbar" role="group" aria-label="Attachments">
        <button className="icon-button" type="button" aria-label="Previous attachment" title="Previous attachment" disabled={index===0} onClick={() => setSelected(files[index-1].href)}><ChevronLeft size={20}/></button>
        <output>File {index+1} of {files.length}</output>
        <button className="icon-button" type="button" aria-label="Next attachment" title="Next attachment" disabled={index===files.length-1} onClick={() => setSelected(files[index+1].href)}><ChevronRight size={20}/></button>
      </div>}
      <DocumentPreview key={file.href} file={file}/>
    </dialog>,document.body)}
  </>;
}

function PdfCanvas({ page, scale, error }: { page: PDFPageProxy; scale: number; error: (message: string) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || scale<=0) return;
    const { width,height } = page.getViewport({scale:1});
    const renderScale = Math.min(scale*window.devicePixelRatio, 4096/Math.max(width,height), Math.sqrt(12000000/(width*height)));
    const viewport = page.getViewport({scale:renderScale});
    let task: ReturnType<PDFPageProxy["render"]> | undefined;
    let active = true;
    // Let the existing bitmap scale with the gesture before repainting it at the new resolution.
    const repaint = window.setTimeout(() => {
      canvas.width = Math.max(1,Math.ceil(viewport.width));
      canvas.height = Math.max(1,Math.ceil(viewport.height));
      task = page.render({canvas,viewport});
      void task.promise.catch(() => { if (active) error(unavailable); });
    },90);
    return () => { active = false; window.clearTimeout(repaint); task?.cancel(); };
  },[page,scale,error]);
  return <canvas ref={ref} role="img" aria-label={`PDF page ${page.pageNumber}`}/>;
}

function fetchPdfRange(source: string, start: number, end: number, signal: AbortSignal) {
  return fetch(source,{headers:{Range:`bytes=${start}-${end-1}`},signal});
}

async function pdfSource(source: string, response: Response, library: typeof import("pdfjs-dist"), signal: AbortSignal, fail: () => void) {
  if (!response.ok) throw new Error("Could not retrieve the PDF.");
  const data = new Uint8Array(await response.arrayBuffer());
  if (response.status === 200) return {data};

  // Next.js omits Content-Length on dynamic route responses. The first range supplies the PDF size.
  const range = /^bytes 0-(\d+)\/(\d+)$/.exec(response.headers.get("Content-Range") ?? "");
  const length = Number(range?.[2]);
  if (response.status !== 206 || !Number.isSafeInteger(length) ||
    data.length!==Math.min(length,pdfChunkSize) || Number(range?.[1])+1!==data.length) {
    throw new Error("Invalid PDF range response.");
  }
  if (data.length === length) return {data};

  class PreviewTransport extends library.PDFDataRangeTransport {
    requestDataRange(begin: number, end: number) {
      void fetchPdfRange(source,begin,end,signal).then(async part => {
        if (part.status !== 206 || part.headers.get("Content-Range") !== `bytes ${begin}-${end-1}/${length}`) {
          throw new Error("Invalid PDF range response.");
        }
        const bytes = new Uint8Array(await part.arrayBuffer());
        if (bytes.length !== end-begin) throw new Error("Incomplete PDF range response.");
        if (!signal.aborted) this.onDataRange(begin,bytes);
      }).catch(fail);
    }
  }
  return {
    range:new PreviewTransport(length,data,true), rangeChunkSize:pdfChunkSize,
    disableStream:true, disableAutoFetch:true,
  };
}

function DocumentPreview({ file }: { file: SupportingFile }) {
  const isPdf = file.mime === "application/pdf";
  const localFile = file.href.startsWith("blob:");
  const source = localFile ? file.href : `${file.href}${file.href.includes("?") ? "&" : "?"}inline=1`;
  const [pdf,setPdf] = useState<PDFDocumentProxy>();
  const [pageNumber,setPageNumber] = useState(1);
  const [page,setPage] = useState<PDFPageProxy>();
  const [image,setImage] = useState<{width:number;height:number}>();
  const [error,setError] = useState("");
  const [password,setPassword] = useState<{ enter: (value: string) => void; incorrect: boolean }>();
  const [view,setView] = useState(fitView);
  const [rotations,setRotations] = useState<Record<number,number>>({});
  const [area,setArea] = useState({width:0,height:0});
  const [panning,setPanning] = useState(false);
  const viewport = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id:number;pointerX:number;pointerY:number;startX:number;startY:number }>(null);

  useEffect(() => {
    if (!isPdf) return;
    const controller = new AbortController();
    const {signal} = controller;
    let task: PDFDocumentLoadingTask | undefined;
    const stop = () => {
      controller.abort();
      void task?.destroy().catch(() => {});
      task = undefined;
    };
    const fail = () => {
      if (signal.aborted) return;
      stop();
      setError(unavailable);
    };
    const firstChunk = localFile ? undefined : fetchPdfRange(source,0,pdfChunkSize,signal);
    void Promise.all([import("pdfjs-dist"),firstChunk]).then(async ([library,response]) => {
      const input = response ? await pdfSource(source,response,library,signal,fail) : {url:source};
      if (signal.aborted) return;
      const directory = `/vendor/pdfjs/${library.version}/`;
      library.GlobalWorkerOptions.workerSrc = directory+"pdf.worker.min.mjs";
      library.GlobalWorkerOptions.rendererSrc = directory+"pdf.renderer.min.mjs";
      task = library.getDocument({
        ...input, cMapUrl:directory+"cmaps/", cMapPacked:true, iccUrl:directory+"iccs/",
        standardFontDataUrl:directory+"standard_fonts/", wasmUrl:directory+"wasm/",
      });
      task.onPassword = (enter: (value: string) => void, reason: number) => {
        if (!signal.aborted) setPassword({enter,incorrect:reason===library.PasswordResponses.INCORRECT_PASSWORD});
      };
      const loaded = await task.promise;
      if (!signal.aborted) setPdf(loaded);
    }).catch(fail);
    return stop;
  },[isPdf,localFile,source]);

  useEffect(() => {
    if (!pdf) return;
    let active = true;
    void pdf.getPage(pageNumber).then(loaded => { if (active) setPage(loaded); })
      .catch(() => { if (active) setError("This PDF page could not be displayed."); });
    return () => { active = false; };
  },[pdf,pageNumber]);

  useEffect(() => {
    const node = viewport.current;
    if (!node) return;
    const resize = new ResizeObserver(() => setArea({width:node.clientWidth,height:node.clientHeight}));
    resize.observe(node);
    return () => resize.disconnect();
  },[]);

  const currentPage = page?.pageNumber === pageNumber ? page : undefined;
  const dimensions = isPdf ? currentPage?.getViewport({scale:1}) : image;
  const rotation = rotations[pageNumber] ?? 0;
  const sideways = rotation%180!==0;
  const naturalWidth = dimensions?.width ?? 0;
  const naturalHeight = dimensions?.height ?? 0;
  const rotatedWidth = sideways ? naturalHeight : naturalWidth;
  const rotatedHeight = sideways ? naturalWidth : naturalHeight;
  const fittedScale = dimensions && area.width && area.height ?
    Math.min(Math.max(1,area.width-32)/rotatedWidth,Math.max(1,area.height-32)/rotatedHeight,2) : 0;
  const scale = fittedScale*view.zoom;
  const canInteract = scale>0 && !error;
  const withinView = useCallback((position:typeof fitView) => {
    const width = rotatedWidth*fittedScale*position.zoom;
    const height = rotatedHeight*fittedScale*position.zoom;
    // Leave an edge in reach when the document is dragged toward the sides.
    const limitX = Math.max(0,(area.width+width)/2-Math.min(32,width));
    const limitY = Math.max(0,(area.height+height)/2-Math.min(32,height));
    return {...position,x:Math.min(limitX,Math.max(-limitX,position.x)),y:Math.min(limitY,Math.max(-limitY,position.y))};
  },[rotatedWidth,rotatedHeight,fittedScale,area.width,area.height]);
  const position = withinView(view);

  const zoomAt = useCallback((factor:number,anchorX=0,anchorY=0) => {
    setView(previous => {
      const current = withinView(previous);
      const zoom = Math.min(5,Math.max(0.5,current.zoom*factor));
      if (zoom===current.zoom) return previous;
      const ratio = zoom/current.zoom;
      return withinView({zoom,x:anchorX+(current.x-anchorX)*ratio,y:anchorY+(current.y-anchorY)*ratio});
    });
  },[withinView]);

  useEffect(() => {
    const node = viewport.current;
    if (!node || !canInteract) return;
    const onWheel = (event:WheelEvent) => {
      if (!event.deltaY) return;
      event.preventDefault();
      if (drag.current) return;
      const bounds = node.getBoundingClientRect();
      const unit = event.deltaMode===1 ? 16 : event.deltaMode===2 ? bounds.height : 1;
      const delta = Math.max(-300,Math.min(300,event.deltaY*unit));
      zoomAt(Math.exp(-delta/450),event.clientX-bounds.left-bounds.width/2,event.clientY-bounds.top-bounds.height/2);
    };
    node.addEventListener("wheel",onWheel,{passive:false});
    return () => node.removeEventListener("wheel",onWheel);
  },[canInteract,zoomAt]);

  function changePage(number:number) {
    setError("");
    setPageNumber(number);
    setView(current => ({...current,x:0,y:0}));
  }

  function rotate(angle:number) {
    setRotations(previous => ({...previous,[pageNumber]:((previous[pageNumber] ?? 0)+angle+360)%360}));
  }

  function startPan(event:PointerEvent<HTMLDivElement>) {
    const node = event.currentTarget;
    if (!event.isPrimary || (event.button!==0 && event.button!==1) || !canInteract) return;
    event.preventDefault();
    node.focus({preventScroll:true});
    node.setPointerCapture(event.pointerId);
    drag.current = {id:event.pointerId,pointerX:event.clientX,pointerY:event.clientY,startX:position.x,startY:position.y};
    setPanning(true);
  }

  return <>
    <div className="attachment-toolbar attachment-controls">
      {isPdf && <div className="attachment-tools" role="group" aria-label="PDF pages">
        <button className="icon-button" type="button" aria-label="Previous page" title="Previous page" disabled={pageNumber<=1} onClick={() => changePage(pageNumber-1)}><ChevronLeft size={20}/></button>
        <output>{pdf ? `Page ${pageNumber} of ${pdf.numPages}` : "PDF"}</output>
        <button className="icon-button" type="button" aria-label="Next page" title="Next page" disabled={!pdf || pageNumber>=pdf.numPages} onClick={() => changePage(pageNumber+1)}><ChevronRight size={20}/></button>
      </div>}
      <div className="attachment-tools" role="group" aria-label="Zoom">
        <button className="icon-button" type="button" aria-label="Zoom out" title="Zoom out" disabled={!canInteract || view.zoom<=0.5} onClick={() => zoomAt(1/1.25)}><Minus size={20}/></button>
        <output aria-label="Zoom level">{Math.round(view.zoom*100)}%</output>
        <button className="icon-button" type="button" aria-label="Zoom in" title="Zoom in" disabled={!canInteract || view.zoom>=5} onClick={() => zoomAt(1.25)}><Plus size={20}/></button>
        <button className="icon-button" type="button" aria-label="Fit to window" title="Fit to window" disabled={!canInteract} onClick={() => setView(fitView)}><Maximize size={18}/></button>
      </div>
      <div className="attachment-tools" role="group" aria-label="Rotation">
        <button className="icon-button" type="button" aria-label="Rotate left" title="Rotate left" disabled={!scale || !!error} onClick={() => rotate(-90)}><RotateCcw size={18}/></button>
        <button className="icon-button" type="button" aria-label="Rotate right" title="Rotate right" disabled={!scale || !!error} onClick={() => rotate(90)}><RotateCw size={18}/></button>
      </div>
    </div>
    <div ref={viewport} role="region" aria-label="Document view" aria-description="Drag or use arrow keys to pan. Scroll to zoom." tabIndex={0}
      className={`attachment-viewport${panning ? " is-panning" : canInteract ? " can-pan" : ""}`}
      onPointerDown={startPan} onPointerMove={event => {
        const start = drag.current;
        if (start?.id!==event.pointerId) return;
        const x = start.startX+event.clientX-start.pointerX;
        const y = start.startY+event.clientY-start.pointerY;
        setView(current => withinView({...current,x,y}));
      }} onLostPointerCapture={() => { drag.current = null; setPanning(false); }} onKeyDown={event => {
        const step = panKeys[event.key];
        if (!canInteract || event.target!==event.currentTarget || !step) return;
        event.preventDefault();
        setView(previous => {
          const current = withinView(previous);
          return withinView({...current,x:current.x+step[0],y:current.y+step[1]});
        });
      }}>
      <div className="attachment-stage">
        {error ? <p className="notice" role="alert">{error}</p> : password ?
          <form className="attachment-password stack" onSubmit={event => {
            event.preventDefault();
            event.stopPropagation();
            password.enter(String(new FormData(event.currentTarget).get("password") ?? ""));
            setPassword(undefined);
          }}><label>{password.incorrect ? "Incorrect PDF password. Try again." : "Enter the password for this PDF"}
            <input type="password" name="password" autoComplete="off" required/></label><button className="btn" type="submit">Open PDF</button></form> : <>
          {!scale && <p role="status">Loading preview…</p>}
            <div className="attachment-media" style={{left:`calc(50% + ${position.x}px)`,top:`calc(50% + ${position.y}px)`,width:naturalWidth*scale,height:naturalHeight*scale,transform:`translate(-50%,-50%) rotate(${rotation}deg)`}}>
              {isPdf ? currentPage && !!scale && <PdfCanvas key={pageNumber} page={currentPage} scale={scale} error={setError}/> :
                // eslint-disable-next-line @next/next/no-img-element
                <img src={source} alt={file.name} draggable={false} onError={() => setError(unavailable)} onLoad={event => {
                  const {naturalWidth:width,naturalHeight:height} = event.currentTarget;
                  setImage({width,height});
                }}/>}
            </div>
        </>}
      </div>
    </div>
  </>;
}
