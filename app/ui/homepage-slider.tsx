"use client";

import { ArrowLeft, ArrowRight, Pause, Play } from "lucide-react";
import { useEffect, useState } from "react";
import type { HomeItem } from "../../lib/homepage";
import { T } from "./common";

export function HomepageSlider({slides,children}:{slides:HomeItem[];children:React.ReactNode}) {
  const [currentId,setCurrentId] = useState(slides[0].id);
  const [playing,setPlaying] = useState(false);
  const [hovered,setHovered] = useState(false);
  const count = slides.length;
  const index = Math.max(0,slides.findIndex(slide=>slide.id===currentId));
  useEffect(()=>{
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = ()=>setPlaying(!motion.matches);
    update();
    motion.addEventListener("change",update);
    return ()=>motion.removeEventListener("change",update);
  },[]);
  useEffect(()=>{
    if (!playing || hovered || count<2) return;
    const timer = setTimeout(()=>setCurrentId(slides[(index+1)%count].id),3000);
    return ()=>clearTimeout(timer);
  },[playing,hovered,count,index,slides]);

  function move(step:number) {
    setPlaying(false);
    setCurrentId(slides[(index+step+count)%count].id);
  }

  return <section className="home-slider" aria-label="Banglacraft" aria-roledescription="carousel"
    onFocus={event=>{if (event.target.matches("a:focus-visible")) setPlaying(false)}}>
    <h1 className="visually-hidden"><T en="Bangladesh’s craft community" bn="বাংলাদেশের হস্তশিল্পের মানুষ"/></h1>
    <div className="slide-stage" aria-live={playing ? "off" : "polite"}
      onMouseEnter={()=>setHovered(true)} onMouseLeave={()=>setHovered(false)}>
      {slides.map((slide,i)=>{
        const caption = (slide.title || slide.bangla) && <span className="slide-caption">
          <span className="site-width"><T en={slide.title||slide.bangla} bn={slide.bangla||slide.title}/></span>
        </span>;
        const image = <img src={"/api/homepage-media/"+slide.id+"?v="+slide.revision} alt={slide.alt}
          fetchPriority={i===0?"high":"low"} className={slide.contain?"slide-poster":undefined}/>;
        return <div key={slide.id} className="home-slide" aria-hidden={i!==index} inert={i!==index}
          role="group" aria-roledescription="slide" aria-label={String(i+1)+" / "+count}>
          {slide.href ? <a href={slide.href} referrerPolicy="no-referrer">{image}{caption}</a> : <>{image}{caption}</>}
        </div>;
      })}
    </div>
    <div className="site-width slide-bar">
      {count>1 && <div className="slide-controls">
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
