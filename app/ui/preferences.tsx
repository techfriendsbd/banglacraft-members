"use client";
import { Menu, Moon, Sun, X } from "lucide-react";
import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { T } from "./common";
function subscribe(callback: () => void) {
  window.addEventListener("bc-preferences",callback);
  return () => window.removeEventListener("bc-preferences",callback);
}
const hydrated = () => true;
const serverRendered = () => false;
export function Preferences() {
  const ready = useSyncExternalStore(subscribe,hydrated,serverRendered);
  const lang = useSyncExternalStore(subscribe,() => document.documentElement.lang,() => "en");
  const dark = useSyncExternalStore(subscribe,() => document.documentElement.dataset.theme === "dark",() => false);
  function change(type: "lang" | "theme", value: string) {
    if (type === "lang") document.documentElement.lang = value;
    else document.documentElement.dataset.theme = value;
    try { localStorage.setItem("bc-"+type,value); } catch {}
    window.dispatchEvent(new Event("bc-preferences"));
  }
  return <div className="preferences">
    <button type="button" title="Change language" aria-label={lang === "en" ? "Switch to Bangla" : "Switch to English"} className="icon-button language" disabled={!ready} onClick={() => change("lang",lang === "en" ? "bn" : "en")}>{lang === "en" ? "বাংলা" : "EN"}</button>
    <button type="button" className="icon-button" disabled={!ready} aria-label={dark ? "Use light mode" : "Use dark mode"} onClick={() => change("theme",dark ? "light" : "dark")}>{dark ? <Sun size={19}/> : <Moon size={18}/>}</button>
  </div>;
}
export function PublicNavigation() {
  const ready = useSyncExternalStore(subscribe,hydrated,serverRendered);
  const [shown,setShown] = useState(false);
  return <><button className="icon-button nav-toggle" type="button" disabled={!ready} aria-label={shown ? "Close navigation" : "Open navigation"} aria-expanded={shown} aria-controls="public-nav" onClick={() => setShown(!shown)}>{shown ? <X/> : <Menu/>}</button>
    <nav className={shown ? "public-nav shown" : "public-nav"} id="public-nav" aria-label="Main navigation" onClick={() => setShown(false)}>
      <Link href="/#services"><T en="Services" bn="সেবাসমূহ"/></Link><Link href="/membership"><T en="Membership" bn="সদস্যপদ"/></Link>
      <Link href="/verify"><T en="Verify certificate" bn="সনদ যাচাই"/></Link>
    </nav></>;
}
