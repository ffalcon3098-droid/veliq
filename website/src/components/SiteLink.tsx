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
    <SiteLink href="/" className="sky-brand-link" aria-label="VELIQ home">
      <img
        className="sky-brand-img"
        src="/veliq-wordmark.png"
        alt="VELIQ"
        width="108"
        height="24"
        decoding="async"
      />
    </SiteLink>
  );
}

export function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <div className="eyebrow">
      <span className="eyebrow-dot" aria-hidden="true" />
      {children}
    </div>
  );
}

export function SectionTitle({
  eyebrow,
  title,
  copy,
}: {
  eyebrow: string;
  title: React.ReactNode;
  copy?: string;
}) {
  return (
    <div className="section-title">
      <Eyebrow>{eyebrow}</Eyebrow>
      <h2>{title}</h2>
      {copy && <p>{copy}</p>}
    </div>
  );
}

export function Button({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <SiteLink className="button" href={href}>
      {children}
      <ArrowRight size={15} aria-hidden="true" />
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
    <section className="page-hero">
      <Eyebrow>{eyebrow}</Eyebrow>
      <h1>{title}</h1>
      <p>{copy}</p>
    </section>
  );
}
