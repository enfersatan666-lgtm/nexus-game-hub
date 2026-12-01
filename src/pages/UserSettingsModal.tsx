import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  X, UserRound, Radio, KeyRound, LogOut, Camera, Trash2, Undo2, Copy, Check, Loader2, AlertCircle, ImagePlus, Eye, EyeOff, Plus, Link2,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth, uploadPublicImage, removePublicImage } from '@/contexts/AuthContext';
import { friendlyError, validateImageFile, IMAGE_ACCEPT } from '@/lib/errors';
import { maskEmail } from '@/lib/privacy';
import { OUTPUT_PRESETS, croppedFileName } from '@/lib/imageCrop';
import ImageCropDialog from '@/components/imageCrop/ImageCropDialog';
import { getInitials, getAvatarColor } from '@/data/mockData';
import { ProfileBadges } from '@/components/dm/ProfileExtras';
import { Bell } from 'lucide-react';
import { NotificationSettings } from '@/components/notifications/NotificationSettings';
import AccountDataPanel from '@/components/account/AccountDataPanel';
import SubscriptionPanel from '@/components/billing/SubscriptionPanel';
import {
  ACCENT_PRESETS, ACTIVITY_MAX, ACTIVITY_PRESETS, LINK_LABEL_MAX, MAX_LINKS, linkHost, normalizeAccent, normalizeActivity,
  parseStoredLinks, safeAccent, sameLinks, validateLinkDrafts, type LinkDraft, type RichProfile,
} from '@/lib/profileLinks';
import { Switch } from '@/components/ui/switch';
import { getReduceEffects, setReduceEffects } from '@/lib/appearance';
import { buildReport, copyText } from '@/lib/diagnostics';
import type { Profile, PresenceStatus, ProfileLink, ProfileUpdate } from '@/types/database';

/** Columns added by migration 0004 on top of the historical ProfileUpdate. */
type FullProfilePatch = ProfileUpdate & { activity?: string | null; accent_color?: string | null; links?: ProfileLink[] };

type Tab = 'profile' | 'presence' | 'notifications' | 'account';

const TABS: { id: Tab; label: string; hint: string; icon: React.ReactNode }[] = [
  { id: 'profile', label: 'Profile', hint: 'Avatar, banner, bio', icon: <UserRound className="w-4 h-4" /> },
  { id: 'presence', label: 'Status', hint: 'Presence and custom status', icon: <Radio className="w-4 h-4" /> },
  { id: 'notifications', label: 'Notifications', hint: 'Desktop alerts and mutes', icon: <Bell className="w-4 h-4" /> },
  { id: 'account', label: 'Account', hint: 'Email, plan, data, sign out', icon: <KeyRound className="w-4 h-4" /> },
];

const STATUS_OPTIONS: { value: PresenceStatus; label: string; desc: string; dot: string }[] = [
  { value: 'online', label: 'Online', desc: 'Visible and available', dot: 'bg-nexus-green' },
  { value: 'idle', label: 'Idle', desc: 'Away from the keyboard', dot: 'bg-nexus-yellow' },
  { value: 'dnd', label: 'Do Not Disturb', desc: 'Focus mode, no interruptions', dot: 'bg-nexus-red' },
  { value: 'offline', label: 'Invisible', desc: 'Appear offline to everyone', dot: 'bg-muted-foreground' },
];

const LIMITS = { username: 32, pronouns: 40, bio: 500, customStatus: 128 } as const;

const inputCls =
  'w-full bg-nexus-darkest border border-border rounded-md px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/60 ' +
  'focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/60 transition-colors';
const labelCls = 'block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1.5';

/** Brouillon d'une image (avatar ou banniere) : nouveau fichier choisi, ou suppression demandee. */
interface ImageDraft { file: File | null; removed: boolean }
const NO_IMAGE_CHANGE: ImageDraft = { file: null, removed: false };

interface Draft {
  username: string;
  pronouns: string;
  bio: string;
  status: PresenceStatus;
  customStatus: string;
  avatar: ImageDraft;
  banner: ImageDraft;
  /** Hex text as typed ("#2ee6d0" or empty for the default). */
  accent: string;
  links: LinkDraft[];
  activity: string;
}

function draftFromProfile(profile: Profile | null, fallbackName: string): Draft {
  const p = profile as RichProfile | null;
  return {
    accent: safeAccent(p?.accent_color) ?? '',
    links: parseStoredLinks(p?.links).map(l => ({ label: l.label, url: l.url })),
    activity: p?.activity ?? '',
    username: p?.username ?? fallbackName,
    pronouns: p?.pronouns ?? '',
    bio: p?.bio ?? '',
    status: p?.status ?? 'online',
    customStatus: p?.custom_status ?? '',
    avatar: NO_IMAGE_CHANGE,
    banner: NO_IMAGE_CHANGE,
  };
}

/** Cree une URL d'apercu pour un File et la libere automatiquement. */
function useObjectUrl(file: File | null): string | null {
  const url = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  return url;
}

const StatusDot: React.FC<{ status: PresenceStatus; className?: string }> = ({ status, className = '' }) => {
  const opt = STATUS_OPTIONS.find(o => o.value === status) ?? STATUS_OPTIONS[0];
  return <span aria-hidden className={`inline-block rounded-full ${opt.dot} ${className}`} />;
};

