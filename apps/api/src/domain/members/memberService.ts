import crypto from 'node:crypto';
import { ApiErrorCode, AuditStatus, OrgRole } from '@nexus/shared';
import { getPrismaClient } from '../../config/db.js';
import { recordAuditEvent } from '../../core/audit/auditService.js';
import { AppError } from '../../middleware/errorHandler.js';

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export async function listOrganizationMembers(organizationId: string) {
  const prisma = getPrismaClient();
  return prisma.organizationMember.findMany({
    where: { organizationId },
    include: {
      user: {
        select: { id: true, email: true, name: true, avatarUrl: true },
      },
    },
    orderBy: { createdAt: 'asc' },
  });
}

export async function createInvitation(
  organizationId: string,
  invitedById: string,
  input: { email: string; role: OrgRole },
  correlationId: string,
) {
  const prisma = getPrismaClient();
  const rawToken = crypto.randomBytes(24).toString('hex');
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  return prisma.$transaction(async (tx) => {
    const existingMember = await tx.organizationMember.findFirst({
      where: {
        organizationId,
        user: { email: input.email.toLowerCase() },
      },
    });
    if (existingMember) {
      throw new AppError(409, ApiErrorCode.CONFLICT, 'User is already a member of this organization');
    }

    const invitation = await tx.invitation.create({
      data: {
        organizationId,
        email: input.email.toLowerCase(),
        role: input.role,
        tokenHash,
        expiresAt,
        invitedById,
      },
    });

    await recordAuditEvent(
      {
        organizationId,
        actorId: invitedById,
        action: 'member.invite',
        resourceType: 'Invitation',
        resourceId: invitation.id,
        status: AuditStatus.SUCCEEDED,
        summary: `Invited ${invitation.email} with role ${invitation.role}`,
        correlationId,
      },
      tx,
    );

    return {
      invitation: {
        id: invitation.id,
        organizationId: invitation.organizationId,
        email: invitation.email,
        role: invitation.role,
        status: invitation.status,
        expiresAt: invitation.expiresAt,
      },
      inviteToken: rawToken,
    };
  });
}

export async function acceptInvitation(
  userId: string,
  userEmail: string,
  userEmailVerified: boolean,
  rawToken: string,
  correlationId: string,
) {
  if (!userEmailVerified) {
    throw new AppError(
      403,
      ApiErrorCode.FORBIDDEN,
      'A verified primary email address is required to accept an invitation',
    );
  }

  const prisma = getPrismaClient();
  const tokenHash = hashToken(rawToken);
  const normalizedUserEmail = userEmail.trim().toLowerCase();

  return prisma.$transaction(async (tx) => {
    const invitation = await tx.invitation.findUnique({
      where: { tokenHash },
    });

    if (!invitation || invitation.status !== 'PENDING') {
      throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Invitation is invalid or no longer pending');
    }

    if (invitation.expiresAt.getTime() < Date.now()) {
      await tx.invitation.update({
        where: { id: invitation.id },
        data: { status: 'EXPIRED' },
      });
      throw new AppError(409, ApiErrorCode.CONFLICT, 'Invitation has expired');
    }

    if (invitation.email.trim().toLowerCase() !== normalizedUserEmail) {
      throw new AppError(
        403,
        ApiErrorCode.FORBIDDEN,
        'Invitation email does not match authenticated user',
      );
    }

    const updated = await tx.invitation.updateMany({
      where: { id: invitation.id, status: 'PENDING' },
      data: { status: 'ACCEPTED' },
    });
    if (updated.count === 0) {
      throw new AppError(409, ApiErrorCode.CONFLICT, 'Invitation already accepted');
    }

    const member = await tx.organizationMember.upsert({
      where: {
        organizationId_userId: {
          organizationId: invitation.organizationId,
          userId,
        },
      },
      update: { role: invitation.role },
      create: {
        organizationId: invitation.organizationId,
        userId,
        role: invitation.role,
      },
    });

    await recordAuditEvent(
      {
        organizationId: invitation.organizationId,
        actorId: userId,
        action: 'member.accept_invitation',
        resourceType: 'OrganizationMember',
        resourceId: member.id,
        status: AuditStatus.SUCCEEDED,
        summary: `Accepted invitation as ${member.role}`,
        correlationId,
      },
      tx,
    );

    return member;
  });
}

export async function updateMemberRole(
  organizationId: string,
  actorId: string,
  memberId: string,
  newRole: OrgRole,
  correlationId: string,
) {
  const prisma = getPrismaClient();
  return prisma.$transaction(async (tx) => {
    const target = await tx.organizationMember.findFirst({
      where: { id: memberId, organizationId },
    });
    if (!target) {
      throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Organization member not found');
    }

    // Prevent demoting the last OWNER of an organization.
    if (target.role === OrgRole.OWNER && newRole !== OrgRole.OWNER) {
      const ownerCount = await tx.organizationMember.count({
        where: { organizationId, role: OrgRole.OWNER },
      });
      if (ownerCount <= 1) {
        throw new AppError(409, ApiErrorCode.CONFLICT, 'Organization must have at least one OWNER');
      }
    }

    const updated = await tx.organizationMember.update({
      where: { id: target.id },
      data: { role: newRole },
    });

    await recordAuditEvent(
      {
        organizationId,
        actorId,
        action: 'member.update_role',
        resourceType: 'OrganizationMember',
        resourceId: updated.id,
        status: AuditStatus.SUCCEEDED,
        summary: `Updated member role from ${target.role} to ${newRole}`,
        correlationId,
      },
      tx,
    );

    return updated;
  });
}
