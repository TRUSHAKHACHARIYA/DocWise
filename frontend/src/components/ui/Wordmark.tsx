import Image from "next/image";
import { cn } from "@/lib/utils";

/**
 * The DocWise logo: the navy "D" mark on a white rounded tile
 * (public/brand/docwise-mark-navy.png). `size` is the tile's side in px.
 */
export function LogoMark({ size = 32, className }: { size?: number; className?: string }) {
  // The artwork is 630:708 (width:height) and fills about 64% of the tile.
  const markHeight = Math.round(size * 0.64);
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.24) }}
      className={cn(
        "inline-flex shrink-0 items-center justify-center border border-[var(--rule)] bg-white",
        className
      )}
    >
      <Image
        src="/brand/docwise-mark-navy.png"
        alt=""
        width={Math.round((markHeight * 630) / 708)}
        height={markHeight}
        priority
        className="select-none"
      />
    </span>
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
      <LogoMark size={size === "sm" ? 28 : 34} className={inverted ? "border-transparent" : undefined} />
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
