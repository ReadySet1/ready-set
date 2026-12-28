import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/utils/prismaDB';
import { createClient } from '@/utils/supabase/server';
import { UserType } from "@/types/prisma";
import { UserAuditService } from '@/services/userAuditService';
import { AuditAction } from '@/types/audit';
import { assignableRoles, evaluateRoleChange } from '@/lib/auth/role-assignment';


export async function POST(request: NextRequest, props: { params: Promise<{ userId: string }> }) {
  const params = await props.params;
  const { userId } = params;

  try {
    const supabase = await createClient();
    const { data: { user: authUser } } = await supabase.auth.getUser();

    if (!authUser) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const requesterProfile = await prisma.profile.findUnique({
      where: { id: authUser.id },
      select: { type: true, deletedAt: true, status: true },
    });

    const forbidden = () =>
      NextResponse.json(
        { error: 'Forbidden: You cannot change the role of this user.' },
        { status: 403 }
      );

    // A removed account keeps no staff permissions, even with a live session.
    if (requesterProfile?.deletedAt || requesterProfile?.status === 'DELETED') {
      return forbidden();
    }

    if (authUser.id === userId) {
        return NextResponse.json(
            { error: 'Cannot change your own role via this endpoint.' },
            { status: 403 }
        );
    }

    // Roles that grant nothing are refused before the body or the target are read.
    const grantsAnyRole = Object.values(UserType).some(
      (role) =>
        assignableRoles({
          actorId: authUser.id,
          actorRole: requesterProfile?.type,
          targetId: userId,
          currentRole: role,
        }).length > 0
    );
    if (!grantsAnyRole) {
      return forbidden();
    }

    const { newRole } = await request.json();

    // Convert incoming role to uppercase for validation and DB update
    const upperCaseNewRole = typeof newRole === 'string' ? newRole.toUpperCase() : null;

    if (!upperCaseNewRole || !Object.values(UserType).includes(upperCaseNewRole as UserType)) {
      return NextResponse.json(
        { error: 'Invalid role provided' },
        { status: 400 }
      );
    }

    // Get current user role before update
    const currentUser = await prisma.profile.findUnique({
      where: { id: userId },
      select: { type: true, deletedAt: true }
    });

    if (!currentUser) {
      return NextResponse.json(
        { error: 'User not found' },
        { status: 404 }
      );
    }

    if (currentUser.deletedAt) {
      return NextResponse.json(
        { error: 'Cannot change the role of a deleted user' },
        { status: 409 }
      );
    }

    // Same rules as the main user update route.
    const roleChange = evaluateRoleChange({
      actorId: authUser.id,
      actorRole: requesterProfile?.type,
      targetId: userId,
      currentRole: currentUser.type,
      requestedRole: upperCaseNewRole,
    });

    if (!roleChange.allowed) {
      return forbidden();
    }

    if (!roleChange.changed) {
      return NextResponse.json(
        { message: 'User role unchanged' },
        { status: 200 }
      );
    }

    // Use transaction for update + audit logging
    const updatedUser = await prisma.$transaction(async (tx) => {
      // Conditional on the role that was checked: if the account changed in
      // the meantime the update matches nothing and fails with P2025.
      const updated = await tx.profile.update({
        where: { id: userId, type: currentUser.type, deletedAt: null },
        data: { type: upperCaseNewRole as UserType },
        select: {
          id: true,
          email: true,
          type: true,
          name: true,
          status: true,
        }
      });

      // Create audit entry for role change
      const auditService = new UserAuditService();
      await auditService.createAuditEntry(tx, {
        userId,
        action: AuditAction.ROLE_CHANGE,
        performedBy: authUser.id,
        before: { type: currentUser.type },
        after: { type: upperCaseNewRole },
        reason: `Role changed from ${currentUser.type} to ${upperCaseNewRole}`,
      });

      return updated;
    });

    return NextResponse.json(
      { message: 'User role updated successfully', user: updatedUser },
      { status: 200 }
    );
  } catch (error) {
    if ((error as { code?: string } | null)?.code === 'P2025') {
      return NextResponse.json(
        { error: 'This user changed while the role was being updated. Reload and try again.' },
        { status: 409 }
      );
    }
    console.error('Error changing user role:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}