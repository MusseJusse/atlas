import { Check } from './Icons';

export function Selection({ checked }: { checked: boolean }) {
  return (
    <span className={checked ? 'chk chk-on' : 'chk'} aria-hidden="true">
      {checked && <Check size={11} strokeWidth={3} />}
    </span>
  );
}
