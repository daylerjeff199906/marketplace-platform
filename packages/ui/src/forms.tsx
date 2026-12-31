'use client';

import clsx from 'clsx';
import {
  useId,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';

const controlClasses =
  'block w-full rounded-input border bg-snow px-3.5 py-3 text-[15px] text-obsidian placeholder:text-ash disabled:bg-paper disabled:text-fog';

interface FieldShellProps {
  label: string;
  error?: string | undefined;
  hint?: string | undefined;
  required?: boolean | undefined;
}

export function FieldShell({
  id,
  label,
  error,
  hint,
  required,
  children,
}: FieldShellProps & { id: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-graphite">
        {label}
        {required ? (
          <span aria-hidden="true" className="text-fog">
            {' '}
            *
          </span>
        ) : null}
      </label>
      {children}
      {hint && !error ? (
        <p id={`${id}-hint`} className="text-[13px] text-fog">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p
          id={`${id}-error`}
          role="alert"
          className="flex items-start gap-1.5 text-[13px] text-err-fg"
        >
          <svg
            className="mt-0.5 size-3.5 shrink-0"
            viewBox="0 0 16 16"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1Zm-.75 3.5h1.5v4.5h-1.5V4.5Zm.75 7.75a.9.9 0 1 1 0-1.8.9.9 0 0 1 0 1.8Z" />
          </svg>
          {error}
        </p>
      ) : null}
    </div>
  );
}

export const describedBy = (id: string, error?: string, hint?: string) =>
  error ? `${id}-error` : hint ? `${id}-hint` : undefined;

export interface TextFieldProps
  extends FieldShellProps, Omit<InputHTMLAttributes<HTMLInputElement>, 'required'> {
  /** Adorno al inicio del campo: un ícono (Lucide) o un texto corto como «S/». */
  leading?: ReactNode;
}

/** Contenedor del adorno inicial; el campo reserva espacio con `pl-10`. */
function Leading({ children }: { children: ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-y-0 left-0 flex w-10 items-center justify-center text-[14px] font-medium text-fog [&>svg]:size-[18px]"
    >
      {children}
    </span>
  );
}

export function TextField({
  label,
  error,
  hint,
  required,
  className,
  leading,
  ...rest
}: TextFieldProps) {
  const id = useId();
  return (
    <FieldShell id={id} label={label} error={error} hint={hint} required={required}>
      <div className="relative">
        {leading ? <Leading>{leading}</Leading> : null}
        <input
          id={id}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, error, hint)}
          className={clsx(
            controlClasses,
            leading && 'pl-10',
            error ? 'border-err-fg' : 'border-mist',
            className,
          )}
          {...rest}
        />
      </div>
    </FieldShell>
  );
}

export function PasswordField({
  label,
  error,
  hint,
  required,
  className,
  leading: _leading,
  ...rest
}: TextFieldProps) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  return (
    <FieldShell id={id} label={label} error={error} hint={hint} required={required}>
      <div className="relative">
        <input
          id={id}
          required={required}
          type={visible ? 'text' : 'password'}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, error, hint)}
          className={clsx(
            controlClasses,
            'pr-20',
            error ? 'border-err-fg' : 'border-mist',
            className,
          )}
          {...rest}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-pressed={visible}
          className="absolute inset-y-1 right-1 rounded-button px-3 text-sm text-steel hover:bg-paper"
        >
          {visible ? 'Ocultar' : 'Mostrar'}
        </button>
      </div>
    </FieldShell>
  );
}

export interface TextareaFieldProps
  extends FieldShellProps, Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'required'> {}

export function TextareaField({
  label,
  error,
  hint,
  required,
  className,
  ...rest
}: TextareaFieldProps) {
  const id = useId();
  return (
    <FieldShell id={id} label={label} error={error} hint={hint} required={required}>
      <textarea
        id={id}
        required={required}
        rows={4}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, error, hint)}
        className={clsx(controlClasses, error ? 'border-err-fg' : 'border-mist', className)}
        {...rest}
      />
    </FieldShell>
  );
}

export interface SelectFieldProps
  extends FieldShellProps, Omit<SelectHTMLAttributes<HTMLSelectElement>, 'required'> {
  /** Ícono (Lucide) al inicio del campo. */
  leading?: ReactNode;
}

export function SelectField({
  label,
  error,
  hint,
  required,
  className,
  children,
  leading,
  ...rest
}: SelectFieldProps) {
  const id = useId();
  return (
    <FieldShell id={id} label={label} error={error} hint={hint} required={required}>
      <div className="relative">
        {leading ? <Leading>{leading}</Leading> : null}
        <select
          id={id}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, error, hint)}
          className={clsx(
            controlClasses,
            leading && 'pl-10',
            error ? 'border-err-fg' : 'border-mist',
            className,
          )}
          {...rest}
        >
          {children}
        </select>
      </div>
    </FieldShell>
  );
}

export function CheckboxField({
  label,
  error,
  className,
  ...rest
}: { label: ReactNode; error?: string | undefined } & Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'type'
>) {
  const id = useId();
  return (
    <div className={clsx('space-y-1', className)}>
      <div className="flex items-start gap-3">
        <input
          id={id}
          type="checkbox"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className="mt-0.5 size-5 shrink-0 rounded-md border-mist accent-obsidian"
          {...rest}
        />
        <label htmlFor={id} className="text-[15px] text-graphite">
          {label}
        </label>
      </div>
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-[13px] text-err-fg">
          {error}
        </p>
      ) : null}
    </div>
  );
}
