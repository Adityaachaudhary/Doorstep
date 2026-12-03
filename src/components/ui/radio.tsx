"use client";

import { CircleAlert } from "lucide-react";
import type * as React from "react";
import { cn } from "@/lib/utils";

export interface RadioOption {
  value: string;
  label: string;
  description?: string;
  disabled?: boolean;
}

export interface RadioGroupProps {
  id: string;
  name: string;
  legend: string;
  options: RadioOption[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  hint?: string;
  error?: string;
  optional?: boolean;
  disabled?: boolean;
  className?: string;
}

/**
 * Native radio inputs in a fieldset: arrow keys move between options and forms submit the value
 * without extra wiring. 18 px control; the checked state is a thick primary ring around a surface dot.
 */
export function RadioGroup({
  id,
  name,
  legend,
  options,
  value,
  defaultValue,
  onValueChange,
  hint,
  error,
  optional,
  disabled,
  className,
}: RadioGroupProps) {
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ");

  return (
    <fieldset
      id={id}
      disabled={disabled}
      aria-invalid={error ? true : undefined}
      aria-describedby={describedBy || undefined}
      className={cn("flex flex-col gap-1.5", className)}
    >
      <legend className="mb-1.5 text-body-sm font-semibold text-fg">
        {legend}
        {optional ? <span className="ml-1 font-normal text-fg-muted">(optional)</span> : null}
      </legend>
      <div className="flex flex-col gap-2">
        {options.map((option) => {
          const optionId = `${id}-${option.value}`;
          return (
            <div key={option.value} className="flex items-start gap-2.5">
              <input
                type="radio"
                id={optionId}
                name={name}
                value={option.value}
                disabled={option.disabled}
                {...(value !== undefined
                  ? { checked: value === option.value, onChange: () => onValueChange?.(option.value) }
                  : {
                      defaultChecked: defaultValue === option.value,
                      onChange: () => onValueChange?.(option.value),
                    })}
                className={cn(
                  "mt-[3px] size-[18px] shrink-0 cursor-pointer appearance-none rounded-full border border-line-strong bg-surface",
                  "checked:border-[5px] checked:border-primary",
                  "disabled:cursor-not-allowed disabled:border-line disabled:bg-surface-muted checked:disabled:border-line-strong",
                  error && "border-danger",
                )}
                aria-describedby={option.description ? `${optionId}-desc` : undefined}
              />
              <label htmlFor={optionId} className="cursor-pointer text-body-sm text-fg">
                {option.label}
                {option.description ? (
                  <span id={`${optionId}-desc`} className="block text-fg-muted">
                    {option.description}
                  </span>
                ) : null}
              </label>
            </div>
          );
        })}
      </div>
      {hint ? (
        <p id={`${id}-hint`} className="text-body-sm text-fg-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} role="alert" className="flex items-start gap-1.5 text-body-sm text-danger">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" strokeWidth={1.5} />
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
