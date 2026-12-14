import React from 'react';
import { Link } from 'react-router-dom';
import { User, LogIn } from 'lucide-react';
import { Button } from "@/components/ui/Button";

export const CheckoutLoginPrompt: React.FC = () => {
  return (
    <div className="p-3 md:p-8 bg-primary/5 border border-primary/20 rounded-xl md:rounded-3xl flex flex-row items-center justify-between gap-3 md:gap-6">
      <div className="flex items-center gap-3 md:gap-4 min-w-0">
        <div className="w-8 h-8 md:w-12 md:h-12 shrink-0 rounded-full bg-primary/10 flex items-center justify-center text-primary">
          <User className="w-4 h-4 md:w-6 md:h-6" />
        </div>
        <div className="min-w-0">
          <h4 className="text-[11px] md:text-sm font-black uppercase tracking-widest italic truncate">
            ¿Ya eres cliente?
          </h4>
          <p className="hidden md:block text-[10px] text-secondary/60 uppercase tracking-widest font-medium">
            Inicia sesión para usar tus datos guardados.
          </p>
        </div>
      </div>
      <Link to="/login" state={{ from: '/checkout' }} className="shrink-0">
        <Button
          variant="outline"
          size="sm"
          className="px-3 md:px-8 py-2 md:py-2 border-primary/30 text-primary hover:bg-primary hover:text-white flex items-center gap-1.5 md:gap-2 text-[10px] md:text-xs"
        >
          <LogIn className="w-3.5 h-3.5 md:w-4 md:h-4" />
          <span className="md:hidden">Entrar</span>
          <span className="hidden md:inline">INICIAR SESIÓN</span>
        </Button>
      </Link>
    </div>
  );
};
