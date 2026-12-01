import React, { useEffect, useState } from 'react';
import { Ban } from 'lucide-react';
import { isHexColor } from '@/lib/permissionCompute';
import { inputCls, labelCls } from './styles';

export const ROLE_COLOR_PRESETS = [
  '#00e5ff', '#3b82f6', '#8b5cf6', '#d946ef', '#ec4899', '#ef4444',
  '#f97316', '#eab308', '#22c55e', '#14b8a6', '#94a3b8', '#f5f5f5',
];

interface Props {
  value: string | null;
  onChange: (color: string | null) => void;
  disabled?: boolean;
  previewName?: string;
}

/** Preset swatches + custom #rrggbb input with validation and a live preview. */
const RoleColorPicker: React.FC<Props> = ({ value, onChange, disabled, previewName }) => {
  const [text, setText] = useState(value ?? '');
  useEffect(() => { setText(value ?? ''); }, [value]);

  const trimmed = text.trim();
  const invalid = trimmed !== '' && !isHexColor(trimmed.startsWith('#') ? trimmed : `#${trimmed}`);

  const onText = (raw: string) => {
    setText(raw);
    const t = raw.trim();
    if (t === '') { onChange(null); return; }
    const withHash = t.startsWith('#') ? t : `#${t}`;
    if (isHexColor(withHash)) onChange(withHash.toLowerCase());
  };

  return (
    <div className="space-y-3">
      <p className={labelCls}>Role color</p>
      <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Role color presets">
        <button
          type="button"
          role="radio"
          aria-checked={value === null}
          aria-label="No color"
          title="No color"
          disabled={disabled}
          onClick={() => onChange(null)}
          className={`w-7 h-7 rounded-full border flex items-center justify-center text-muted-foreground disabled:opacity-50 ${value === null ? 'border-primary ring-2 ring-primary/50' : 'border-border hover:border-primary/60'}`}
        >
          <Ban className="w-3.5 h-3.5" />
        </button>
        {ROLE_COLOR_PRESETS.map(c => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={value?.toLowerCase() === c}
            aria-label={`Color ${c}`}
            title={c}
            disabled={disabled}
            onClick={() => onChange(c)}
            style={{ backgroundColor: c }}
            className={`w-7 h-7 rounded-full border-2 disabled:opacity-50 transition-transform hover:scale-110 ${value?.toLowerCase() === c ? 'border-foreground ring-2 ring-primary/60' : 'border-transparent'}`}
          />
        ))}
      </div>
      <div className="flex flex-wrap items-start gap-3">
        <div className="w-36">
          <label htmlFor="role-hex" className="sr-only">Custom hex color</label>
          <input
            id="role-hex"
            value={text}
            disabled={disabled}
            onChange={e => onText(e.target.value.slice(0, 7))}
            placeholder="#rrggbb"
            spellCheck={false}
            autoComplete="off"
            aria-invalid={invalid}
            className={`${inputCls} font-mono ${invalid ? '!border-nexus-red' : ''}`}
          />
          {invalid && <p className="mt-1 text-[11px] text-nexus-red" role="alert">Use the format #rrggbb.</p>}
        </div>
        <div className="flex items-center gap-2 px-3 py-2 rounded-md bg-nexus-darkest border border-border" aria-label="Preview">
          <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Preview</span>
          <span className="text-sm font-semibold" style={{ color: isHexColor(value) ? value : undefined }}>
            {previewName?.trim() || 'Username'}
          </span>
        </div>
      </div>
    </div>
  );
};

export default RoleColorPicker;
