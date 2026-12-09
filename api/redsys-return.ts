import type { VercelRequest, VercelResponse } from '@vercel/node';
import { handleRedsysKo, handleRedsysOk } from './_redsysReturn.js';

/**
 * Retorno de Redsys (URLOK / URLKO).
 *
 * Rutas canónicas (vía rewrite en vercel.json, mismas URLs que ya envía el checkout):
 *   /api/redsys/return-ok  →  ?result=return-ok
 *   /api/redsys/return-ko  →  ?result=return-ko
 *
 * También acepta llamada directa a /api/redsys-return?result=return-ok|return-ko.
 *
 * Nota: la ruta dinámica api/redsys/[result].ts no se desplegaba en Vercel
 * (servía el index.html de la SPA) y dejaba al cliente en una página vacía
 * con el carrito lleno tras pagar.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  const raw = req.query.result;
  const result = Array.isArray(raw) ? raw[0] : raw;

  if (result === 'return-ok' || result === 'ok') {
    return await handleRedsysOk(req, res);
  }
  if (result === 'return-ko' || result === 'ko') {
    return await handleRedsysKo(req, res);
  }

  return res.status(404).json({ message: 'Not found' });
}
