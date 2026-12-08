// Mandatory-field support shared by every create / submit form (MANDATORY_FIELDS.md in brightech-jms lists the fields).
//
//   - <RequiredLabel>: the field label + a red asterisk (the input gets aria-required). Every kit field (TextInput,
//     NumberInput, TextAreaField, SelectField, DateField, ChoiceChips, LookupPicker, mobile TextArea) takes `required` and
//     renders it; a legacy string label ending in " *" is treated the same way.
//   - useRequired(spec): which mandatory fields are still empty. `ok` drives the submit button's `disabled`; `error(key)`
//     is the inline message once the user has left that field empty (blur) or tried to submit; `bind(key)` = the props to
//     spread on a kit field ({ required, error, onBlur }).
//   - <MissingFields>: "Still needed: A, B" beside a disabled submit, so the user knows why it can't be pressed yet.
// The API enforces the same fields (DTO validation -> "<Field> is required."); the UI only gets there first.
import { useCallback, useState, type ReactNode } from 'react';
const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function RequiredLabel({ children, required }: { children: ReactNode; required?: boolean }) {
  let label = children;
  let req = !!required;
  if (typeof label === 'string' && /\s\*$/.test(label)) { label = label.replace(/\s*\*$/, ''); req = true; }
  return (
    <>
      {label}
      {/* The asterisk is CSS content on an aria-hidden span: screen readers skip it (the input carries aria-required) and the
          label's DOM text stays the plain label, so getByLabel('Password', { exact: true }) keeps matching. */}
      {req && <span aria-hidden data-required-mark className="text-st-blocked-fg after:ml-[0.25em] after:content-['*']" />}
    </>
  );
}

/** true when a label / prop marks the field mandatory (used for data-required on the field wrapper). */
export const isRequiredLabel = (label: ReactNode, required?: boolean) =>
  !!required || (typeof label === 'string' && /\s\*$/.test(label));

/** Empty = undefined, null, blank text, empty array, NaN or false-y booleans are NOT empty (a "No" answer counts). */
export function isEmptyValue(v: unknown): boolean {
  if (v === undefined || v === null) return true;
  if (typeof v === 'string') return v.trim() === '';
  if (typeof v === 'number') return Number.isNaN(v);
  if (Array.isArray(v)) return v.length === 0;
  return false;
}

export type RequiredSpec = Record<string, {
  label: string;
  value: unknown;
  /** Only mandatory in this case (e.g. courier name when the channel is COURIER). Default true. */
  when?: boolean;
  /** Inline message (default "<label> is required"). */
  message?: string;
}>;

export function useRequired(spec: RequiredSpec) {
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [attempted, setAttempted] = useState(false);
  const missingKeys = Object.keys(spec).filter((k) => spec[k].when !== false && isEmptyValue(spec[k].value));
  const missing = missingKeys.map((k) => spec[k].label);
  const touch = useCallback((key: string) => setTouched((t) => (t[key] ? t : { ...t, [key]: true })), []);
  const error = (key: string): string | null => {
    if (!missingKeys.includes(key) || !(attempted || touched[key])) return null;
    return spec[key].message ?? `${spec[key].label} is required`;
  };
  return {
    /** All mandatory fields are filled. */
    ok: missingKeys.length === 0,
    /** Labels of the mandatory fields still empty, in spec order. */
    missing,
    missingKeys,
    error,
    touch,
    /** Show every missing field inline (e.g. when the user presses a disabled-looking action). */
    showAll: () => setAttempted(true),
    reset: () => { setTouched({}); setAttempted(false); },
    /** Props for a kit field: { required, error, onBlur }. */
    bind: (key: string) => ({
      required: spec[key]?.when !== false,
      error: error(key),
      onBlur: () => touch(key),
    }),
  };
}

/** "Still needed: A, B" — shown next to a submit that is disabled because mandatory fields are empty. */
export function MissingFields({ missing, className }: { missing: string[]; className?: string }) {
  if (!missing.length) return null;
  return (
    <p role="status" data-testid="missing-fields" className={cx('min-w-0 flex-1 text-[12px] leading-[16px] text-st-blocked-fg', className)}>
      Still needed: {missing.join(', ')}
    </p>
  );
}
