// src/app/api/users/files/route.ts

import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth-middleware';
import { prisma } from '@/utils/prismaDB';
import { FileUpload } from '@/types/user';

const STAFF_ROLES = ['ADMIN', 'SUPER_ADMIN', 'HELPDESK'];

export async function GET(request: NextRequest) {
  try {
    const auth = await withAuth(request, { allowedRoles: STAFF_ROLES, requireAuth: true });
    if (!auth.success) return auth.response!;
    
    // Get the user ID from the query parameters
    const url = new URL(request.url);
    const userId = url.searchParams.get('userId');
    
    if (!userId) {
      return NextResponse.json({ error: "Missing userId parameter" }, { status: 400 });
    }
    
    // Fetch files for this user
    const files = await prisma.fileUpload.findMany({
      where: {
        userId: userId
      },
      orderBy: {
        uploadedAt: 'desc'
      },
      take: 100,
    });
    
    return NextResponse.json({
      success: true,
      files: files.map((file: FileUpload) => ({
        id: file.id,
        name: file.fileName,
        url: file.fileUrl,
        type: file.fileType,
        size: file.fileSize,
        category: file.category,
        uploadedAt: file.uploadedAt
      }))
    });
  } catch (error: any) {
    console.error("Error fetching user files:", error);
    return NextResponse.json(
      { error: "Failed to fetch user files", details: error.message || error },
      { status: 500 }
    );
  }
}