export interface EmailContent {
  subject: string;
  text: string;
  html: string;
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function layout(
  appName: string,
  title: string,
  paragraphs: string[],
  cta?: { label: string; url: string },
): EmailContent {
  const text = [
    title,
    '',
    ...paragraphs,
    ...(cta ? ['', `${cta.label}: ${cta.url}`] : []),
    '',
    `— ${appName}`,
  ].join('\n');
  const html = `<!doctype html><html lang="es"><body style="margin:0;background:#fafaf9;font-family:'DM Sans',Arial,sans-serif;color:#18181b">
<div style="max-width:520px;margin:0 auto;padding:32px 16px">
<div style="background:#fff;border:1px solid #e4e4e7;border-radius:14px;padding:32px">
<h1 style="font-size:22px;margin:0 0 16px;font-weight:600">${escapeHtml(title)}</h1>
${paragraphs.map((p) => `<p style="font-size:15px;line-height:1.5;margin:0 0 12px;color:#3f3f46">${escapeHtml(p)}</p>`).join('\n')}
${cta ? `<p style="margin:24px 0 0"><a href="${escapeHtml(cta.url)}" style="display:inline-block;background:#84cc16;color:#18181b;text-decoration:none;border-radius:12px;padding:12px 18px;font-size:15px;font-weight:600">${escapeHtml(cta.label)}</a></p>` : ''}
</div>
<p style="font-size:12px;color:#71717a;text-align:center;margin:16px 0 0">${escapeHtml(appName)}</p>
</div></body></html>`;
  return { subject: title, text, html };
}

export const templates = {
  emailVerification: (app: string, name: string, url: string) =>
    layout(
      app,
      'Confirma tu correo electrónico',
      [
        `Hola ${name}, confirma tu correo para activar todas las funciones de tu cuenta.`,
        'El enlace vence en 48 horas. Si no creaste esta cuenta, ignora este mensaje.',
      ],
      { label: 'Confirmar correo', url },
    ),
  passwordReset: (app: string, name: string, url: string) =>
    layout(
      app,
      'Restablece tu contraseña',
      [
        `Hola ${name}, recibimos una solicitud para restablecer tu contraseña.`,
        'El enlace vence en 30 minutos y solo puede usarse una vez. Si no fuiste tú, ignora este mensaje: tu contraseña no cambiará.',
      ],
      { label: 'Restablecer contraseña', url },
    ),
  accountExists: (app: string, name: string, url: string) =>
    layout(
      app,
      'Ya tienes una cuenta',
      [
        `Hola ${name}, alguien intentó registrarse con tu correo, pero ya existe una cuenta asociada.`,
        'Si fuiste tú, inicia sesión o restablece tu contraseña. Si no, puedes ignorar este mensaje.',
      ],
      { label: 'Ir a iniciar sesión', url },
    ),
  merchantSubmitted: (app: string, merchant: string) =>
    layout(app, 'Recibimos tu solicitud', [
      `La solicitud de "${merchant}" fue enviada a revisión.`,
      'Te avisaremos por correo cuando tengamos novedades. Mientras tanto no podrás publicar ofertas ni recibir pagos.',
    ]),
  merchantApproved: (app: string, merchant: string, url: string) =>
    layout(
      app,
      'Tu comercio fue aprobado',
      [
        `"${merchant}" fue aprobado. Ya puedes continuar con la configuración de tu tienda.`,
        'Recuerda que recibir pagos requiere además conectar una cuenta de cobro habilitada.',
      ],
      { label: 'Ir a mi panel', url },
    ),
  merchantChangesRequested: (app: string, merchant: string, reason: string, url: string) =>
    layout(
      app,
      'Necesitamos más información',
      [`Revisamos la solicitud de "${merchant}" y requiere ajustes.`, `Motivo: ${reason}`],
      { label: 'Corregir y reenviar', url },
    ),
  merchantRejected: (app: string, merchant: string, reason: string) =>
    layout(app, 'Solicitud no aprobada', [
      `La solicitud de "${merchant}" no fue aprobada.`,
      `Motivo: ${reason}`,
    ]),
  merchantSuspended: (app: string, merchant: string, reason: string) =>
    layout(app, 'Tu comercio fue suspendido', [
      `"${merchant}" fue suspendido y no recibirá nuevas compras.`,
      `Motivo: ${reason}`,
      'Tu historial se conserva y podrás atender los pedidos existentes.',
    ]),
  productApproved: (app: string, product: string, url: string) =>
    layout(
      app,
      'Tu ficha de producto fue aprobada',
      [
        `La ficha "${product}" fue aprobada y ya forma parte del catálogo.`,
        'Ahora puedes publicar tu oferta (precio y stock) para que sea visible en la tienda.',
      ],
      { label: 'Ir a mis publicaciones', url },
    ),
  productRejected: (app: string, product: string, reason: string, url: string) =>
    layout(
      app,
      'Tu ficha de producto necesita cambios',
      [`La ficha "${product}" no fue aprobada.`, `Motivo: ${reason}`],
      { label: 'Corregir y reenviar', url },
    ),
  listingApproved: (app: string, product: string, sku: string, url: string) =>
    layout(
      app,
      'Tu oferta fue aprobada',
      [
        `La oferta de "${product}" (SKU ${sku}) fue aprobada.`,
        'Será visible en la tienda mientras tenga stock disponible y tu comercio esté activo.',
      ],
      { label: 'Ver mis publicaciones', url },
    ),
  listingRejected: (app: string, product: string, sku: string, reason: string, url: string) =>
    layout(
      app,
      'Tu oferta necesita cambios',
      [`La oferta de "${product}" (SKU ${sku}) no fue aprobada.`, `Motivo: ${reason}`],
      { label: 'Corregir y reenviar', url },
    ),
  listingPausedByAdmin: (app: string, product: string, sku: string, reason: string) =>
    layout(app, 'Una oferta fue pausada por la plataforma', [
      `La oferta de "${product}" (SKU ${sku}) fue pausada y ya no es visible.`,
      `Motivo: ${reason}`,
      'Contacta a soporte si necesitas reactivarla.',
    ]),
  orderShipped: (
    app: string,
    name: string,
    orderNumber: number,
    merchant: string,
    carrier: string,
    tracking: string | undefined,
    url: string,
    pickup: {
      addressLine: string;
      instructions: string | null;
      hours: string | null;
    } | null = null,
  ) =>
    pickup
      ? layout(
          app,
          `Tu pedido #${orderNumber} está listo para recoger`,
          [
            `Hola ${name}, ${merchant} tiene listo tu pedido #${orderNumber} para que lo recojas en la tienda.`,
            `Dirección: ${pickup.addressLine}.`,
            ...(pickup.hours ? [`Horario: ${pickup.hours}.`] : []),
            ...(pickup.instructions ? [`Indicaciones: ${pickup.instructions}`] : []),
            'Lleva un documento de identidad y el número del pedido.',
          ],
          { label: 'Ver mi pedido', url },
        )
      : layout(
          app,
          `Tu pedido #${orderNumber} fue despachado`,
          [
            `Hola ${name}, ${merchant} despachó tu pedido #${orderNumber}.`,
            `Transportista: ${carrier}${tracking ? ` · Código de seguimiento: ${tracking}` : ''}.`,
          ],
          { label: 'Ver mi pedido', url },
        ),
  orderPaidBuyer: (
    app: string,
    name: string,
    orderNumber: number,
    merchant: string,
    total: string,
    url: string,
  ) =>
    layout(
      app,
      `Recibimos tu pago del pedido #${orderNumber}`,
      [
        `Hola ${name}, el pago de S/ ${total} al comercio ${merchant} fue confirmado.`,
        'El comercio preparará y despachará tu pedido. Te avisaremos cuando salga.',
      ],
      { label: 'Ver mi pedido', url },
    ),
  orderPaidSeller: (app: string, orderNumber: number, total: string, url: string) =>
    layout(
      app,
      `Nuevo pedido pagado #${orderNumber}`,
      [
        `El pedido #${orderNumber} fue pagado por S/ ${total}.`,
        'Ya puedes prepararlo y despacharlo desde tu panel.',
      ],
      { label: 'Ver el pedido', url },
    ),
  refundProcessed: (
    app: string,
    name: string,
    orderNumber: number,
    amount: string,
    total: boolean,
  ) =>
    layout(app, `Reembolso del pedido #${orderNumber}`, [
      `Hola ${name}, se procesó un reembolso ${total ? 'total' : 'parcial'} de S/ ${amount} del pedido #${orderNumber}.`,
      'El tiempo en que lo veas en tu medio de pago depende de tu banco o emisor.',
    ]),
  invoiceIssued: (
    app: string,
    name: string,
    orderNumber: number,
    docLabel: string,
    simulated: boolean,
    url: string,
  ) =>
    layout(
      app,
      `Tu ${docLabel.toLowerCase()} del pedido #${orderNumber} está disponible`,
      [
        `Hola ${name}, ya puedes descargar el comprobante de tu pedido #${orderNumber} desde tu cuenta.`,
        ...(simulated
          ? ['Entorno de pruebas: este comprobante es SIMULADO y no tiene validez tributaria.']
          : []),
      ],
      { label: 'Ver mi pedido', url },
    ),
  returnRequested: (app: string, orderNumber: number, returnNumber: number, url: string) =>
    layout(
      app,
      `Nueva solicitud de devolución #${returnNumber}`,
      [
        `El comprador solicitó devolver artículos del pedido #${orderNumber}.`,
        'Revísala y apruébala o recházala con un motivo.',
      ],
      { label: 'Ver la devolución', url },
    ),
  returnDecided: (
    app: string,
    name: string,
    orderNumber: number,
    returnNumber: number,
    approved: boolean,
    note: string | null,
    url: string,
  ) =>
    layout(
      app,
      approved
        ? `Tu devolución #${returnNumber} fue aprobada`
        : `Tu devolución #${returnNumber} no fue aprobada`,
      [
        approved
          ? `Hola ${name}, aprobaron tu devolución del pedido #${orderNumber}. El comercio te indicará cómo enviar el producto; el reembolso se procesa cuando lo reciba.`
          : `Hola ${name}, no se aprobó tu devolución del pedido #${orderNumber}.`,
        ...(note ? [`Comentario: ${note}`] : []),
      ],
      { label: 'Ver mi devolución', url },
    ),
  teamInvitation: (app: string, inviter: string, merchant: string, role: string, url: string) =>
    layout(
      app,
      `Te invitaron a ${merchant}`,
      [
        `${inviter} te invitó a unirte al equipo de "${merchant}" como ${role}.`,
        'La invitación vence en 7 días y solo puede usarse una vez. Ingresa con este mismo correo para aceptarla. Si no la esperabas, ignora este mensaje.',
      ],
      { label: 'Aceptar invitación', url },
    ),
  documentReviewed: (
    app: string,
    label: string,
    accepted: boolean,
    note: string | null,
    url: string,
  ) =>
    layout(
      app,
      accepted ? `Documento aceptado: ${label}` : `Documento rechazado: ${label}`,
      [
        accepted
          ? `La plataforma aceptó tu documento "${label}".`
          : `La plataforma no aceptó tu documento "${label}". Sube una versión corregida.`,
        ...(note ? [`Comentario: ${note}`] : []),
      ],
      { label: 'Ver mis documentos', url },
    ),
  merchantChangeDecided: (
    app: string,
    merchant: string,
    kind: 'TAX_PROFILE' | 'OWNERSHIP',
    approved: boolean,
    note: string | null,
    url: string,
  ) => {
    const what = kind === 'TAX_PROFILE' ? 'cambio de RUC o datos tributarios' : 'cambio de titular';
    return layout(
      app,
      approved ? `Aprobamos tu ${what}` : `No pudimos aprobar tu ${what}`,
      [
        approved
          ? `La plataforma aprobó el ${what} de "${merchant}".`
          : `La plataforma no aprobó el ${what} de "${merchant}".`,
        ...(approved && kind === 'TAX_PROFILE'
          ? [
              'Tu nuevo RUC queda por verificar: hasta que lo verifiquemos no podrás emitir comprobantes ni recibir pedidos, según tu nivel de verificación.',
            ]
          : []),
        ...(approved && kind === 'OWNERSHIP'
          ? [
              'Se revocó la cuenta de cobro conectada y se reinició la verificación de identidad: el nuevo titular debe conectar la suya y verificarse.',
            ]
          : []),
        ...(note ? [`Comentario: ${note}`] : []),
      ],
      { label: 'Ver el trámite', url },
    );
  },
  merchantNewOwner: (app: string, merchant: string, url: string) =>
    layout(
      app,
      `Ahora eres titular de ${merchant}`,
      [
        `La plataforma aprobó el traspaso de la titularidad de "${merchant}" a tu cuenta.`,
        'Para vender, conecta tu cuenta de cobro e informa y verifica tu identidad desde el panel.',
      ],
      { label: 'Ir a mi panel', url },
    ),
  accountSetup: (app: string, name: string, merchant: string, url: string) =>
    layout(
      app,
      `Activa tu cuenta de ${merchant}`,
      [
        `Hola ${name}, creamos tu negocio "${merchant}" en ${app}.`,
        'Crea tu contraseña con el botón de abajo. Después podrás completar los datos de tu negocio, subir tus productos con sus precios y publicarlos.',
        'El enlace es personal, de un solo uso y vence en 7 días.',
      ],
      { label: 'Activar mi cuenta', url },
    ),
  merchantAssigned: (app: string, name: string, merchant: string, url: string) =>
    layout(
      app,
      `Ya puedes administrar ${merchant}`,
      [
        `Hola ${name}, te asignamos como titular de "${merchant}" en ${app}.`,
        'Ingresa con tu cuenta de siempre para completar los datos de tu negocio y publicar tus productos.',
      ],
      { label: 'Ir a mi panel', url },
    ),
  identityReviewed: (
    app: string,
    merchant: string,
    verified: boolean,
    note: string | null,
    url: string,
  ) =>
    layout(
      app,
      verified ? `Identidad verificada: ${merchant}` : `No pudimos verificar tu identidad`,
      [
        verified
          ? `Verificamos la identidad de "${merchant}". Ya puedes recibir pedidos, una vez que conectes tu cuenta de cobro.`
          : `No pudimos verificar el documento que informaste para "${merchant}". Revísalo y vuelve a enviarlo.`,
        ...(note ? [`Comentario: ${note}`] : []),
      ],
      { label: verified ? 'Ir a mi panel' : 'Revisar mi verificación', url },
    ),
  merchantReactivated: (app: string, merchant: string, url: string) =>
    layout(app, 'Tu comercio fue reactivado', [`"${merchant}" volvió a estar activo.`], {
      label: 'Ir a mi panel',
      url,
    }),
};
