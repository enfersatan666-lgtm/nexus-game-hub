import React, { useState, useRef } from 'react';
import { X, User, Shield, Eye, Palette, Bell, Mic, LogOut, Camera, Save } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useApp } from '@/contexts/AppContext';
import { supabase } from '@/lib/supabase';
import { errorMessage } from '@/lib/errors';
import { getInitials, getAvatarColor } from '@/data/mockData';
import { toast } from 'sonner';

type Section = 'account' | 'profile' | 'appearance' | 'privacy' | 'notifications';

const sections: { id: Section; label: string; icon: React.ReactNode }[] = [
  { id: 'account', label: 'My Account', icon: <User className="w-4 h-4" /> },
  { id: 'profile', label: 'Profile', icon: <Camera className="w-4 h-4" /> },
  { id: 'appearance', label: 'Appearance', icon: <Palette className="w-4 h-4" /> },
  { id: 'privacy', label: 'Privacy & Safety', icon: <Shield className="w-4 h-4" /> },
  { id: 'notifications', label: 'Notifications', icon: <Bell className="w-4 h-4" /> },
];

interface UserSettingsModalProps {
  open: boolean;
  onClose: () => void;
}

const UserSettingsModal: React.FC<UserSettingsModalProps> = ({ open, onClose }) => {
  const { user, logout } = useAuth();
  const { currentUserProfile } = useApp();
  const [section, setSection] = useState<Section>('account');
  const [saving, setSaving] = useState(false);

  // Account form state
  const [username, setUsername] = useState(currentUserProfile?.username ?? user?.username ?? '');
  const [bio, setBio] = useState(currentUserProfile?.custom_status ?? '');
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(currentUserProfile?.avatar_url ?? null);
  const avatarRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const handleAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast.error('Avatar must be smaller than 5MB');
      return;
    }
    setAvatarFile(file);
    setAvatarPreview(URL.createObjectURL(file));
  };

  const handleSave = async () => {
    if (!user) return;
    setSaving(true);
    try {
      let avatarUrl = currentUserProfile?.avatar_url ?? null;

      // Upload avatar if changed
      if (avatarFile) {
        const ext = avatarFile.name.split('.').pop();
        const path = `${user.id}/avatar.${ext}`;
        const { error: uploadError } = await supabase.storage
          .from('avatars')
          .upload(path, avatarFile, { upsert: true });

        if (uploadError) {
          toast.error('Failed to upload avatar: ' + uploadError.message);
        } else {
          const { data: urlData } = supabase.storage.from('avatars').getPublicUrl(path);
          avatarUrl = urlData.publicUrl;
        }
      }

      // Update profile
      const { error } = await supabase
        .from('profiles')
        .update({
          username: username.trim() || currentUserProfile?.username,
          custom_status: bio.trim() || null,
          ...(avatarUrl !== currentUserProfile?.avatar_url ? { avatar_url: avatarUrl } : {}),
        })
        .eq('id', user.id);

      if (error) throw error;
      toast.success('Profile updated!');
    } catch (err: unknown) {
      toast.error('Failed to save: ' + errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/70" onClick={onClose} />
      <div className="relative z-10 w-full max-w-4xl h-[80vh] bg-nexus-darker border border-border rounded-lg flex overflow-hidden shadow-2xl">
        {/* Sidebar */}
        <div className="w-56 flex-shrink-0 bg-nexus-darkest py-6 px-2 flex flex-col gap-0.5">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground px-3 mb-2">User Settings</p>
          {sections.map(s => (
            <button
              key={s.id}
              onClick={() => setSection(s.id)}
              className={`flex items-center gap-2.5 w-full px-3 py-2 rounded-md text-sm transition-colors text-left ${
                section === s.id
                  ? 'bg-nexus-light/30 text-foreground font-medium'
                  : 'text-muted-foreground hover:bg-nexus-light/20 hover:text-foreground'
              }`}
            >
              {s.icon}
              {s.label}
            </button>
          ))}

          <div className="mt-auto pt-4 border-t border-border/30 mx-1">
            <button
              onClick={handleLogout}
              className="flex items-center gap-2.5 w-full px-3 py-2 rounded-md text-sm text-nexus-red hover:bg-nexus-red/10 transition-colors"
            >
              <LogOut className="w-4 h-4" />
              Log Out
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-8">
          <button
            onClick={onClose}
            className="absolute top-4 right-4 w-8 h-8 rounded-full bg-nexus-light/30 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-nexus-light/50 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>

          {/* My Account */}
          {section === 'account' && (
            <div>
              <h2 className="text-xl font-bold text-foreground mb-6">My Account</h2>

              {/* Avatar & Banner preview */}
              <div className="relative mb-8">
                <div className="h-24 rounded-t-lg bg-gradient-to-r from-primary/60 to-nexus-neon/40" />
                <div className="absolute -bottom-6 left-4">
                  <div className="relative">
                    <div
                      className="w-20 h-20 rounded-full border-4 border-nexus-darker overflow-hidden cursor-pointer"
                      onClick={() => avatarRef.current?.click()}
                    >
                      {avatarPreview ? (
                        <img src={avatarPreview} alt="Avatar" className="w-full h-full object-cover" />
                      ) : (
                        <div
                          className="w-full h-full flex items-center justify-center text-xl font-bold text-primary-foreground"
                          style={{ background: getAvatarColor(user?.id ?? '') }}
                        >
                          {getInitials(username || user?.username || '?')}
                        </div>
                      )}
                    </div>
                    <div
                      className="absolute inset-0 rounded-full bg-black/50 flex items-center justify-center opacity-0 hover:opacity-100 transition-opacity cursor-pointer"
                      onClick={() => avatarRef.current?.click()}
                    >
                      <Camera className="w-5 h-5 text-white" />
                    </div>
                  </div>
                  <input ref={avatarRef} type="file" accept="image/*" className="hidden" onChange={handleAvatarChange} />
                </div>
              </div>

              <div className="mt-10 space-y-4">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">Username</label>
                  <input
                    value={username}
                    onChange={e => setUsername(e.target.value)}
                    className="w-full bg-nexus-darkest border border-border rounded-md px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">Email</label>
                  <input
                    value={user?.email ?? ''}
                    readOnly
                    className="w-full bg-nexus-darkest border border-border rounded-md px-3 py-2 text-sm text-foreground opacity-60 cursor-not-allowed"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">Custom Status</label>
                  <input
                    value={bio}
                    onChange={e => setBio(e.target.value.slice(0, 128))}
                    placeholder="Set a custom status..."
                    className="w-full bg-nexus-darkest border border-border rounded-md px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:ring-2 focus:ring-primary/50"
                  />
                </div>
                <button
                  onClick={handleSave}
                  disabled={saving}
                  className="flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-md text-sm font-medium hover:bg-primary/90 disabled:opacity-50 transition-colors"
                >
                  <Save className="w-4 h-4" />
                  {saving ? 'Saving…' : 'Save Changes'}
                </button>
              </div>
            </div>
          )}

          {/* Profile */}
          {section === 'profile' && (
            <div>
              <h2 className="text-xl font-bold text-foreground mb-6">Profile</h2>
              <div className="bg-nexus-darker border border-border rounded-lg p-5 space-y-4">
                <div className="flex items-center gap-4">
                  <div
                    className="w-20 h-20 rounded-full flex items-center justify-center text-xl font-bold text-primary-foreground cursor-pointer overflow-hidden"
                    style={{ background: avatarPreview ? undefined : getAvatarColor(user?.id ?? '') }}
                    onClick={() => avatarRef.current?.click()}
                  >
                    {avatarPreview ? (
                      <img src={avatarPreview} alt="avatar" className="w-full h-full object-cover" />
                    ) : (
                      getInitials(username)
                    )}
                  </div>
                  <div>
                    <p className="font-semibold text-foreground">{username || user?.username}</p>
                    <p className="text-sm text-muted-foreground">#{currentUserProfile?.discriminator ?? '0000'}</p>
                    <button
                      onClick={() => avatarRef.current?.click()}
                      className="mt-1 text-xs text-primary hover:underline"
                    >
                      Change Avatar
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                    About Me <span className="normal-case font-normal">({190 - bio.length} chars left)</span>
                  </label>
                  <textarea
                    value={bio}
                    onChange={e => setBio(e.target.value.slice(0, 190))}
                    placeholder="Tell everyone a bit about yourself..."
                    rows={4}
                    className="w-full bg-nexus-darkest border border-border rounded-md px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:ring-2 focus:ring-primary/50 resize-none"
                  />
                </div>
                <button
                  onClick={handleSave}
                  disabled={saving}
                  className="flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-md text-sm font-medium hover:bg-primary/90 disabled:opacity-50 transition-colors"
                >
                  <Save className="w-4 h-4" />
                  {saving ? 'Saving…' : 'Save Changes'}
                </button>
              </div>
            </div>
          )}

          {/* Appearance */}
          {section === 'appearance' && (
            <div>
              <h2 className="text-xl font-bold text-foreground mb-6">Appearance</h2>
              <div className="space-y-6">
                <div>
                  <p className="text-sm font-semibold text-foreground mb-3">Theme</p>
                  <div className="flex gap-3">
                    {(['Dark', 'Light'] as const).map(theme => (
                      <button
                        key={theme}
                        className={`flex flex-col items-center gap-2 p-4 rounded-lg border-2 transition-colors ${
                          theme === 'Dark'
                            ? 'border-primary bg-primary/10'
                            : 'border-border hover:border-border/80'
                        }`}
                      >
                        <div className={`w-16 h-10 rounded ${theme === 'Dark' ? 'bg-nexus-darkest' : 'bg-slate-100'}`} />
                        <span className="text-sm font-medium text-foreground">{theme}</span>
                        {theme === 'Dark' && <span className="text-[10px] text-primary font-medium">Active</span>}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="text-sm font-semibold text-foreground mb-3">Message Display</p>
                  <div className="flex gap-3">
                    {(['Cozy', 'Compact'] as const).map(mode => (
                      <button
                        key={mode}
                        className={`px-4 py-2 rounded-md text-sm border transition-colors ${
                          mode === 'Cozy'
                            ? 'border-primary text-primary'
                            : 'border-border text-muted-foreground hover:border-border/80'
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between py-3 border-b border-border/30">
                  <div>
                    <p className="text-sm font-medium text-foreground">Enable Animations</p>
                    <p className="text-xs text-muted-foreground">Reduce motion for accessibility</p>
                  </div>
                  <div className="w-11 h-6 bg-primary rounded-full relative cursor-pointer">
                    <div className="w-4 h-4 bg-white rounded-full absolute top-1 right-1 transition-all" />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Privacy */}
          {section === 'privacy' && (
            <div>
              <h2 className="text-xl font-bold text-foreground mb-6">Privacy & Safety</h2>
              <div className="space-y-4">
                {[
                  { label: 'Allow DMs from server members', desc: 'People in your servers can send you direct messages', enabled: true },
                  { label: 'Show online status', desc: 'Others can see when you\'re online', enabled: true },
                  { label: 'Allow friend requests', desc: 'Anyone can send you a friend request', enabled: true },
                ].map(item => (
                  <div key={item.label} className="flex items-center justify-between py-3 border-b border-border/30">
                    <div>
                      <p className="text-sm font-medium text-foreground">{item.label}</p>
                      <p className="text-xs text-muted-foreground">{item.desc}</p>
                    </div>
                    <div className={`w-11 h-6 ${item.enabled ? 'bg-primary' : 'bg-nexus-light'} rounded-full relative cursor-pointer transition-colors`}>
                      <div className={`w-4 h-4 bg-white rounded-full absolute top-1 transition-all ${item.enabled ? 'right-1' : 'left-1'}`} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Notifications */}
          {section === 'notifications' && (
            <div>
              <h2 className="text-xl font-bold text-foreground mb-6">Notifications</h2>
              <div className="space-y-4">
                {[
                  { label: 'Desktop Notifications', desc: 'Show notifications on your desktop', enabled: true },
                  { label: 'Message Sounds', desc: 'Play sounds for new messages', enabled: true },
                  { label: 'Friend Request Alerts', desc: 'Notify when someone sends a friend request', enabled: true },
                ].map(item => (
                  <div key={item.label} className="flex items-center justify-between py-3 border-b border-border/30">
                    <div>
                      <p className="text-sm font-medium text-foreground">{item.label}</p>
                      <p className="text-xs text-muted-foreground">{item.desc}</p>
                    </div>
                    <div className={`w-11 h-6 ${item.enabled ? 'bg-primary' : 'bg-nexus-light'} rounded-full relative cursor-pointer transition-colors`}>
                      <div className={`w-4 h-4 bg-white rounded-full absolute top-1 transition-all ${item.enabled ? 'right-1' : 'left-1'}`} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default UserSettingsModal;
