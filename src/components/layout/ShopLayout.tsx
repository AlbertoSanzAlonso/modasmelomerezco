import { type FC, type ReactNode, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Navbar } from './Navbar';
import { Footer } from './Footer';
import { RouteSeo } from '@/components/seo/RouteSeo';
import { GoogleCustomerReviewsBadge } from '@/features/shop/components/GoogleCustomerReviewsBadge';

const GOOGLE_BADGE_WRAPPER_ID = 'google-merchantwidget-iframe-wrapper';
const MOBILE_MQ = '(max-width: 767px)';

interface ShopLayoutProps {
  children: ReactNode;
  setIsCartOpen: (open: boolean) => void;
  isMenuOpen: boolean;
  setIsMenuOpen: (open: boolean) => void;
}

export const ShopLayout: FC<ShopLayoutProps> = ({ children, setIsCartOpen, isMenuOpen, setIsMenuOpen }) => {
  const { pathname } = useLocation();
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia(MOBILE_MQ);
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const hideGoogleBadge =
    pathname.startsWith('/checkout') ||
    pathname.startsWith('/confirmacion') ||
    (pathname.startsWith('/producto/') && isMobile);

  // El iframe de Google queda en el DOM al navegar en SPA: ocultarlo donde estorba
  useEffect(() => {
    const wrapper = document.getElementById(GOOGLE_BADGE_WRAPPER_ID);
    if (!wrapper) return;
    if (hideGoogleBadge) {
      wrapper.style.setProperty('display', 'none', 'important');
      wrapper.setAttribute('aria-hidden', 'true');
    } else {
      wrapper.style.removeProperty('display');
      wrapper.removeAttribute('aria-hidden');
    }
  }, [hideGoogleBadge]);

  return (
    <div className="min-h-screen bg-accent text-secondary selection:bg-primary selection:text-white flex flex-col overflow-x-hidden">
      <RouteSeo />
      {!hideGoogleBadge && <GoogleCustomerReviewsBadge />}
      <Navbar
        setIsCartOpen={setIsCartOpen} 
        isMenuOpen={isMenuOpen} 
        setIsMenuOpen={setIsMenuOpen} 
      />
      
      <main className="grow pt-20">
        {children}
      </main>

      <Footer />
    </div>
  );
};
