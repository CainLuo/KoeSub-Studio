import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import { ChevronDown, Search } from "lucide-react";
import { cn } from "@/lib/cn";

const fieldBase =
  "w-full rounded-[8px] border border-line bg-panel-2 text-ink transition-[border-color,box-shadow] duration-150 placeholder:text-ink-3/80 focus:border-accent/55 focus:outline-none focus:ring-[3px] focus:ring-accent/12 disabled:opacity-50";

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(fieldBase, "h-8 px-2.5 text-[12.5px]", className)} {...rest} />;
}

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(fieldBase, "min-h-20 resize-y px-2.5 py-2 text-[12.5px]", className)} {...rest} />;
}

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export function Select({
  options,
  className,
  wrapperClassName,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & {
  options: SelectOption[];
  wrapperClassName?: string;
}) {
  return (
    <div className={cn("relative", wrapperClassName)}>
      <select
        className={cn(fieldBase, "h-8 appearance-none pl-2.5 pr-8 text-[12.5px]", className)}
        {...rest}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDown
        size={13}
        className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-3"
        aria-hidden
      />
    </div>
  );
}

export function SearchInput({
  value,
  onChange,
  placeholder,
  className,
  children,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div className={cn("relative", className)}>
      <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" />
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className={cn(fieldBase, "h-8 pl-8 pr-8 text-[12.5px]")}
      />
      {children}
    </div>
  );
}

export function Field({
  label,
  hint,
  children,
  htmlFor,
  className,
}: {
  label: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
  htmlFor?: string;
  className?: string;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={htmlFor} className="block text-[11.5px] font-medium text-ink-2">
        {label}
      </label>
      {children}
      {hint && <p className="text-[10.5px] leading-relaxed text-ink-3">{hint}</p>}
    </div>
  );
}
