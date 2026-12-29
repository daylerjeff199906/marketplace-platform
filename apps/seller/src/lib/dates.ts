/** Fecha de hoy en Lima (AAAA-MM-DD): la venta se anota con la fecha local del negocio. */
export const todayInLima = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
