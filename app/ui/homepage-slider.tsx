"use client";

import { ArrowLeft, ArrowRight, Pause, Play } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { HomeItem } from "../../lib/homepage";
import { T } from "./common";

const narrow = "(max-width: 900px)";
function subscribe(update:()=>void) {
  const media = window.matchMedia(narrow);
  media.addEventListener("change",update);
  return ()=>media.removeEventListener("change",update);
}

export function HomepageSlider({slides,children}:{slides:HomeItem[];children:React.ReactNode}) {
  const [index,setIndex] = useState(0);
  const [step,setStep] = useState(0);
  const [playing,setPlaying] = useState(false);
  const [hovered,setHovered] = useState(false);
  const touch = useRef(0);
  const count = slides.length;
  const columns = useSyncExternalStore(subscribe,()=>window.matchMedia(narrow).matches ? 2 : 5,()=>5);
  const shown = Math.min(columns,count);
  const moving = count>shown;
  useEffect(()=>{
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = ()=>setPlaying(!motion.matches);
    update();
    motion.addEventListener("change",update);
    return ()=>motion.removeEventListener("change",update);
  },[]);
  useEffect(()=>{
    if (!playing || hovered || !moving || step) return;
    const timer = setTimeout(()=>setStep(1),3000);
    return ()=>clearTimeout(timer);
  },[playing,hovered,moving,step]);

  function move(direction:number) {
    setPlaying(false);
    if (moving && !step) setStep(direction);
  }

  // One neighboring item on each side lets the strip wrap without a jump.
  const offset = moving ? 1 : 0;
  const items = Array.from({length:shown+2*offset},(_,slot)=>{
    const position = (index+slot-offset+count)%count;
    const slide = slides[position];
    const hidden = slot<offset || slot>=shown+offset;
    const content = <>
      <img src={"/api/homepage-media/"+slide.id+"?v="+slide.revision} alt={slide.alt}
        className={slide.contain?"slide-poster":undefined}/>
      {(slide.title || slide.bangla) && <span className="slide-caption">
        <T en={slide.title||slide.bangla} bn={slide.bangla||slide.title}/>
      </span>}
    </>;
    return <div key={slot} className="home-slide" aria-hidden={hidden} inert={hidden}
      role="group" aria-roledescription="slide" aria-label={String(position+1)+" / "+count}>
      {slide.href ? <a href={slide.href} referrerPolicy="no-referrer">{content}</a> : content}
    </div>;
  });
  return <section className="home-slider" aria-label="Banglacraft" aria-roledescription="carousel"
    onFocus={event=>{if (event.target.matches("a:focus-visible")) setPlaying(false)}}>
    <h1 className="visually-hidden"><T en="Bangladesh’s craft community" bn="বাংলাদেশের হস্তশিল্পের মানুষ"/></h1>
    <div className="site-width slide-stage" aria-live={playing ? "off" : "polite"}
      onMouseEnter={()=>setHovered(true)} onMouseLeave={()=>setHovered(false)}
      onTouchStart={event=>{touch.current=event.touches[0].clientX}}
      onTouchEnd={event=>{
        const distance = touch.current-event.changedTouches[0].clientX;
        if (Math.abs(distance)>40) move(Math.sign(distance));
      }}>
      <div className="slide-track" style={{gridAutoColumns:"calc((100% + var(--gap)) / "+shown+" - var(--gap))",
        transform:"translateX(calc((100% + var(--gap)) * "+(-(offset+step)/shown)+"))",
        transition:step?"transform .5s ease":undefined}}
        onTransitionEnd={()=>{
          setIndex(current=>(current+step+count)%count);
          setStep(0);
        }}>
        {items}
      </div>
    </div>
    <div className="site-width slide-bar">
      {moving && <div className="slide-controls">
        <button className="icon-button" onClick={()=>move(-1)} aria-label="Previous slide"><ArrowLeft size={21}/></button>
        <span className="slide-count">{index+1} / {count}</span>
        <button className="icon-button" onClick={()=>move(1)} aria-label="Next slide"><ArrowRight size={21}/></button>
        <button className="icon-button" onClick={()=>setPlaying(!playing)} aria-label={playing?"Pause slideshow":"Play slideshow"}>
          {playing ? <Pause size={18}/> : <Play size={18}/>}
        </button>
      </div>}
      {children}
    </div>
  </section>;
}
