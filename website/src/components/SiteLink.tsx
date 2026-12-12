import React from 'react';
import { useNavigate } from 'react-router';
import { ArrowRight } from 'lucide-react';

export function SiteLink({
  href,
  onClick,
  children,
  ...props
}: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  const navigate = useNavigate();
  const isRoute = href.startsWith('/') && !href.startsWith('//');
  return (
    <a
      {...props}
      href={href}
      onClick={(event) => {
        onClick?.(event);
        if (
          isRoute &&
          !event.defaultPrevented &&
          event.button === 0 &&
          !event.metaKey &&
          !event.ctrlKey &&
          !event.shiftKey &&
          !event.altKey &&
          props.target !== '_blank'
        ) {
          event.preventDefault();
          navigate(href);
        }
      }}
    >
      {children}
    </a>
  );
}

export function Brand() {
  return (
    <SiteLink href="/" className="v-brand" aria-label="VELIQ home">
      <img
        className="v-brand-img"
        src="/veliq-wordmark.png"
        alt="VELIQ"
        width="102"
        height="22"
        decoding="async"
      />
      <span className="v-brand-ver">v0.6.4</span>
    </SiteLink>
  );
}

export function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <div className="v-eyebrow">
      <span className="v-eyebrow-dot" aria-hidden="true" />
      {children}
    </div>
  );
}

export function Button({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <SiteLink className="v-btn v-btn-primary" href={href}>
      {children}
      <ArrowRight size={14} aria-hidden="true" />
    </SiteLink>
  );
}

export function PageHero({
  eyebrow,
  title,
  copy,
}: {
  eyebrow: string;
  title: React.ReactNode;
  copy: string;
}) {
  return (
    <div className="v-container">
      <section className="v-page-hero">
        <Eyebrow>{eyebrow}</Eyebrow>
        <h1>{title}</h1>
        <p>{copy}</p>
      </section>
    </div>
  );
}
