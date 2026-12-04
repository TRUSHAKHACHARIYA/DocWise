"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

interface Props {
  name?: string | null;
  src?: string | null;
  className?: string;
}

/** Profile picture with the first initial as a fallback (also used if the link has expired). */
export default function Avatar({ name, src, className }: Props) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  const initial = name?.trim().charAt(0).toUpperCase() || "U";

  if (src && !failed) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt={name ? `${name}'s profile picture` : "Profile picture"} onError={() => setFailed(true)} className={cn("object-cover", className)} />;
  }
  return <div className={cn("flex items-center justify-center font-bold", className)} aria-hidden="true">{initial}</div>;
}
