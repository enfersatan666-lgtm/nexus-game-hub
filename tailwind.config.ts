import type { Config } from "tailwindcss";
import tailwindcssAnimate from "tailwindcss-animate";

export default {
  darkMode: ["class"],
  content: ["./pages/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./app/**/*.{ts,tsx}", "./src/**/*.{ts,tsx}"],
  prefix: "",
  theme: {
    container: {
      center: true,
      padding: "2rem",
      screens: {
        "2xl": "1400px",
      },
    },
    extend: {
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "sans-serif"],
        display: ["Space Grotesk", "Inter", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        sidebar: {
          DEFAULT: "hsl(var(--sidebar-background))",
          foreground: "hsl(var(--sidebar-foreground))",
          primary: "hsl(var(--sidebar-primary))",
          "primary-foreground": "hsl(var(--sidebar-primary-foreground))",
          accent: "hsl(var(--sidebar-accent))",
          "accent-foreground": "hsl(var(--sidebar-accent-foreground))",
          border: "hsl(var(--sidebar-border))",
          ring: "hsl(var(--sidebar-ring))",
        },
        nexus: {
          darkest: "hsl(var(--nexus-bg-darkest))",
          darker: "hsl(var(--nexus-bg-darker))",
          dark: "hsl(var(--nexus-bg-dark))",
          light: "hsl(var(--nexus-bg-light))",
          hover: "hsl(var(--nexus-bg-hover))",
          accent: "hsl(var(--nexus-accent))",
          "accent-glow": "hsl(var(--nexus-accent-glow))",
          green: "hsl(var(--nexus-green))",
          yellow: "hsl(var(--nexus-yellow))",
          red: "hsl(var(--nexus-red))",
          neon: "hsl(var(--nexus-neon))",
          violet: "hsl(var(--nexus-violet))",
          "violet-glow": "hsl(var(--nexus-violet-glow))",
          surface: "hsl(var(--nexus-surface))",
          raised: "hsl(var(--nexus-surface-raised))",
          "border-strong": "hsl(var(--nexus-border-strong))",
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
        "nexus-pulse": {
          "0%, 100%": { opacity: "1" },
          "50%": { opacity: "0.5" },
        },
        "nexus-float": {
          "0%, 100%": { transform: "translateY(0)" },
          "50%": { transform: "translateY(-6px)" },
        },
        "nexus-slide-up": {
          from: { opacity: "0", transform: "translateY(12px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        "nexus-panel-in": {
          from: { opacity: "0", transform: "translateY(10px) scale(0.985)" },
          to: { opacity: "1", transform: "translateY(0) scale(1)" },
        },
        "nexus-pop": {
          "0%": { transform: "scale(0.85)", opacity: "0" },
          "60%": { transform: "scale(1.04)", opacity: "1" },
          "100%": { transform: "scale(1)" },
        },
        "nexus-fade-in": {
          from: { opacity: "0" },
          to: { opacity: "1" },
        },
        "nexus-glow-pulse": {
          "0%, 100%": { boxShadow: "0 0 8px hsl(var(--nexus-accent) / 0.3)" },
          "50%": { boxShadow: "0 0 18px hsl(var(--nexus-accent) / 0.65)" },
        },
        "nexus-slide-in-left": {
          from: { opacity: "0", transform: "translateX(-16px)" },
          to: { opacity: "1", transform: "translateX(0)" },
        },
        "scale-in": {
          from: { opacity: "0", transform: "scale(0.96) translateY(-4px)" },
          to: { opacity: "1", transform: "scale(1) translateY(0)" },
        },
        "nexus-shimmer": {
          from: { backgroundPosition: "200% 0" },
          to: { backgroundPosition: "-200% 0" },
        },
      },
      animation: {
        "nexus-panel-in": "nexus-panel-in 0.45s cubic-bezier(0.22,1,0.36,1) both",
        "nexus-pop": "nexus-pop 0.3s cubic-bezier(0.22,1,0.36,1)",
        "nexus-fade-in": "nexus-fade-in 0.25s ease-out",
        "nexus-glow-pulse": "nexus-glow-pulse 2.4s ease-in-out infinite",
        "nexus-slide-in-left": "nexus-slide-in-left 0.3s cubic-bezier(0.22,1,0.36,1)",
        "scale-in": "scale-in 0.15s cubic-bezier(0.22,1,0.36,1)",
        "nexus-shimmer": "nexus-shimmer 2.5s linear infinite",
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
        "nexus-pulse": "nexus-pulse 2s ease-in-out infinite",
        "nexus-float": "nexus-float 3s ease-in-out infinite",
        "nexus-slide-up": "nexus-slide-up 0.3s ease-out",
      },
    },
  },
  plugins: [tailwindcssAnimate],
} satisfies Config;