const CharCount: React.FC<{ value: string; max: number }> = ({ value, max }) => (
  <span className={`text-[11px] tabular-nums ${value.length >= max ? 'text-nexus-yellow' : 'text-muted-foreground'}`}>
    {value.length}/{max}
  </span>
);

// ------------------------------------------------------------ IMAGE FIELD

interface ImageFieldProps {
  title: string;
  help: string;
  currentUrl: string | null;
  draft: ImageDraft;
  onChange: (d: ImageDraft) => void;
  onError: (msg: string | null) => void;
  onCropOpenChange: (open: boolean) => void;
  variant: 'avatar' | 'banner';
  fallbackLabel: string;
  fallbackColor: string;
}

const ImageField: React.FC<ImageFieldProps> = ({
  title, help, currentUrl, draft, onChange, onError, onCropOpenChange, variant, fallbackLabel, fallbackColor,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const pickedUrl = useObjectUrl(draft.file);
  const shownUrl = draft.removed ? null : pickedUrl ?? currentUrl;
  const hasChange = !!draft.file || draft.removed;
  const canRemove = !!draft.file || (!!currentUrl && !draft.removed);

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // permet de re-choisir le meme fichier
    if (!file) return;
    const problem = validateImageFile(file);
    if (problem) { onError(problem); return; }
    onError(null);
    setCropFile(file);
    onCropOpenChange(true);
  };

  const closeCropper = () => { setCropFile(null); onCropOpenChange(false); };

  const handleCropped = (blob: Blob, previewUrl: string) => {
    URL.revokeObjectURL(previewUrl); // the field builds its own preview URL from the File
    const name = croppedFileName(cropFile?.name ?? 'image', blob.type, variant);
    onChange({ file: new File([blob], name, { type: blob.type }), removed: false });
    closeCropper();
  };

  return (
    <div>
      <p className={labelCls}>{title}</p>
      <div className="flex flex-col sm:flex-row gap-4">
        {/* Square preview of the cropped result */}
        {variant === 'avatar' ? (
          <div className="flex items-end gap-3">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              aria-label={`Change ${title.toLowerCase()}`}
              className="group relative w-28 h-28 rounded-lg overflow-hidden border border-border bg-nexus-darkest focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {shownUrl ? (
                <img src={shownUrl} alt="" className="w-full h-full object-cover" />
              ) : (
                <span className="w-full h-full flex items-center justify-center text-3xl font-bold text-primary-foreground" style={{ background: fallbackColor }}>
                  {fallbackLabel}
                </span>
              )}
              <span className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity flex items-center justify-center">
                <Camera className="w-6 h-6 text-white" />
              </span>
            </button>
            {/* How it will look in chat */}
            <div className="flex flex-col items-center gap-1.5" aria-hidden>
              <div className="w-10 h-10 rounded-full overflow-hidden border border-border bg-nexus-darkest">
                {shownUrl
                  ? <img src={shownUrl} alt="" className="w-full h-full object-cover" />
                  : <span className="w-full h-full flex items-center justify-center text-xs font-bold text-primary-foreground" style={{ background: fallbackColor }}>{fallbackLabel}</span>}
              </div>
              <div className="w-6 h-6 rounded-full overflow-hidden border border-border bg-nexus-darkest">
                {shownUrl
                  ? <img src={shownUrl} alt="" className="w-full h-full object-cover" />
                  : <span className="w-full h-full block" style={{ background: fallbackColor }} />}
              </div>
              <span className="text-[10px] text-muted-foreground">in chat</span>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            aria-label={`Change ${title.toLowerCase()}`}
            className="group relative w-full sm:w-72 h-24 rounded-lg overflow-hidden border border-border bg-gradient-to-r from-primary/30 to-nexus-neon/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            {shownUrl && <img src={shownUrl} alt="" className="w-full h-full object-cover" />}
            {!shownUrl && (
              <span className="absolute inset-0 flex items-center justify-center text-xs text-foreground/70">No banner</span>
            )}
            <span className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity flex items-center justify-center">
              <ImagePlus className="w-6 h-6 text-white" />
            </span>
          </button>
        )}

        <div className="flex flex-col justify-center gap-2 min-w-0">
          <p className="text-xs text-muted-foreground">{help}</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-primary/50 text-primary hover:bg-primary/10 transition-colors"
            >
              <Camera className="w-3.5 h-3.5" />
              {shownUrl ? 'Change image' : 'Upload image'}
            </button>
            {canRemove && (
              <button
                type="button"
                onClick={() => onChange({ file: null, removed: true })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-border text-muted-foreground hover:text-nexus-red hover:border-nexus-red/50 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remove {variant}
              </button>
            )}
            {hasChange && (
              <button
                type="button"
                onClick={() => onChange(NO_IMAGE_CHANGE)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
              >
                <Undo2 className="w-3.5 h-3.5" />
                Undo
              </button>
            )}
          </div>
          {draft.file && (
            <p className="text-[11px] text-nexus-neon truncate">
              New image: {draft.file.name} ({(draft.file.size / 1024).toFixed(0)} KB) - saved when you click Save changes
            </p>
          )}
          {draft.removed && <p className="text-[11px] text-nexus-yellow">Will be removed when you click Save changes</p>}
        </div>
      </div>
      <input ref={inputRef} type="file" accept={IMAGE_ACCEPT} className="hidden" onChange={handleFile} />
      {cropFile && (
        <ImageCropDialog
          file={cropFile}
          aspect={variant === 'avatar' ? 1 : 3}
          outputWidth={OUTPUT_PRESETS[variant].w}
          outputHeight={OUTPUT_PRESETS[variant].h}
          shape={variant === 'avatar' ? 'round' : 'rect'}
          title={variant === 'avatar' ? 'Crop your avatar' : 'Crop your banner'}
          onConfirm={handleCropped}
          onCancel={closeCropper}
        />
      )}
    </div>
  );
};

