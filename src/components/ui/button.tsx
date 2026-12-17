import type { ButtonHTMLAttributes } from "react";

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md";

const base =
  "inline-flex items-center justify-center gap-2 font-medium tracking-tight transition-[background,color,box-shadow,transform] duration-150 disabled:cursor-not-allowed disabled:opacity-50 active:translate-y-px select-none whitespace-nowrap";

const variants: Record<Variant, string> = {
  primary:
    "bg-ink text-paper-raised shadow-[3px_3px_0_0_var(--signal)] hover:shadow-[1px_1px_0_0_var(--signal)] hover:translate-x-[2px] hover:translate-y-[2px]",
  secondary: "bg-paper-raised text-ink ring-1 ring-inset ring-rule-strong hover:bg-paper-sunken",
  ghost: "text-ink-soft hover:text-ink hover:bg-paper-sunken",
  danger:
    "bg-signal text-signal-ink shadow-[3px_3px_0_0_var(--ink)] hover:shadow-[1px_1px_0_0_var(--ink)] hover:translate-x-[2px] hover:translate-y-[2px]",
};

const sizes: Record<Size, string> = {
  sm: "h-8 px-3 text-[13px]",
  md: "h-11 px-5 text-sm",
};

export function buttonClasses(variant: Variant = "primary", size: Size = "md", extra = "") {
  return `${base} ${variants[variant]} ${sizes[size]} ${extra}`;
}

export function Button({
  variant = "primary",
  size = "md",
  className = "",
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size }) {
  return <button type={type} className={buttonClasses(variant, size, className)} {...props} />;
}

export function Spinner() {
  return (
    <span
      aria-hidden
      className="inline-block size-3.5 animate-spin rounded-full border-2 border-current border-r-transparent"
    />
  );
}
