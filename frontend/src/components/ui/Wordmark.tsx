import { cn } from "@/lib/utils";

/** DocWise mark: a page with a highlighted line, beside the serif wordmark. */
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
      <span
        aria-hidden="true"
        className={cn(
          "relative flex items-end rounded-[3px] border",
          size === "sm" ? "h-6 w-5" : "h-7 w-6",
          inverted ? "border-white/70" : "border-[var(--ink)]"
        )}
      >
        <span className={cn("ml-1 rounded-[1px] bg-[var(--highlight)]", size === "sm" ? "mb-1 h-1.5 w-2.5" : "mb-1.5 h-1.5 w-3.5")} />
      </span>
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