// ------------------------------------------------------------ MASKED EMAIL

const EMAIL_AUTOHIDE_MS = 30_000;

/** Own email, masked by default so it is never left on screen (streamers). Visible only to its owner. */
const MaskedEmail: React.FC<{ email: string }> = ({ email }) => {
  const [revealed, setRevealed] = useState(false);
  useEffect(() => {
    if (!revealed) return;
    const t = setTimeout(() => setRevealed(false), EMAIL_AUTOHIDE_MS);
    return () => clearTimeout(t);
  }, [revealed]);

  return (
    <div>
      <label htmlFor="us-email" className={labelCls}>Email</label>
      <div className="flex items-stretch gap-2">
        <input
          id="us-email"
          value={revealed ? email : maskEmail(email)}
          readOnly
          autoComplete="off"
          spellCheck={false}
          className={`${inputCls} opacity-80 cursor-default min-w-0`}
        />
        <button
          type="button"
          onClick={() => setRevealed(r => !r)}
          aria-pressed={revealed}
          aria-label={revealed ? 'Hide email' : 'Reveal email'}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium border border-border text-muted-foreground hover:text-primary hover:border-primary/50 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          {revealed ? 'Hide' : 'Reveal'}
        </button>
      </div>
      <p className="mt-1.5 text-xs text-muted-foreground">Only you can see this. It is hidden again after 30 seconds.</p>
    </div>
  );
};

// ------------------------------------------------------------ ACCENT + LINKS

