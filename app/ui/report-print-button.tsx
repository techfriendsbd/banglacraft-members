"use client";

import { Printer } from "lucide-react";

export function PrintReportButton() {
  return <button type="button" className="btn" onClick={async () => {
    await document.fonts.ready;
    window.print();
  }}><Printer size={18} aria-hidden="true"/>Print / Save PDF</button>;
}
