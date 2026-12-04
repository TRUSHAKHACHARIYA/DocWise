import Image from "next/image";
import { cn } from "@/lib/utils";

/** The DocWise logo mark (public/brand/docwise-mark.png). */
export function LogoMark({ size = 28, className }: { size?: number; className?: string }) {
  // The artwork is 630:708 (width:height); size sets the height.
  return (
    <Image
      src="/brand/docwise-mark.png"
      alt=""
      aria-hidden="true"
      width={Math.round((size * 630) / 708)}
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
      <LogoMark size={size === "sm" ? 24 : 28} />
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
