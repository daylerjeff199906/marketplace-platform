import type { PhoneCountryIso } from '@marketplace/contracts';
import { Globe } from 'lucide-react';

/** Banderas simplificadas en SVG: los emojis de bandera no se ven en Windows. */
const ART: Record<PhoneCountryIso, string> = {
  PE: '<path fill="#fff" d="M0 0h24v16H0z"/><path fill="#d91023" d="M0 0h8v16H0zM16 0h8v16h-8z"/>',
  CO: '<path fill="#fcd116" d="M0 0h24v16H0z"/><path fill="#003893" d="M0 8h24v4H0z"/><path fill="#ce1126" d="M0 12h24v4H0z"/>',
  BR: '<path fill="#009c3b" d="M0 0h24v16H0z"/><path fill="#ffdf00" d="M12 2l10 6-10 6L2 8z"/><circle fill="#002776" cx="12" cy="8" r="3.4"/>',
  EC: '<path fill="#ffd100" d="M0 0h24v16H0z"/><path fill="#0072ce" d="M0 8h24v4H0z"/><path fill="#ef3340" d="M0 12h24v4H0z"/><circle fill="#8a6d3b" cx="12" cy="8" r="2.6"/>',
  BO: '<path fill="#d52b1e" d="M0 0h24v5.4H0z"/><path fill="#f9e300" d="M0 5.4h24v5.2H0z"/><path fill="#007934" d="M0 10.6h24V16H0z"/>',
  CL: '<path fill="#fff" d="M0 0h24v8H0z"/><path fill="#d52b1e" d="M0 8h24v8H0z"/><path fill="#0039a6" d="M0 0h8v8H0z"/><path fill="#fff" d="M4 1.8l.6 1.7h1.8L5 4.6l.5 1.7L4 5.3l-1.5 1L3 4.6 1.6 3.5h1.8z"/>',
  AR: '<path fill="#74acdf" d="M0 0h24v16H0z"/><path fill="#fff" d="M0 5.4h24v5.2H0z"/><circle fill="#f6b40e" cx="12" cy="8" r="1.9"/>',
  VE: '<path fill="#ffcc00" d="M0 0h24v5.4H0z"/><path fill="#00247d" d="M0 5.4h24v5.2H0z"/><path fill="#cf142b" d="M0 10.6h24V16H0z"/><g fill="#fff"><circle cx="8.5" cy="9.3" r=".6"/><circle cx="10.2" cy="8.1" r=".6"/><circle cx="12" cy="7.6" r=".6"/><circle cx="13.8" cy="8.1" r=".6"/><circle cx="15.5" cy="9.3" r=".6"/></g>',
  MX: '<path fill="#fff" d="M0 0h24v16H0z"/><path fill="#006847" d="M0 0h8v16H0z"/><path fill="#ce1126" d="M16 0h8v16h-8z"/><circle fill="#8c6239" cx="12" cy="8" r="2"/>',
  US: '<path fill="#fff" d="M0 0h24v16H0z"/><path stroke="#b22234" stroke-width="2.3" d="M0 1.2h24M0 5.8h24M0 10.3h24M0 14.9h24"/><path fill="#3c3b6e" d="M0 0h11v8H0z"/>',
  ES: '<path fill="#aa151b" d="M0 0h24v16H0z"/><path fill="#f1bf00" d="M0 4h24v8H0z"/>',
};

export function Flag({ iso }: { iso: PhoneCountryIso | null }) {
  if (!iso) return <Globe aria-hidden="true" className="size-5 shrink-0 text-fog" />;
  return (
    <svg
      viewBox="0 0 24 16"
      aria-hidden="true"
      className="h-4 w-6 shrink-0 rounded-[3px] ring-1 ring-cloud"
      dangerouslySetInnerHTML={{ __html: ART[iso] }}
    />
  );
}
