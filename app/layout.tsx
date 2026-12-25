import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@fontsource/dm-sans/latin-400.css";
import "@fontsource/dm-sans/latin-500.css";
import "@fontsource/dm-sans/latin-600.css";
import "@fontsource/dm-sans/latin-700.css";
import "@fontsource/roboto/latin-600.css";
import "@fontsource/roboto/latin-600-italic.css";
import "@fontsource/roboto/latin-700.css";
import "@fontsource/noto-sans-bengali/bengali-400.css";
import "@fontsource/noto-sans-bengali/bengali-600.css";
import "./styles.css";

export const metadata: Metadata = {
  title:{ default:"Banglacraft · Bangladesh Handicrafts Manufacturers and Exporters Association",template:"%s · Banglacraft" },
  description:"Membership and export certification services from the Bangladesh Handicrafts Manufacturers and Exporters Association.",
  icons:{ icon:"/brand/logo.png" },
};
export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en" data-scroll-behavior="smooth" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html:"try{const t=localStorage.getItem('bc-theme');const l=localStorage.getItem('bc-lang');if(t==='dark')document.documentElement.dataset.theme='dark';if(l==='bn')document.documentElement.lang='bn';}catch{}" }}/></head>
    <body><a href="#main" className="skip">Skip to content</a>{children}</body></html>;
}
