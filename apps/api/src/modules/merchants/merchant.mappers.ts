import type { Prisma } from '@marketplace/database';
import {
  MERCHANT_ROLE_PERMISSIONS,
  merchantCanPublish,
  merchantCanSell,
  merchantProfileEditable,
  type ChecklistItemDto,
  type MerchantCapabilitiesDto,
  type MerchantRole,
  type SellerMerchantDto,
} from '@marketplace/contracts';

export const merchantInclude = {
  addresses: { where: { kind: 'STORE' }, take: 1 },
  taxProfiles: { orderBy: { createdAt: 'desc' }, take: 1 },
} satisfies Prisma.MerchantInclude;

export type MerchantWithRelations = Prisma.MerchantGetPayload<{ include: typeof merchantInclude }>;

export function toSellerDto(m: MerchantWithRelations, role: MerchantRole): SellerMerchantDto {
  const address = m.addresses[0];
  const tax = m.taxProfiles[0];
  return {
    id: m.id,
    type: m.type,
    sellerKind: m.sellerKind,
    verificationLevel: m.verificationLevel,
    canSell: merchantCanSell(m),
    identityDoc:
      m.identityDocType && m.identityDocNumber
        ? {
            type: m.identityDocType,
            number: m.identityDocNumber,
            status: m.identityDocStatus,
            reviewNote: m.identityReviewNote,
            verifiedAt: m.identityVerifiedAt?.toISOString() ?? null,
          }
        : null,
    onboardingStep: m.onboardingStep,
    name: m.name,
    slug: m.slug,
    description: m.description,
    status: m.status,
    statusReason: m.statusReason,
    contactEmail: m.contactEmail,
    contactPhone: m.contactPhone,
    address: address
      ? { ubigeo: address.ubigeo, addressLine: address.addressLine, reference: address.reference }
      : null,
    taxProfile: tax
      ? {
          ruc: tax.ruc,
          legalName: tax.legalName,
          fiscalAddress: tax.fiscalAddress,
          ubigeo: tax.ubigeo,
          status: tax.status,
        }
      : null,
    termsAcceptedAt: m.termsAcceptedAt?.toISOString() ?? null,
    submittedAt: m.submittedAt?.toISOString() ?? null,
    approvedAt: m.approvedAt?.toISOString() ?? null,
    myRole: role,
    myPermissions: [...MERCHANT_ROLE_PERMISSIONS[role]],
    publicStoreEnabled: m.publicStoreEnabled,
    createdAt: m.createdAt.toISOString(),
  };
}

/**
 * Requisitos para enviar a revisión. Solo lo mínimo: correo confirmado, datos del negocio, dirección y términos.
 * El documento de identidad y el RUC son OPCIONALES para enviar (se verifican después); sin verificación el comercio
 * puede mostrar su catálogo pero no vender.
 */
export function submitChecklist(
  m: MerchantWithRelations,
  emailVerified: boolean,
): ChecklistItemDto[] {
  return [
    { key: 'email', label: 'Correo electrónico confirmado', done: emailVerified },
    {
      key: 'profile',
      label: 'Datos del negocio, dirección y aceptación de términos',
      done: m.termsAcceptedAt !== null && m.addresses.length > 0,
    },
  ];
}

export function toCapabilities(
  m: MerchantWithRelations,
  emailVerified: boolean,
  paymentsConnected = false,
): MerchantCapabilitiesDto {
  const checklist = submitChecklist(m, emailVerified);
  const submittable = m.status === 'DRAFT' || m.status === 'NEEDS_INFO';
  return {
    status: m.status,
    canPublishListings: merchantCanPublish(m.status),
    // Aprobado no implica cobro: además hace falta una cuenta de cobro CONECTADA en el proveedor activo.
    canReceivePayments: m.status === 'APPROVED' && paymentsConnected,
    canSell: merchantCanSell(m),
    verificationLevel: m.verificationLevel,
    profileEditable: merchantProfileEditable(m.status),
    submitChecklist: checklist,
    canSubmit: submittable && checklist.every((c) => c.done),
  };
}