const AccentField: React.FC<{ value: string; onChange: (v: string) => void }> = ({ value, onChange }) => {
  const normalized = normalizeAccent(value);
  const invalid = value.trim() !== '' && !normalized;
  return (
    <div>
      <p className={labelCls}>Accent colour</p>
      <div role="radiogroup" aria-label="Accent colour presets" className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          role="radio"
          aria-checked={!normalized && !invalid}
          onClick={() => onChange('')}
          className={`h-8 px-2.5 rounded-md border text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
            !value.trim() ? 'border-primary text-primary bg-primary/10' : 'border-border text-muted-foreground hover:border-primary/50'
          }`}
        >
          Default
        </button>
        {ACCENT_PRESETS.map(p => {
          const on = normalized === p.value;
          return (
            <button
              key={p.value}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={p.label}
              title={p.label}
              onClick={() => onChange(p.value)}
              className={`w-8 h-8 rounded-full border-2 flex items-center justify-center transition-transform hover:scale-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-nexus-darker ${on ? 'border-foreground' : 'border-transparent'}`}
              style={{ background: p.value }}
            >
              {on && <Check className="w-4 h-4 text-black/80" />}
            </button>
          );
        })}
        <div className="flex items-center gap-2 ml-1">
          <span className="w-8 h-8 rounded-md border border-border flex-shrink-0" style={{ background: normalized ?? 'transparent' }} aria-hidden />
          <input
            value={value}
            onChange={e => onChange(e.target.value.slice(0, 7))}
            placeholder="#2ee6d0"
            aria-label="Accent colour hex value"
            aria-invalid={invalid}
            aria-describedby={invalid ? 'us-accent-err' : undefined}
            spellCheck={false}
            className={`${inputCls} w-28 font-mono ${invalid ? '!border-nexus-red' : ''}`}
          />
        </div>
      </div>
      {invalid && <p id="us-accent-err" className="mt-1.5 text-xs text-nexus-red">Use a 6-digit hex value such as #2ee6d0.</p>}
      <p className="mt-1.5 text-xs text-muted-foreground">Colours the band of your profile card.</p>
    </div>
  );
};

const LinksField: React.FC<{ links: LinkDraft[]; onChange: (l: LinkDraft[]) => void }> = ({ links, onChange }) => {
  const checked = validateLinkDrafts(links);
  const update = (i: number, patch: Partial<LinkDraft>) => onChange(links.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  return (
    <div>
      <div className="flex items-center justify-between">
        <p className={labelCls}>Links</p>
        <span className="text-[11px] tabular-nums text-muted-foreground">{links.length}/{MAX_LINKS}</span>
      </div>
      <div className="space-y-2">
        {links.map((l, i) => {
          const bad = l.url.trim() !== '' && !validateLinkDrafts([l]).links.length;
          return (
            <div key={i} className="flex flex-col sm:flex-row gap-2">
              <input
                value={l.label}
                onChange={e => update(i, { label: e.target.value.slice(0, LINK_LABEL_MAX) })}
                placeholder="Label"
                aria-label={`Link ${i + 1} label`}
                className={`${inputCls} sm:w-40`}
              />
              <input
                value={l.url}
                onChange={e => update(i, { url: e.target.value.slice(0, 300) })}
                placeholder="https://example.com"
                aria-label={`Link ${i + 1} address`}
                aria-invalid={bad}
                inputMode="url"
                autoCapitalize="off"
                spellCheck={false}
                className={`${inputCls} flex-1 min-w-0 ${bad ? '!border-nexus-red' : ''}`}
              />
              <button
                type="button"
                onClick={() => onChange(links.filter((_, j) => j !== i))}
                aria-label={`Remove link ${i + 1}`}
                className="w-9 h-9 flex-shrink-0 rounded-md border border-border text-muted-foreground hover:text-nexus-red hover:border-nexus-red/50 flex items-center justify-center transition-colors"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          );
        })}
      </div>
      {checked.error && links.some(l => l.url.trim()) && <p role="alert" className="mt-1.5 text-xs text-nexus-red">{checked.error}</p>}
      <div className="mt-2 flex items-center gap-3">
        <button
          type="button"
          disabled={links.length >= MAX_LINKS}
          onClick={() => onChange([...links, { label: '', url: '' }])}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-primary/50 text-primary hover:bg-primary/10 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          <Plus className="w-3.5 h-3.5" /> Add link
        </button>
        <p className="text-xs text-muted-foreground">https only. Shown as chips on your profile.</p>
      </div>
    </div>
  );
};

// ------------------------------------------------------------------ MODAL

// ------------------------------------------------------------ APPEARANCE + DIAGNOSTICS

/** "Reduce visual effects": flat backgrounds, no animations / blur / glows. Applied immediately, saved on this device. */
const AppearanceSection: React.FC = () => {
  const [on, setOn] = useState(getReduceEffects);
  return (
    <div className="pt-4 border-t border-border">
      <p className={labelCls}>Appearance</p>
      <div className="flex items-center justify-between gap-4 rounded-lg border border-border p-3">
        <div className="min-w-0">
          <label htmlFor="us-reduce-effects" className="block text-sm font-medium text-foreground">Reduce visual effects</label>
          <p className="text-xs text-muted-foreground">
            Turns off animations, blur, glows and gradients. Helps on slower computers. Saved on this device.
          </p>
        </div>
        <Switch
          id="us-reduce-effects"
          checked={on}
          onCheckedChange={v => { setOn(v); setReduceEffects(v); }}
          aria-label="Reduce visual effects"
        />
      </div>
    </div>
  );
};

/** Copies a scrubbed diagnostic report (recent errors, failed requests, environment) for support. */
const DiagnosticsSection: React.FC = () => {
  const copyReport = async () => {
    const ok = await copyText(buildReport());
    if (ok) toast.success('Copied — paste it into the chat');
    else toast.error('Could not copy the report. Please try again.');
  };
  return (
    <div>
      <p className={labelCls}>Diagnostics</p>
      <button
        type="button"
        onClick={copyReport}
        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium border border-border text-muted-foreground hover:text-primary hover:border-primary/50 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <Copy className="w-3.5 h-3.5" />
        Copy diagnostic report
      </button>
      <p className="mt-1.5 text-xs text-muted-foreground">Recent errors and technical details only. Emails and tokens are removed.</p>
    </div>
  );
};

interface UserSettingsModalProps {
  open: boolean;
  onClose: () => void;
}

const UserSettingsModal: React.FC<UserSettingsModalProps> = ({ open, onClose }) => {
  const { user, profile, logout, updateProfile } = useAuth();
  const [tab, setTab] = useState<Tab>('profile');
  const [draft, setDraft] = useState<Draft>(() => draftFromProfile(profile, user?.username ?? ''));
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [cropOpen, setCropOpen] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  const patchDraft = useCallback((p: Partial<Draft>) => setDraft(d => ({ ...d, ...p })), []);

  // (Re)initialise the draft each time the modal opens, or when the profile row arrives.
  const profileId = profile?.id;
  useEffect(() => {
    if (!open) return;
    setDraft(draftFromProfile(profile, user?.username ?? ''));
    setFormError(null);
    setConfirmDiscard(false);
    setCropOpen(false);
    setTab('profile');
    requestAnimationFrame(() => dialogRef.current?.focus());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, profileId]);

  const avatarPreview = useObjectUrl(draft.avatar.file);
  const bannerPreview = useObjectUrl(draft.banner.file);

  const rich = (profile ?? {}) as RichProfile;
  const linksDirty = useMemo(() => {
    const checked = validateLinkDrafts(draft.links);
    return checked.error !== null || !sameLinks(checked.links, parseStoredLinks(rich.links));
  }, [draft.links, rich.links]);

  const dirty = useMemo(() => {
    if (!profile) return false;
    return (
      draft.username.trim() !== profile.username ||
      draft.pronouns.trim() !== (profile.pronouns ?? '') ||
      draft.bio.trim() !== (profile.bio ?? '') ||
      draft.status !== profile.status ||
      draft.customStatus.trim() !== (profile.custom_status ?? '') ||
      !!draft.avatar.file || draft.avatar.removed ||
      !!draft.banner.file || draft.banner.removed ||
      (normalizeAccent(draft.accent) ?? (draft.accent.trim() || null)) !== safeAccent(rich.accent_color) ||
      linksDirty ||
      (normalizeActivity(draft.activity) ?? '') !== (rich.activity ?? '')
    );
  }, [draft, profile, rich.accent_color, rich.activity, linksDirty]);

  const requestClose = useCallback(() => {
    if (saving) return;
    if (dirty) { setConfirmDiscard(true); return; }
    onClose();
  }, [dirty, saving, onClose]);

  useEffect(() => {
    if (!open) return;
    // While the crop dialog is open, Esc only closes the cropper.
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !cropOpen && !e.defaultPrevented) requestClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, requestClose, cropOpen]);

  if (!open) return null;

  const handleCancel = () => {
    setDraft(draftFromProfile(profile, user?.username ?? ''));
    setFormError(null);
    setConfirmDiscard(false);
  };

  const handleDiscardAndClose = () => {
    handleCancel();
    onClose();
  };

  const validate = (): string | null => {
    const name = draft.username.trim();
    if (name.length < 2) return 'Username must be at least 2 characters.';
    if (name.length > LIMITS.username) return `Username must be at most ${LIMITS.username} characters.`;
    if (draft.accent.trim() && !normalizeAccent(draft.accent)) return 'Accent colour must be a hex value like #2ee6d0.';
    const checked = validateLinkDrafts(draft.links);
    if (checked.error) return checked.error;
    return null;
  };

  const handleSave = async () => {
    if (!user || !profile || saving || !dirty) return;
    const problem = validate();
    if (problem) { setFormError(problem); setTab('profile'); return; }

    setSaving(true);
    setFormError(null);
    setConfirmDiscard(false);
    try {
      const patch: FullProfilePatch = {};
      const name = draft.username.trim();
      if (name !== profile.username) patch.username = name;
      if (draft.pronouns.trim() !== (profile.pronouns ?? '')) patch.pronouns = draft.pronouns.trim() || null;
      if (draft.bio.trim() !== (profile.bio ?? '')) patch.bio = draft.bio.trim() || null;
      if (draft.status !== profile.status) patch.status = draft.status;
      if (draft.customStatus.trim() !== (profile.custom_status ?? '')) patch.custom_status = draft.customStatus.trim() || null;

      const accent = normalizeAccent(draft.accent);
      if (accent !== safeAccent(rich.accent_color)) patch.accent_color = accent;
      if (linksDirty) patch.links = validateLinkDrafts(draft.links).links;
      const activity = normalizeActivity(draft.activity);
      if ((activity ?? '') !== (rich.activity ?? '')) patch.activity = activity;

      // 1) Images first: if an upload fails, nothing is saved and the user is told why.
      if (draft.avatar.file) {
        try { patch.avatar_url = await uploadPublicImage(user.id, 'avatar', draft.avatar.file); }
        catch (e) { throw new Error('Avatar upload failed. ' + friendlyError(e)); }
      } else if (draft.avatar.removed) {
        patch.avatar_url = null;
      }
      if (draft.banner.file) {
        try { patch.banner_url = await uploadPublicImage(user.id, 'banner', draft.banner.file); }
        catch (e) { throw new Error('Banner upload failed. ' + friendlyError(e)); }
      } else if (draft.banner.removed) {
        patch.banner_url = null;
      }

      // 2) Persist to profiles; AuthContext then exposes the fresh row to the whole app.
      const res = await updateProfile(patch);
      if (res.error || !res.profile) throw new Error(res.error ?? 'Could not save your profile.');

      // 3) Best-effort cleanup of removed files (after the row no longer points to them).
      if (draft.avatar.removed && !draft.avatar.file) void removePublicImage(user.id, 'avatar');
      if (draft.banner.removed && !draft.banner.file) void removePublicImage(user.id, 'banner');

      setDraft(draftFromProfile(res.profile, user.username));
      toast.success('Profile saved');
    } catch (err) {
      const msg = friendlyError(err);
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    onClose();
  };

  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(c => (c === key ? null : c)), 1800);
    } catch {
      toast.error('Could not copy to the clipboard.');
    }
  };

  const previewAccent = normalizeAccent(draft.accent);
  const previewActivity = normalizeActivity(draft.activity);
  const previewLinks = validateLinkDrafts(draft.links).links;
  const tag = profile?.discriminator ?? user?.discriminator ?? '0000';
  const shownName = draft.username.trim() || user?.username || '?';
  const avatarUrl = draft.avatar.removed ? null : avatarPreview ?? profile?.avatar_url ?? null;
  const bannerUrl = draft.banner.removed ? null : bannerPreview ?? profile?.banner_url ?? null;
  const fallbackColor = getAvatarColor(user?.id ?? '');
  const memberSince = profile?.created_at
    ? new Date(profile.created_at).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })
    : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center sm:p-4">
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={requestClose} aria-hidden />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="user-settings-title"
        tabIndex={-1}
        className="relative z-10 w-full max-w-4xl h-full sm:h-[85vh] bg-nexus-darker sm:border border-border sm:rounded-xl flex flex-col md:flex-row overflow-hidden shadow-[0_0_0_1px_hsl(var(--primary)/0.15),0_0_40px_hsl(var(--primary)/0.12)] focus:outline-none"
      >
        {/* Sidebar tabs */}
        <nav aria-label="User settings" className="md:w-60 flex-shrink-0 bg-nexus-darkest border-b md:border-b-0 md:border-r border-border p-2 md:py-6 flex md:flex-col gap-1 overflow-x-auto">
          <h2 id="user-settings-title" className="hidden md:block text-[10px] font-semibold uppercase tracking-widest text-primary px-3 mb-2">
            User settings
          </h2>
          <div role="tablist" aria-orientation="vertical" className="flex md:flex-col gap-1 flex-1 md:flex-none">
            {TABS.map(t => (
              <button
                key={t.id}
                role="tab"
                id={`tab-${t.id}`}
                aria-selected={tab === t.id}
                aria-controls={`panel-${t.id}`}
                onClick={() => setTab(t.id)}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-md text-sm text-left whitespace-nowrap transition-colors border-l-2 ${
                  tab === t.id
                    ? 'bg-primary/10 text-primary border-primary font-medium'
                    : 'border-transparent text-muted-foreground hover:bg-nexus-light/20 hover:text-foreground'
                }`}
              >
                {t.icon}
                <span className="flex flex-col leading-tight">
                  <span>{t.label}</span>
                  <span className="hidden md:block text-[10px] font-normal text-muted-foreground">{t.hint}</span>
                </span>
              </button>
            ))}
          </div>
          <button
            onClick={handleLogout}
            className="md:mt-auto flex items-center gap-2.5 px-3 py-2 rounded-md text-sm text-nexus-red hover:bg-nexus-red/10 transition-colors whitespace-nowrap"
          >
            <LogOut className="w-4 h-4" />
            Log out
          </button>
        </nav>

        {/* Content */}
        <div className="flex-1 min-w-0 flex flex-col relative">
          <button
            onClick={requestClose}
            aria-label="Close settings"
            className="absolute top-3 right-3 z-10 w-8 h-8 rounded-full border border-border flex items-center justify-center text-muted-foreground hover:text-foreground hover:border-primary/60 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="flex-1 overflow-y-auto p-5 sm:p-8">
            {!profile && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                <Loader2 className="w-4 h-4 animate-spin" /> Loading your profile...
              </div>
            )}

            {profile && tab === 'profile' && (
              <section role="tabpanel" id="panel-profile" aria-labelledby="tab-profile" className="space-y-7">
                <header>
                  <h3 className="text-xl font-bold text-foreground">Profile</h3>
                  <p className="text-sm text-muted-foreground">This is how other people see you across Nexus.</p>
                </header>

                {/* Live preview */}
                <div className="rounded-xl border border-border bg-nexus-darkest overflow-hidden max-w-md" aria-label="Profile preview">
                  <div
                    className="h-24 bg-gradient-to-r from-primary/40 to-nexus-neon/20 relative"
                    style={previewAccent ? { background: `linear-gradient(135deg, ${previewAccent}, ${previewAccent}66)` } : undefined}
                  >
                    {bannerUrl && <img src={bannerUrl} alt="" className="absolute inset-0 w-full h-full object-cover" />}
                    {previewAccent && <span aria-hidden className="absolute inset-x-0 bottom-0 h-1" style={{ background: previewAccent }} />}
                  </div>
                  <div className="px-4 pb-4">
                    <div className="-mt-9 flex items-end justify-between">
                      <div className="relative">
                        <div className="w-[72px] h-[72px] rounded-full overflow-hidden border-4 border-nexus-darkest bg-nexus-darkest">
                          {avatarUrl ? (
                            <img src={avatarUrl} alt={`${shownName}'s avatar`} className="w-full h-full object-cover" />
                          ) : (
                            <span className="w-full h-full flex items-center justify-center text-xl font-bold text-primary-foreground" style={{ background: fallbackColor }}>
                              {getInitials(shownName)}
                            </span>
                          )}
                        </div>
                        <StatusDot status={draft.status} className="absolute bottom-0.5 right-0.5 w-4 h-4 border-[3px] border-nexus-darkest" />
                      </div>
                    </div>
                    <p className="mt-2 text-base font-bold text-foreground break-words">
                      {shownName}
                      <span className="text-sm font-normal text-muted-foreground">#{tag}</span>
                    </p>
                    {draft.pronouns.trim() && <p className="text-xs text-muted-foreground">{draft.pronouns.trim()}</p>}
                    {draft.customStatus.trim() && (
                      <p className="mt-1 text-xs text-nexus-neon break-words">{draft.customStatus.trim()}</p>
                    )}
                    {previewActivity && <p className="mt-1 text-xs text-foreground/80 break-words">{previewActivity}</p>}
                    <ProfileBadges badges={rich.badges} className="mt-2" />
                    {previewLinks.length > 0 && (
                      <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Links">
                        {previewLinks.map((l, i) => (
                          <li key={i} className="inline-flex items-center gap-1 max-w-full px-2 py-1 rounded-md border text-[11px] text-foreground/90 bg-nexus-raised" style={previewAccent ? { borderColor: `${previewAccent}88` } : undefined} title={linkHost(l.url)}>
                            <Link2 className="w-3 h-3 flex-shrink-0" />
                            <span className="truncate">{l.label}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {draft.bio.trim() && (
                      <p className="mt-3 pt-3 border-t border-border text-xs text-foreground/90 whitespace-pre-wrap break-words">
                        {draft.bio.trim()}
                      </p>
                    )}
                  </div>
                </div>

                <ImageField
                  variant="avatar"
                  title="Avatar"
                  help="PNG, JPEG, WebP or GIF, up to 5 MB. You will crop it to a square (shown as a circle) before saving."
                  currentUrl={profile.avatar_url}
                  draft={draft.avatar}
                  onChange={avatar => patchDraft({ avatar })}
                  onError={setFormError}
                  onCropOpenChange={setCropOpen}
                  fallbackLabel={getInitials(shownName)}
                  fallbackColor={fallbackColor}
                />

                <ImageField
                  variant="banner"
                  title="Banner"
                  help="PNG, JPEG, WebP or GIF, up to 5 MB. You will crop it to a wide 3:1 banner before saving."
                  currentUrl={profile.banner_url}
                  draft={draft.banner}
                  onChange={banner => patchDraft({ banner })}
                  onError={setFormError}
                  onCropOpenChange={setCropOpen}
                  fallbackLabel=""
                  fallbackColor={fallbackColor}
                />

                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="us-username" className={labelCls}>Username</label>
                    <div className="flex items-stretch">
                      <input
                        id="us-username"
                        value={draft.username}
                        onChange={e => patchDraft({ username: e.target.value.slice(0, LIMITS.username) })}
                        autoComplete="off"
                        className={`${inputCls} rounded-r-none`}
                      />
                      <span className="px-3 flex items-center text-sm text-muted-foreground bg-nexus-light/20 border border-l-0 border-border rounded-r-md tabular-nums" title="Your tag is assigned automatically">
                        #{tag}
                      </span>
                    </div>
                  </div>
                  <div>
                    <div className="flex items-center justify-between">
                      <label htmlFor="us-pronouns" className={labelCls}>Pronouns</label>
                      <CharCount value={draft.pronouns} max={LIMITS.pronouns} />
                    </div>
                    <input
                      id="us-pronouns"
                      value={draft.pronouns}
                      onChange={e => patchDraft({ pronouns: e.target.value.slice(0, LIMITS.pronouns) })}
                      placeholder="e.g. they/them"
                      className={inputCls}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label htmlFor="us-bio" className={labelCls}>About me</label>
                    <CharCount value={draft.bio} max={LIMITS.bio} />
                  </div>
                  <textarea
                    id="us-bio"
                    value={draft.bio}
                    onChange={e => patchDraft({ bio: e.target.value.slice(0, LIMITS.bio) })}
                    placeholder="Tell everyone a bit about yourself..."
                    rows={4}
                    className={`${inputCls} resize-none`}
                  />
                </div>

                <AccentField value={draft.accent} onChange={accent => patchDraft({ accent })} />

                <LinksField links={draft.links} onChange={links => patchDraft({ links })} />
              </section>
            )}

            {profile && tab === 'presence' && (
              <section role="tabpanel" id="panel-presence" aria-labelledby="tab-presence" className="space-y-7 max-w-xl">
                <header>
                  <h3 className="text-xl font-bold text-foreground">Status</h3>
                  <p className="text-sm text-muted-foreground">Choose how you appear in member lists and direct messages.</p>
                </header>

                <div role="radiogroup" aria-label="Presence status" className="grid sm:grid-cols-2 gap-3">
                  {STATUS_OPTIONS.map(o => {
                    const selected = draft.status === o.value;
                    return (
                      <button
                        key={o.value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => patchDraft({ status: o.value })}
                        className={`flex items-center gap-3 p-3 rounded-lg border text-left transition-all ${
                          selected
                            ? 'border-primary bg-primary/10 shadow-[0_0_14px_hsl(var(--primary)/0.2)]'
                            : 'border-border hover:border-primary/40 hover:bg-nexus-light/10'
                        }`}
                      >
                        <StatusDot status={o.value} className="w-3.5 h-3.5 flex-shrink-0" />
                        <span className="min-w-0">
                          <span className="block text-sm font-medium text-foreground">{o.label}</span>
                          <span className="block text-xs text-muted-foreground">{o.desc}</span>
                        </span>
                        {selected && <Check className="w-4 h-4 text-primary ml-auto flex-shrink-0" />}
                      </button>
                    );
                  })}
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label htmlFor="us-custom" className={labelCls}>Custom status</label>
                    <CharCount value={draft.customStatus} max={LIMITS.customStatus} />
                  </div>
                  <div className="relative">
                    <input
                      id="us-custom"
                      value={draft.customStatus}
                      onChange={e => patchDraft({ customStatus: e.target.value.slice(0, LIMITS.customStatus) })}
                      placeholder="What's on your mind?"
                      className={`${inputCls} pr-9`}
                    />
                    {draft.customStatus && (
                      <button
                        type="button"
                        onClick={() => patchDraft({ customStatus: '' })}
                        aria-label="Clear custom status"
                        className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label htmlFor="us-activity" className={labelCls}>Activity</label>
                    <CharCount value={draft.activity} max={ACTIVITY_MAX} />
                  </div>
                  <div className="flex flex-wrap gap-1.5 mb-2" role="group" aria-label="Activity presets">
                    {ACTIVITY_PRESETS.map(pr => (
                      <button
                        key={pr}
                        type="button"
                        onClick={() => { patchDraft({ activity: `${pr} ` }); requestAnimationFrame(() => document.getElementById('us-activity')?.focus()); }}
                        className="px-2.5 py-1 rounded-full border border-border text-xs text-muted-foreground hover:text-primary hover:border-primary/50 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        {pr}
                      </button>
                    ))}
                  </div>
                  <div className="relative">
                    <input
                      id="us-activity"
                      value={draft.activity}
                      onChange={e => patchDraft({ activity: e.target.value.slice(0, ACTIVITY_MAX) })}
                      placeholder="Playing Valorant"
                      className={`${inputCls} pr-9`}
                    />
                    {draft.activity && (
                      <button
                        type="button"
                        onClick={() => patchDraft({ activity: '' })}
                        aria-label="Clear activity"
                        className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <p className="mt-1.5 text-xs text-muted-foreground">Shown under your name in member lists, profile cards and direct messages.</p>
                </div>

                <AppearanceSection />
              </section>
            )}

            {profile && tab === 'notifications' && (
              <section role="tabpanel" id="panel-notifications" aria-labelledby="tab-notifications" className="space-y-6 max-w-xl">
                <NotificationSettings />
              </section>
            )}

            {profile && tab === 'account' && (
              <section role="tabpanel" id="panel-account" aria-labelledby="tab-account" className="space-y-6 max-w-xl">
                <header>
                  <h3 className="text-xl font-bold text-foreground">Account</h3>
                  <p className="text-sm text-muted-foreground">Your sign-in details and identity.</p>
                </header>

                <div>
                  <MaskedEmail email={user?.email ?? ''} />
                </div>

                <div>
                  <p className={labelCls}>Your Nexus tag</p>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 bg-nexus-darkest border border-border rounded-md px-3 py-2 text-sm text-foreground">
                      {profile.username}#{profile.discriminator}
                    </code>
                    <button
                      type="button"
                      onClick={() => copy('tag', `${profile.username}#${profile.discriminator}`)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium border border-border text-muted-foreground hover:text-primary hover:border-primary/50 transition-colors"
                    >
                      {copied === 'tag' ? <Check className="w-3.5 h-3.5 text-nexus-green" /> : <Copy className="w-3.5 h-3.5" />}
                      {copied === 'tag' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <p className="mt-1.5 text-xs text-muted-foreground">Friends can add you with this tag.</p>
                </div>

                {memberSince && (
                  <div>
                    <p className={labelCls}>Member since</p>
                    <p className="text-sm text-foreground">{memberSince}</p>
                  </div>
                )}

                <div className="pt-4 border-t border-border">
                  <DiagnosticsSection />
                </div>

                <div className="pt-4 border-t border-border">
                  <SubscriptionPanel />
                </div>

                <div className="pt-4 border-t border-border">
                  <AccountDataPanel />
                </div>

                <div className="pt-4 border-t border-border">
                  <button
                    onClick={handleLogout}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium border border-nexus-red/50 text-nexus-red hover:bg-nexus-red/10 transition-colors"
                  >
                    <LogOut className="w-4 h-4" />
                    Log out
                  </button>
                </div>
              </section>
            )}
          </div>

          {/* Save bar */}
          <div
            className={`flex-shrink-0 border-t px-5 sm:px-8 py-3 flex flex-wrap items-center gap-3 transition-colors ${
              dirty ? 'border-primary/40 bg-nexus-darkest' : 'border-border bg-nexus-darker'
            }`}
          >
            <div className="flex-1 min-w-[10rem] text-sm" role="status" aria-live="polite">
              {formError ? (
                <span className="flex items-start gap-1.5 text-nexus-red">
                  <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
                  <span>{formError}</span>
                </span>
              ) : confirmDiscard ? (
                <span className="text-nexus-yellow">You have unsaved changes. Discard them?</span>
              ) : dirty ? (
                <span className="text-foreground">You have unsaved changes</span>
              ) : (
                <span className="text-muted-foreground">All changes saved</span>
              )}
            </div>

            {confirmDiscard ? (
              <>
                <button
                  onClick={() => setConfirmDiscard(false)}
                  className="px-3 py-2 rounded-md text-sm text-foreground border border-border hover:border-primary/50 transition-colors"
                >
                  Keep editing
                </button>
                <button
                  onClick={handleDiscardAndClose}
                  className="px-3 py-2 rounded-md text-sm font-medium bg-nexus-red/90 text-white hover:bg-nexus-red transition-colors"
                >
                  Discard and close
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={handleCancel}
                  disabled={!dirty || saving}
                  className="px-3 py-2 rounded-md text-sm text-muted-foreground hover:text-foreground disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleSave}
                  disabled={!dirty || saving || !profile}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-sm font-semibold bg-primary text-primary-foreground hover:bg-primary/90 shadow-[0_0_16px_hsl(var(--primary)/0.35)] disabled:opacity-40 disabled:shadow-none disabled:cursor-not-allowed transition-all"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  {saving ? 'Saving...' : 'Save changes'}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default UserSettingsModal;
