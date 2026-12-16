/** Enlaces y bloques HTML de devolución (seguros para cliente y servidor). */

export function buildReturnPagePath(orderId: string, token?: string): string {
  const base = `/devolver/${encodeURIComponent(orderId)}`;
  if (!token) return base;
  return `${base}?token=${encodeURIComponent(token)}`;
}

export function buildReturnShipPagePath(orderId: string, token?: string): string {
  const base = `/devolver/${encodeURIComponent(orderId)}/envio`;
  if (!token) return base;
  return `${base}?token=${encodeURIComponent(token)}`;
}

export function buildReturnCtaHtml(opts: {
  href: string;
  emphasize?: boolean;
}): string {
  const border = opts.emphasize ? '#ff3366' : '#fecdd3';
  const bg = opts.emphasize ? '#fff1f4' : '#fff7f9';
  return `
    <div style="background:${bg};border:1px solid ${border};padding:20px;border-radius:8px;margin:24px 0;text-align:center;">
      <p style="margin:0 0 14px 0;font-size:13px;color:#555;line-height:1.5;">
        ${
          opts.emphasize
            ? '¿Quieres devolver algún artículo? Tienes <strong>14 días</strong> desde la recepción.'
            : 'Cuando el pedido esté enviado, podrás solicitar una devolución desde aquí.'
        }
      </p>
      <a href="${opts.href}" style="background:#111;color:#fff;padding:14px 24px;text-decoration:none;border-radius:6px;font-weight:bold;display:inline-block;text-transform:uppercase;letter-spacing:1px;font-size:11px;">
        Devolver pedido
      </a>
    </div>
  `;
}
