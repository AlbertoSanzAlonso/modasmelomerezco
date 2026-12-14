import React, { useEffect, useRef, useState } from 'react';
import { Helmet } from 'react-helmet-async';

export const HeroSection: React.FC = () => {
  const videoContainerRef = useRef<HTMLDivElement>(null);
  const [shouldLoadVideo, setShouldLoadVideo] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setShouldLoadVideo(true), 250);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const el = videoContainerRef.current;
    if (!el) return;
    let rafId = 0;
    const onScroll = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        const y = Math.min(500, Math.max(0, window.scrollY));
        const progress = y / 500;
        el.style.opacity = String(1 - progress);
        el.style.transform = `scale(${1 + progress * 0.1})`;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <section className="relative h-[80dvh] md:h-screen flex items-start md:items-center justify-center overflow-hidden pt-16 md:pt-0">
      {/* Solo en home: evita warnings de preload en /admin y resto de rutas */}
      <Helmet>
        <link rel="preload" href="/assets/videos/hero-poster.webp" as="image" type="image/webp" />
        <link
          rel="preload"
          href="/assets/logo/logo-completo-blanco.svg"
          as="image"
          type="image/svg+xml"
        />
      </Helmet>
      {/* Video Background */}
      <div 
        ref={videoContainerRef}
        className="absolute inset-0 z-0 will-change-transform"
        aria-hidden="true"
      >
        <div className="absolute inset-0 bg-secondary/40 z-10" />
        <video 
          autoPlay 
          muted 
          loop 
          playsInline
          preload="none"
          poster="/assets/videos/hero-poster.webp"
          aria-hidden="true"
          tabIndex={-1}
          className="w-full h-full object-cover"
        >
          {shouldLoadVideo && <source src="/assets/videos/hero.mp4" type="video/mp4" />}
          <track
            kind="captions"
            src="data:text/vtt;charset=utf-8,WEBVTT"
            srcLang="es"
            label="Vídeo decorativo sin audio"
          />
        </video>
      </div>

      {/* Hero Content */}
      <div className="relative z-20 w-full max-w-[1800px] px-6 mx-auto flex flex-col items-center">
        <h1 className="sr-only">
          Tienda online de moda para mujer | Modas Me lo Merezco
        </h1>
        <div className="flex flex-col items-center">
          <img 
            src="/assets/logo/logo-completo-blanco.svg" 
            alt="Modas Me Lo Merezco" 
            width={960}
            height={960}
            fetchPriority="high"
            decoding="async"
            className="w-[78vw] md:w-[60vw] max-w-4xl h-auto mx-auto drop-shadow-2xl animate-float md:-mt-32"
            style={{ filter: 'drop-shadow(0 0 30px rgba(0,0,0,0.3))' }}
          />
        </div>
      </div>

      {/* Scroll Indicator */}
      <div 
        aria-hidden="true"
        className="absolute bottom-6 md:bottom-20 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 md:gap-4 opacity-40"
      >
        <span className="text-[10px] font-bold tracking-[0.5em] uppercase vertical-rl text-white">Desliza</span>
        <div className="w-px h-8 md:h-12 bg-white" />
      </div>
    </section>
  );
};
