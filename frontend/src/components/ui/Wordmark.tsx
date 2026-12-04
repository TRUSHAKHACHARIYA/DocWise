import Image from "next/image";
import { cn } from "@/lib/utils";

/** The DocWise logo mark (public/logo.png). */
export function LogoMark({ size = 28, className }: { size?: number; className?: string }) {
  // The artwork is 7:8 (width:height); size sets the height.
  return (
    <Image
      src="/logo.png"
      alt=""
      aria-hidden="true"
      width={Math.round((size * 7) / 8)}
      height={size}
      priority
      className={cn("shrink-0 select-none", className)}
    />
  );
}

/** Logo mark beside the serif wordmark. */
export default function Wordmark({
  inverted = false,
  size = "md",
  className,
}: {
  inverted?: boolean;
  size?: "sm" | "md";
  className?: string;
}) {
  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      {inverted ? (
        // On dark backgrounds the blue mark sits on a white tile so it stays legible.
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white">
          <LogoMark size={size === "sm" ? 20 : 24} />
        </span>
      ) : (
        <LogoMark size={size === "sm" ? 24 : 28} />
      )}
      <span
        className={cn(
          "font-display font-semibold tracking-tight",
          size === "sm" ? "text-lg" : "text-[22px]",
          inverted ? "text-white" : "text-[var(--ink)]"
        )}
      >
        DocWise
      </span>
    </span>
  );
}
