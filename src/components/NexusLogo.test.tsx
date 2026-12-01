import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import NexusLogo from './NexusLogo';

describe('NexusLogo', () => {
  it('rend la lettre N avec la taille par defaut', () => {
    const { container } = render(<NexusLogo />);
    expect(screen.getByText('N')).toBeInTheDocument();
    const root = container.firstElementChild as HTMLElement;
    expect(root.style.width).toBe('40px');
    expect(root.style.fontSize).toBe('20px');
  });
  it('applique size et className', () => {
    const { container } = render(<NexusLogo size={80} className="custom" />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.style.height).toBe('80px');
    expect(root).toHaveClass('custom');
  });
});
