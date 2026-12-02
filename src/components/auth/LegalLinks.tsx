import React from 'react';
import { Link } from 'react-router-dom';

/** Small footer links to the public legal pages, shown under the auth card. */
const LegalLinks: React.FC = () => (
  <nav aria-label="Legal" className="mt-4 text-xs text-muted-foreground/80">
    <Link to="/legal/terms" className="hover:text-foreground hover:underline">Terms</Link>
    <span aria-hidden className="mx-1.5">·</span>
    <Link to="/legal/privacy" className="hover:text-foreground hover:underline">Privacy</Link>
    <span aria-hidden className="mx-1.5">·</span>
    <Link to="/legal/guidelines" className="hover:text-foreground hover:underline">Guidelines</Link>
  </nav>
);

export default LegalLinks;
