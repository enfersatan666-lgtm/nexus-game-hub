import { Link, useLocation } from 'react-router-dom';
import { useEffect } from 'react';
import { Compass } from 'lucide-react';

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error('404 Error: User attempted to access non-existent route:', location.pathname);
  }, [location.pathname]);

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-nexus-darkest px-4 overflow-hidden">
      <div aria-hidden className="absolute top-1/3 left-1/2 -translate-x-1/2 w-[28rem] h-[28rem] rounded-full bg-primary/10 blur-[110px] animate-nexus-float" />
      <div className="relative text-center max-w-md">
        <p className="font-mono text-xs uppercase tracking-[0.3em] text-primary mb-4 inline-flex items-center gap-2">
          <Compass className="w-4 h-4" /> signal lost
        </p>
        <h1 className="font-display text-8xl font-bold nexus-gradient-text leading-none">404</h1>
        <p className="mt-4 text-xl font-semibold text-foreground">This page doesn't exist</p>
        <p className="mt-2 text-sm text-muted-foreground">
          The link may be broken or the page may have been moved. <span className="font-mono text-xs break-all">{location.pathname}</span>
        </p>
        <Link
          to="/"
          className="mt-8 inline-flex items-center justify-center nexus-gradient text-primary-foreground font-semibold px-6 py-2.5 rounded-lg hover:opacity-90 transition-all nexus-glow-sm"
        >
          Back to Nexus
        </Link>
      </div>
    </div>
  );
};

export default NotFound;
