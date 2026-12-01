"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";

/**
 * "Download" for a monthly report without leaving the page: the report loads
 * in a hidden frame with ?download=1, prints itself, and the browser's print
 * dialog offers "Save as PDF". The report page's print styles already drop the
 * sidebar and buttons, so the PDF is the same as printing the open report.
 */

/** Sent by the report in the frame once its print dialog has closed. */
const DONE_MESSAGE = "rla-report-download-done";
/** If the frame never answers (failed to load, signed out), give the button back. */
const GIVE_UP_MS = 90_000;

/** File name the browser suggests when saving: it is taken from the page title. */
export const reportFileName = (monthLabel: string) => `RLA SEO report - ${monthLabel}`;

export function useReportDownload() {
  const [downloading, setDownloading] = useState<string | null>(null);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const timerRef = useRef<number | null>(null);

  const cleanUp = () => {
    frameRef.current?.remove();
    frameRef.current = null;
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    setDownloading(null);
  };

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.data !== DONE_MESSAGE) return;
      if (event.source !== frameRef.current?.contentWindow) return;
      cleanUp();
    };
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      cleanUp();
    };
  }, []);

  /** `href` is the report page to print, e.g. /reports/2026-10 or /reports/preview?range=last-30-days. */
  const download = (href: string) => {
    if (downloading) return;
    cleanUp();
    setDownloading(href);
    const frame = document.createElement("iframe");
    frame.title = "Report download";
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    // Laid out at desktop width but invisible. It stays inside the viewport: Chrome pauses
    // rendering in frames placed off-screen, and display:none would leave nothing to print.
    Object.assign(frame.style, {
      position: "fixed",
      left: "0",
      top: "0",
      zIndex: "-1",
      width: "1200px",
      height: "900px",
      border: "0",
      opacity: "0",
      pointerEvents: "none",
    });
    frame.src = `${href}${href.includes("?") ? "&" : "?"}download=1`;
    frameRef.current = frame;
    document.body.appendChild(frame);
    timerRef.current = window.setTimeout(() => {
      toast.error("The report took too long to load. Open it and use Print / Save as PDF instead.");
      cleanUp();
    }, GIVE_UP_MS);
  };

  return { download, downloading };
}

/**
 * On the report page: when opened with ?download=1, open the print dialog as
 * soon as the report has rendered, then tell the page that asked (or, when
 * opened directly, drop the flag from the address).
 */
export function useAutoPrint(monthLabel: string) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const wanted = searchParams.get("download") === "1";

  useEffect(() => {
    if (!wanted) return;
    let cancelled = false;
    const title = document.title;
    const finish = () => {
      window.removeEventListener("afterprint", finish);
      document.title = title;
      if (window.parent !== window) {
        window.parent.postMessage(DONE_MESSAGE, window.location.origin);
      } else {
        const params = new URLSearchParams(searchParams.toString());
        params.delete("download");
        const query = params.toString();
        router.replace(query ? `?${query}` : window.location.pathname, { scroll: false });
      }
    };
    void document.fonts.ready.then(() => {
      // A moment for charts to measure themselves. Not requestAnimationFrame: it may never fire in a hidden frame.
      window.setTimeout(() => {
        if (cancelled) return;
        document.title = reportFileName(monthLabel);
        window.addEventListener("afterprint", finish);
        window.print();
      }, 300);
    });
    return () => {
      cancelled = true;
      window.removeEventListener("afterprint", finish);
    };
  }, [wanted, monthLabel, router, searchParams]);
}
