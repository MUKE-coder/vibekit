"use client";

import { Download } from "lucide-react";
import { track } from "zenith-analytics/client";

/**
 * The download anchor from <GuideDownload />, split out as the only client
 * component in that section.
 *
 * Why it is separate: guide-download.tsx is a server component on purpose - a
 * download link needs no client JS - but the download is one of the handful of
 * actions on this site worth measuring. Isolating the anchor keeps the heading,
 * copy and gradient markup server-rendered and ships ~15 lines of JS instead of
 * the whole band.
 *
 * Still a plain <a download>, not a <Button>: Button routes internal hrefs
 * through next/link, which tries to client-navigate to a static asset.
 */

type GuideDownloadButtonProps = {
  href: string;
  download: string;
  label: string;
  /** Which placement fired it, so the two call sites are distinguishable. */
  variant: "band" | "inline";
  className?: string;
};

export function GuideDownloadButton({
  href,
  download,
  label,
  variant,
  className,
}: GuideDownloadButtonProps) {
  return (
    <a
      href={href}
      download={download}
      // Not preventDefault'd: the browser starts the download as usual and
      // track() never throws, so analytics cannot block the file.
      onClick={() => track("guide_download", { variant })}
      className={className}
    >
      <Download className="h-4 w-4" />
      {label}
    </a>
  );
}
