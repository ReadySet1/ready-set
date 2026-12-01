// src/app/api/file-uploads/route.ts

import { NextRequest, NextResponse } from "next/server";
import { createClient, createAdminClient } from "@/utils/supabase/server";
import { STORAGE_BUCKETS, initializeStorageBuckets, diagnoseStorageIssues } from "@/utils/file-service";
import { DEFAULT_SIGNED_URL_EXPIRATION } from "@/config/file-config";
import { prisma } from "@/utils/prismaDB";
import { v4 as uuidv4 } from 'uuid';
import {
  UploadErrorHandler,
  RetryHandler,
  FileValidator,
  DEFAULT_RETRY_CONFIG,
  DEFAULT_VALIDATION_CONFIG
} from "@/lib/upload-error-handler";
import { UploadSecurityManager } from "@/lib/upload-security";
import { UploadErrorType, ErrorResponse } from "@/types/upload";
import type { Database } from '@/types/supabase';
import { logApiError, logDatabaseError, logAuthError } from '@/lib/error-logging';
import { buildErrorResponse } from '@/lib/error-response-builder';
import { RETRY_CONFIG } from '@/config/upload-config';
import { withAuth } from '@/lib/auth-middleware';
import { resolveOwnedApplicationUploads } from '@/lib/job-application-uploads';
import type { FileUpload } from '@prisma/client';

// Type definitions for application_sessions
type ApplicationSession = Database['public']['Tables']['application_sessions']['Row'];

// Helper function to safely extract error message from unknown error
function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === 'string') {
    return error;
  }
  if (error && typeof error === 'object' && 'message' in error && typeof (error as any).message === 'string') {
    return (error as any).message;
  }
  return String(error || 'Unknown error');
}

export async function POST(request: NextRequest) {

  // Parse form data first to avoid issues with error handling
  const formData = await request.formData();

  // Extract important data from the form
  let file = formData.get("file") as File;
  const entityId = formData.get("entityId") as string;
  let entityType = (formData.get("entityType") as string) || "job_application"; // Default value
  const category = (formData.get("category") as string) || "";

  // Store session info for later use
  let validatedSession: { id: string; session_token: string } | null = null;

  try {
    // ===== SESSION VALIDATION (Security Enhancement) =====
    // Validate upload session token for job applications
    if (entityType === "job_application" || category.startsWith("job-applications")) {
      const sessionToken = request.headers.get('x-upload-token');

      if (!sessionToken) {
        return NextResponse.json(
          {
            error: 'Authentication required',
            errorType: 'AUTH_REQUIRED',
            message: 'Upload session token is required. Please start a new application session.'
          },
          { status: 401 }
        );
      }

      // Validate session
      // Use admin client to look up session by token (bypassing RLS since the token IS the credential)
      const sessionValidator = await createAdminClient();
      const { data: session, error: sessionError } = await sessionValidator
        .from('application_sessions')
        .select('id, session_token, session_expires_at, upload_count, max_uploads, completed')
        .eq('session_token', sessionToken)
        .single<Pick<ApplicationSession, 'id' | 'session_token' | 'session_expires_at' | 'upload_count' | 'max_uploads' | 'completed'>>();

      if (sessionError || !session) {
        logDatabaseError(sessionError || new Error('Session not found'), 'validateSession', { sessionToken: '***' });
        return NextResponse.json(
          {
            error: 'Invalid or expired session',
            errorType: 'INVALID_SESSION',
            message: 'Your upload session is invalid. Please start a new application.'
          },
          { status: 401 }
        );
      }

      // Check if session is expired
      if (new Date(session.session_expires_at) < new Date()) {
        return NextResponse.json(
          {
            error: 'Session expired',
            errorType: 'SESSION_EXPIRED',
            message: 'Your upload session has expired. Please start a new application.'
          },
          { status: 401 }
        );
      }

      // Check upload limit
      if (session.upload_count !== null && session.max_uploads !== null && session.upload_count >= session.max_uploads) {
        return NextResponse.json(
          {
            error: 'Upload limit exceeded',
            errorType: 'UPLOAD_LIMIT_EXCEEDED',
            message: `Maximum uploads (${session.max_uploads}) reached for this session.`
          },
          { status: 429 }
        );
      }

      // Check if session is already completed
      if (session.completed) {
        return NextResponse.json(
          {
            error: 'Session completed',
            errorType: 'SESSION_COMPLETED',
            message: 'This application session is already completed.'
          },
          { status: 400 }
        );
      }

      // Store validated session info
      validatedSession = { id: session.id, session_token: session.session_token };
    }
    // ===== END SESSION VALIDATION =====

    // Initialize storage buckets to ensure they exist before upload
    try {
      await initializeStorageBuckets();
    } catch (initError) {
      logApiError(initError, '/api/file-uploads', 'POST', { operation: 'initializeStorageBuckets' }, request);
      // Continue anyway - bucket creation errors shouldn't prevent uploads if buckets already exist
    }

    // Sanitize the filename before validation to avoid rejecting files with special characters
    const sanitizedFilename = FileValidator.sanitizeFilename(file.name);
    if (sanitizedFilename !== file.name) {
      // Create a new File object with the sanitized name
      file = new File([file], sanitizedFilename, { type: file.type });
    }

    // Check rate limit for uploads
    const userId = request.headers.get('x-user-id') || 'anonymous';
    const rateLimitPassed = await UploadSecurityManager.checkRateLimit(userId, 'UPLOAD');
    if (!rateLimitPassed) {
      const rateLimitError = UploadErrorHandler.createValidationError(
        'content',
        'Rate limit exceeded for file uploads',
        'Too many upload attempts. Please wait a moment and try again.',
        { userId, action: 'UPLOAD' }
      );

      UploadErrorHandler.logError(rateLimitError, { fileName: file.name, entityId, entityType });
      await UploadErrorHandler.reportError(rateLimitError);

      return NextResponse.json(
        {
          error: rateLimitError.userMessage,
          errorType: rateLimitError.type,
          correlationId: rateLimitError.correlationId,
          retryable: rateLimitError.retryable,
          retryAfter: 60000
        },
        { status: 429 }
      );
    }

    // Enhanced validation with new error handling system
    const validationError = FileValidator.validateFile(file, DEFAULT_VALIDATION_CONFIG);
    if (validationError) {
      UploadErrorHandler.logError(validationError, { fileName: file.name, entityId, entityType });
      await UploadErrorHandler.reportError(validationError);

      return NextResponse.json(
        {
          error: validationError.userMessage,
          errorType: validationError.type,
          correlationId: validationError.correlationId,
          retryable: validationError.retryable
        },
        { status: 400 }
      );
    }

    // Security validation
    const securityCheck = await UploadSecurityManager.validateFileSecurity(file, userId);
    if (!securityCheck.isSecure) {
      UploadErrorHandler.logError(securityCheck.error!, {
        fileName: file.name,
        entityId,
        entityType,
        scanResults: securityCheck.scanResults
      });
      await UploadErrorHandler.reportError(securityCheck.error!);

      return NextResponse.json(
        {
          error: securityCheck.error!.userMessage,
          errorType: securityCheck.error!.type,
          correlationId: securityCheck.error!.correlationId,
          retryable: securityCheck.error!.retryable,
          retryAfter: securityCheck.error!.retryAfter,
          quarantined: securityCheck.quarantineRequired
        },
        { status: 403 }
      );
    }

    // Ensure job-applications/temp paths are properly handled
    let uploadPath = "temp";
    
    // Special handling for job application categories with the new path structure
    if (category.startsWith("job-applications/temp/")) {
      uploadPath = category; // Use the full path as provided 
          } else if (category) {
      // For other categories, make a simple prefix/category hierarchy
      uploadPath = `${category}`;
    }
    
        
    const bucketName = (formData.get("bucketName") as string);
    
    // Normalize category if provided
    const normalizedCategory = category.toLowerCase();
    
    // Correct entityType based on category if needed
    // This helps ensure consistent entity types
    if (normalizedCategory === "catering-order") {
      entityType = "catering";
          } else if (normalizedCategory === "on-demand") {
      entityType = "on_demand";
          }
    
    
    // Basic validation
    if (!file) {
            return NextResponse.json(
        { error: "Missing required field: file" },
        { status: 400 },
      );
    }

    // ===== CRITICAL: AUTHENTICATION VALIDATION =====
    // SECURITY: We must verify user authentication BEFORE creating admin client.
    // The admin client bypasses ALL RLS policies, so we need to ensure the request
    // comes from either:
    // 1. An authenticated user (for logged-in uploads), OR
    // 2. A valid session token (for job application uploads)
    //
    // Why we use admin client for storage:
    // - Storage RLS policies are too restrictive for upload operations
    // - We need to create files in user-specific paths before the user record exists
    // - Session-based uploads (job applications) don't have a user ID yet
    //
    // This is safe because:
    // - We validate session tokens above for job applications
    // - We validate user authentication below for other entity types
    // - Admin client is ONLY used for storage.upload() and storage.createSignedUrl()
    // - Database operations still use regular client with RLS
    const supabase = await createClient();

    // For non-job-application uploads, verify user is authenticated
    if (entityType !== "job_application" && !category.startsWith("job-applications")) {
      const { data: { user }, error: authError } = await supabase.auth.getUser();

      if (authError || !user) {
        logAuthError(
          authError || new Error('Unauthorized upload attempt'),
          'file-uploads-post',
          undefined,
          request
        );
        return NextResponse.json(
          buildErrorResponse(
            'Authentication required',
            'AUTH_REQUIRED',
            {
              retryable: false,
              diagnostics: {
                operation: 'user_authentication',
                entityType,
                category
              }
            }
          ),
          { status: 401 }
        );
      }
    }
    // Note: Job application uploads are already validated via session token above (line 126-197)

    // Now that authentication is verified, safely create admin client
    // This client bypasses RLS ONLY for storage operations (upload, createSignedUrl)
    let adminSupabase;
    try {
      adminSupabase = await createAdminClient();
    } catch (error) {
      console.error('Failed to create admin Supabase client:', error);
      return NextResponse.json(
        buildErrorResponse(
          'Internal server configuration error',
          'CONFIGURATION_ERROR',
          {
            retryable: false,
            details: {
              originalError: getErrorMessage(error)
            },
            diagnostics: {
              operation: 'admin_client_creation',
              critical: true
            }
          }
        ),
        { status: 500 }
      );
    }

    // Handle entity IDs in a consistent way
    // Don't add temp- prefix to IDs that already have temp_ prefix (job applications)
    let finalEntityId = '';
    if (entityId) {
      if (entityId.startsWith('temp_') || entityId.startsWith('temp-')) {
        // For temporary IDs, use as-is
        finalEntityId = entityId;
              } else {
        // For normal IDs, use directly without temp prefix
        finalEntityId = entityId;
      }
    } else {
      // Generate a new temporary ID if none provided
      finalEntityId = `temp-${Date.now()}-${uuidv4().substring(0, 8)}`;
    }
    
        
    // Upload file to Supabase Storage
    const fileExt = file.name.split(".").pop();
    const timestamp = Date.now();
    const randomId = uuidv4().substring(0, 8);
    const fileName = `${timestamp}-${randomId}.${fileExt}`;

    // Create a structured path based on entityType
    let filePath;
    let storageBucket = (bucketName || STORAGE_BUCKETS.DEFAULT) as string;
    
    // Convert entityType to a consistent format
    const normalizedEntityType = entityType.toLowerCase();
        
    // Determine which bucket and path to use based on entity type
    if (normalizedEntityType === "catering") {
      // Consistent path for catering orders
      filePath = `orders/catering/${finalEntityId}/${fileName}`;
          } 
    else if (normalizedEntityType === "on_demand") {
      // Consistent path for on-demand orders  
      filePath = `orders/on-demand/${finalEntityId}/${fileName}`;
          }
    else if (normalizedEntityType === "job_application") {
      // For job application type, prioritize validated session
      if (validatedSession) {
        // Use session ID for secure, tracked uploads
        filePath = `job-applications/temp/${validatedSession.id}/${fileName}`;
      } else if (finalEntityId.startsWith('temp_') || finalEntityId.startsWith('temp-')) {
        // Skip UUID validation for temp job application IDs (legacy)
                filePath = `job-applications/temp/${finalEntityId}/${fileName}`;
      } else {
        // Only try to validate as UUID for non-temp IDs
        try {
          const jobApp = await prisma.jobApplication.findFirst({
            where: { id: finalEntityId, deletedAt: null }
          });

          if (jobApp) {
                        filePath = `job-applications/${jobApp.id}/${fileName}`;
          } else {
            // Check if we have a specific upload path from the category
            if (uploadPath && uploadPath.startsWith("job-applications/temp/")) {
                            filePath = `${uploadPath}/${finalEntityId}/${fileName}`;
            }
            // If category suggests this is a catering order but tagged as job application
            else if (normalizedCategory === "catering-order") {
                            filePath = `orders/catering/${finalEntityId}/${fileName}`;
            } else if (normalizedCategory === "on-demand") {
                            filePath = `orders/on-demand/${finalEntityId}/${fileName}`;
            } else {
                            filePath = `job-applications/temp/${finalEntityId}/${fileName}`;
            }
          }
        } catch (error) {
          logDatabaseError(error, 'checkJobApplication', { entityId: finalEntityId });
          filePath = `job-applications/temp/${finalEntityId}/${fileName}`;
        }
      }
    }
    else if (normalizedEntityType === "user") {
      // Consistent path for user files
      filePath = `users/${finalEntityId}/${fileName}`;
          }
    // Default handling for other types
    else {
      filePath = `${normalizedEntityType || 'general'}/${finalEntityId}/${fileName}`;
    }

    // If bucketName was explicitly provided in the request, use that
    if (bucketName) {
      storageBucket = bucketName;
    }


    // Simplified bucket verification - removed diagnostic call to reduce log noise
    let bucketVerified = false;

    // Try to verify the bucket exists and is accessible using admin client
    try {
      const { data, error: listError } = await adminSupabase.storage
        .from(storageBucket)
        .list();

      if (!listError && data !== null) {
        bucketVerified = true;
      } else {
        // If verification fails, try fallback to DEFAULT bucket
        if (storageBucket !== STORAGE_BUCKETS.DEFAULT) {
          storageBucket = STORAGE_BUCKETS.DEFAULT;
          const { error: defaultError } = await adminSupabase.storage.from(storageBucket).list();
          if (!defaultError) {
            bucketVerified = true;
          }
        }
      }
    } catch (bucketError) {
      // Silently try default bucket as fallback
      if (storageBucket !== STORAGE_BUCKETS.DEFAULT) {
        storageBucket = STORAGE_BUCKETS.DEFAULT;
        try {
          const { error: fallbackError } = await adminSupabase.storage.from(storageBucket).list();
          if (!fallbackError) {
            bucketVerified = true;
          }
        } catch {
          // Ignore fallback errors - upload will handle it
        }
      }
    }

    // Upload the file with retry logic and enhanced error handling
    let storageData: any, storageError: { message?: string } | null = null;

    // Multiple upload strategies in case Supabase storage fails
    // Using admin client to bypass RLS (user is already authenticated)
    const uploadStrategies = [
      // Strategy 1: Try Supabase storage with current bucket
      async () => {
                const result = await adminSupabase.storage
          .from(storageBucket)
          .upload(filePath, file, {
            upsert: true,
            contentType: file.type,
          });

        if (result.error) {
          throw result.error;
        }

        return result;
      },

      // Strategy 2: Try with default bucket if current bucket fails
      async () => {
        if (storageBucket !== STORAGE_BUCKETS.DEFAULT) {
                    const result = await adminSupabase.storage
            .from(STORAGE_BUCKETS.DEFAULT)
            .upload(filePath, file, {
              upsert: true,
              contentType: file.type,
            });

          if (result.error) {
            throw result.error;
          }

          return result;
        }
        throw new Error('Default bucket already tried');
      }
    ];

    let lastError;

    for (const strategy of uploadStrategies) {
      try {
        const result = await RetryHandler.withRetry(
          strategy,
          {
            ...DEFAULT_RETRY_CONFIG,
            maxAttempts: 2,
            baseDelay: 1000
          },
          (error, attempt) => {
                      }
        );

        storageData = result.data;
        storageError = result.error;
        break; // Success, exit the strategy loop

      } catch (error) {
        lastError = error;
        const errorMessage = getErrorMessage(error);
        logApiError(error, '/api/file-uploads', 'POST', { operation: 'uploadStrategy', strategy: strategy.name }, request);

        // If this is a bucket not found error, try the next strategy
        if (errorMessage.includes('Bucket not found') && strategy !== uploadStrategies[uploadStrategies.length - 1]) {
                    continue;
        }

        // For other errors, we might want to stop trying
        storageError = { message: errorMessage };
        break;
      }
    }

    // If all strategies failed, use the last error
    if (!storageData && lastError) {
      storageError = { message: getErrorMessage(lastError) };
    }

    if (storageError) {
      // ENHANCED LOGGING: Log detailed storage error in development only
      if (process.env.NODE_ENV === 'development') {
        console.error('=== STORAGE UPLOAD ERROR ===');
        console.error('Storage Error Message:', storageError.message);
        console.error('Last Error:', lastError);
        console.error('File Details:', {
          name: file.name,
          type: file.type,
          size: file.size,
          path: filePath,
          bucket: storageBucket
        });
        console.error('Storage Error Object:', JSON.stringify(storageError, null, 2));
        console.error('===========================');
      } else {
        // Production: Log only error type, excluding file names, paths, sizes, and stack traces
        console.error('Storage upload error:', {
          errorType: 'STORAGE_ERROR',
          hasError: !!storageError
        });
      }

      logApiError(storageError, '/api/file-uploads', 'POST', {
        operation: 'storageUpload',
        allStrategiesFailed: true,
        errorMessage: storageError.message,
        lastError: lastError ? getErrorMessage(lastError) : undefined
      }, request);

      // Use enhanced error categorization
      const uploadError = UploadErrorHandler.categorizeError(storageError, file);

      // Log and report the error
      UploadErrorHandler.logError(uploadError, {
        fileName: file.name,
        filePath,
        bucket: storageBucket,
        entityId,
        entityType,
        originalStorageError: storageError.message
      });
      await UploadErrorHandler.reportError(uploadError);

      // Build response with conditional details using typed interface
      return NextResponse.json(
        buildErrorResponse(
          uploadError.userMessage,
          uploadError.type,
          {
            correlationId: uploadError.correlationId || uuidv4(),
            retryable: uploadError.retryable,
            retryAfter: uploadError.retryAfter,
            details: {
              bucket: storageBucket,
              filePath,
              fileName: file.name,
              fileSize: file.size
            },
            diagnostics: {
              operation: 'storage_upload',
              originalError: storageError.message,
              bucket: storageBucket,
              filePath,
              fileType: file.type
            }
          }
        ),
        { status: uploadError.type === UploadErrorType.PERMISSION_ERROR ? 403 : 500 },
      );
    }

    // Generate signed URL for private bucket using admin client
    // Generate signed URL - fail upload if this fails (security requirement)
    const {
      data: signedData,
      error: signedError
    } = await adminSupabase.storage
      .from(storageBucket)
      .createSignedUrl(filePath, DEFAULT_SIGNED_URL_EXPIRATION);

    if (signedError || !signedData) {
      // ENHANCED LOGGING: Log detailed signed URL error in development only
      if (process.env.NODE_ENV === 'development') {
        console.error('=== SIGNED URL GENERATION ERROR ===');
        console.error('Error:', signedError);
        console.error('File Path:', filePath);
        console.error('Bucket:', storageBucket);
        console.error('File Name:', file.name);
        console.error('===================================');
      } else {
        // Production: Log only error type, excluding file paths, bucket names, and error details
        console.error('Signed URL generation error:', {
          errorType: 'SIGNED_URL_ERROR',
          hasError: !!signedError
        });
      }

      // Clean up uploaded file since we can't generate a secure signed URL
      await adminSupabase.storage.from(storageBucket).remove([filePath]);

      logApiError(
        signedError || new Error('No signed URL data returned'),
        '/api/file-uploads',
        'POST',
        {
          operation: 'createSignedUrl',
          filePath,
          bucket: storageBucket,
          action: 'upload_failed_and_cleaned_up',
          errorDetails: signedError?.message
        },
        request
      );

      const correlationId = uuidv4();

      // Build response with conditional diagnostics using typed interface
      return NextResponse.json(
        buildErrorResponse(
          'Failed to generate secure file URL. Please try again or contact support if the problem persists.',
          'SIGNED_URL_GENERATION_FAILED',
          {
            correlationId,
            diagnostics: {
              operation: 'signed_url_generation',
              bucket: storageBucket,
              filePath,
              originalError: signedError?.message || 'No signed URL data returned'
            }
          }
        ),
        { status: 500 }
      );
    }

    const finalUrl = signedData.signedUrl;

    // Prepare database record data based on entityType
    const dbData: any = {
      fileName: file.name,
      fileType: file.type,
      fileSize: file.size,
      fileUrl: finalUrl,
      filePath: filePath, // Store the file path for generating new signed URLs
      uploadedAt: new Date(),
      updatedAt: new Date(),
      category: normalizedCategory,
      // Set isTemporary flag based on entityId format
      isTemporary: finalEntityId ? (finalEntityId.startsWith('temp_') || finalEntityId.startsWith('temp-')) : true,
      // Set all IDs to null by default
      cateringRequestId: null,
      onDemandId: null,
      jobApplicationId: null,
      userId: null
    };

    // CRITICAL: Validate that file_path is always set for new uploads (security requirement)
    if (!dbData.filePath || dbData.filePath.trim() === '') {
      // This should never happen, but fail loudly if it does
      await adminSupabase.storage.from(storageBucket).remove([filePath]);

      logApiError(
        new Error('File path is missing or empty'),
        '/api/file-uploads',
        'POST',
        {
          operation: 'validate_file_path',
          fileName: file.name,
          critical: true
        },
        request
      );

      return NextResponse.json(
        {
          error: 'Internal error: file path validation failed. Please contact support.',
          code: 'FILE_PATH_VALIDATION_FAILED'
        },
        { status: 500 }
      );
    }

    // CRITICAL FIX: Set the proper foreign key based on either category or entityType
    // This ensures files are associated with the correct records
        
    try {
      // First, prioritize category for determining the correct foreign key
      if (normalizedCategory === "catering-order" || normalizedCategory === "catering" || entityType === "catering") {
                
        // Only set cateringRequestId if it's NOT a temporary ID
        if (finalEntityId && !finalEntityId.startsWith('temp-') && !finalEntityId.startsWith('temp_')) {
                    dbData.cateringRequestId = finalEntityId;
          
          // Double-check the catering request exists
          try {
            const cateringRequest = await prisma.cateringRequest.findFirst({
              where: { id: finalEntityId, deletedAt: null }
            });

            if (cateringRequest) {
                            // Make sure category is set consistently to improve retrieval
              dbData.category = "catering-order";
              dbData.isTemporary = false;
            } else {
              console.warn(`Catering request with ID ${finalEntityId} not found in database`);
              dbData.isTemporary = true;
              // Clear the ID to avoid database errors
              dbData.cateringRequestId = null;
            }
          } catch (err) {
            logDatabaseError(err, 'verifyCateringRequest', { entityId: finalEntityId });
            dbData.isTemporary = true;
            // Clear the ID to avoid database errors
            dbData.cateringRequestId = null;
          }
        } else if (finalEntityId) {
                    // For temporary IDs, mark the file as temporary and do NOT set the cateringRequestId
          dbData.isTemporary = true;
          dbData.cateringRequestId = null;
          dbData.category = "catering-order";
        }
      } else if (normalizedCategory === "on-demand" || entityType === "on_demand") {
        // Similar logic for on-demand requests
        if (finalEntityId && !finalEntityId.startsWith('temp-') && !finalEntityId.startsWith('temp_')) {
                    dbData.onDemandId = finalEntityId;
          dbData.isTemporary = false;
        } else if (finalEntityId) {
                    dbData.isTemporary = true;
          dbData.onDemandId = null;
          // Store in category for retrieval
          dbData.category = `on-demand`;
        }
      } else if (entityType === "job_application") {
        // Only set jobApplicationId if it's really a job application (verified earlier)
        // Skip UUID validation completely for temp_ format IDs
        if (finalEntityId && !finalEntityId.startsWith('temp-') && !finalEntityId.startsWith('temp_')) {
          try {
            const jobApp = await prisma.jobApplication.findFirst({
              where: { id: finalEntityId, deletedAt: null }
            });

            if (jobApp) {
                            dbData.jobApplicationId = finalEntityId;
              dbData.isTemporary = false;
            } else {
                            dbData.jobApplicationId = null;
              dbData.isTemporary = true;
              // Keep the original category rather than modifying it
            }
          } catch (error) {
                        dbData.jobApplicationId = null;
            dbData.isTemporary = true;
          }
        } else if (finalEntityId) {
          // For temp IDs, don't try to look up in database at all
                    dbData.jobApplicationId = null;
          dbData.isTemporary = true;
          // Keep the original category rather than modifying it
        }
      } else if (entityType === "user") {
        // For user files, we need to set the userId field
        if (finalEntityId && !finalEntityId.startsWith('temp-') && !finalEntityId.startsWith('temp_')) {
                    dbData.userId = finalEntityId;
          
          // Check if user exists
          try {
            const userProfile = await prisma.profile.findFirst({
              where: { id: finalEntityId, deletedAt: null }
            });

            if (userProfile) {
                            dbData.isTemporary = false;
            } else {
              console.warn(`User with ID ${finalEntityId} not found in database`);
              dbData.isTemporary = true;
              // Clear the ID to avoid database errors
              dbData.userId = null;
            }
          } catch (err) {
            logDatabaseError(err, 'verifyUser', { userId: finalEntityId });
            dbData.isTemporary = true;
            dbData.userId = null;
          }
        } else if (finalEntityId) {
          dbData.userId = null;
          dbData.isTemporary = true;
          // Store in category for retrieval
          dbData.category = `user`;
        }
      } else {
                // For safety, ensure all fields are null if undefined or temp
        if (finalEntityId && (finalEntityId.startsWith('temp-') || finalEntityId.startsWith('temp_'))) {
          dbData.isTemporary = true;
          dbData.cateringRequestId = null;
          dbData.onDemandId = null;
          dbData.jobApplicationId = null;
          dbData.userId = null;
        }
      }
    } catch (error) {
      logApiError(error, '/api/file-uploads', 'POST', { operation: 'processEntityID', entityId: finalEntityId }, request);
      // Safety: reset all foreign keys to null if there was an error
      dbData.cateringRequestId = null;
      dbData.onDemandId = null;
      dbData.jobApplicationId = null;
      dbData.userId = null;
    }

    // Create the database record with retry logic
    
    let fileUpload;
    try {
      const dbOperation = async () => {
        return await prisma.fileUpload.create({
          data: dbData,
        });
      };

      fileUpload = await RetryHandler.withRetry(
        dbOperation,
        {
          ...DEFAULT_RETRY_CONFIG,
          maxAttempts: 2, // Fewer retries for DB operations
          baseDelay: 1000
        },
        (error, attempt) => {
                  }
      );
    } catch (error) {
      logDatabaseError(error, 'createFileUploadRecord', { fileName: file.name, entityId: finalEntityId });

      // Use enhanced error categorization for database errors
      const dbError = UploadErrorHandler.categorizeError(error, file);

      // Log and report the error
      UploadErrorHandler.logError(dbError, {
        fileName: file.name,
        filePath,
        entityId,
        entityType,
        dbData
      });
      await UploadErrorHandler.reportError(dbError);

      return NextResponse.json(
        {
          error: dbError.userMessage,
          errorType: dbError.type,
          correlationId: dbError.correlationId,
          retryable: dbError.retryable,
          retryAfter: dbError.retryAfter
        },
        { status: 500 }
      );
    }

    // Update session after successful upload (atomic operation to prevent race conditions)
    if (validatedSession) {
      try {
        // Use RPC function for atomic increment to prevent race conditions
        // CRITICAL: This RPC function MUST exist in the database before deployment
        // Migration required: see docs/security/deployment-guide.md
        // SECURITY: Pass session token to validate ownership and prevent session hijacking
        // Casting supabase to any to bypass strict RPC name checking until types are regenerated
        const { error: sessionUpdateError } = await (supabase as any).rpc('increment_session_upload', {
          p_session_id: validatedSession.id,
          p_file_path: filePath,
          p_session_token: validatedSession.session_token
        });

        if (sessionUpdateError) {
          logDatabaseError(sessionUpdateError, 'incrementSessionUpload', { sessionId: validatedSession.id, filePath });

          // Check if this is a missing function error
          if (sessionUpdateError.message?.includes('function')) {
            logDatabaseError(
              new Error('Database migration required: increment_session_upload RPC function missing'),
              'incrementSessionUpload',
              { requiresMigration: true, sessionId: validatedSession.id }
            );

            // Return error to prevent data inconsistency
            // Note: The file upload succeeded, but session tracking failed
            return NextResponse.json(
              {
                error: 'System configuration error',
                errorType: 'CONFIGURATION_ERROR',
                message: 'Upload succeeded but session tracking failed. Please contact support.',
                details: {
                  uploadedFile: fileUpload.id,
                  requiresMigration: true
                }
              },
              { status: 500 }
            );
          }

          // For other errors, log but don't fail the upload
          logDatabaseError(sessionUpdateError, 'incrementSessionUpload', { uploadSucceeded: true, sessionId: validatedSession.id });
        }
      } catch (sessionError) {
        logDatabaseError(sessionError, 'updateSession', { uploadSucceeded: true, sessionId: validatedSession.id });
        // Don't fail the upload, just log the error
      }
    }


    return NextResponse.json({
      success: true,
      file: {
        id: fileUpload.id,
        name: file.name,
        url: finalUrl,
        type: file.type,
        size: file.size,
        entityId: finalEntityId,
        entityType: entityType,
        category: normalizedCategory,
        path: filePath,
        isTemporary: dbData.isTemporary,
        bucketName: storageBucket,
      },
    });
  } catch (error: any) {
    // Use enhanced error categorization for general errors
    const uploadError = UploadErrorHandler.categorizeError(error, file);

    // ENHANCED LOGGING: Log detailed error information in development only
    if (process.env.NODE_ENV === 'development') {
      console.error('=== FILE UPLOAD ERROR DETAILS ===');
      console.error('Error Type:', error?.constructor?.name || typeof error);
      console.error('Error Message:', error?.message || String(error));
      console.error('Error Stack:', error?.stack);
      console.error('File Details:', {
        name: file?.name,
        type: file?.type,
        size: file?.size,
        entityId,
        entityType,
        category
      });
      console.error('Error Object:', JSON.stringify(error, Object.getOwnPropertyNames(error), 2));
      console.error('================================');
    } else {
      // Production: Log only error type and correlation ID, excluding file details, paths, and stack traces
      console.error('File upload error:', {
        errorType: error?.constructor?.name,
        correlationId: uploadError.correlationId
      });
    }

    logApiError(error, '/api/file-uploads', 'POST', {
      operation: 'fileUpload',
      fileName: file?.name,
      errorType: error?.constructor?.name,
      errorCode: error?.code,
      errorDetails: error?.message
    }, request);

    // Log and report the error
    UploadErrorHandler.logError(uploadError, {
      fileName: file?.name,
      entityId,
      entityType,
      category,
      originalError: error?.message,
      originalStack: error?.stack
    });
    await UploadErrorHandler.reportError(uploadError);

    // Build response with conditional diagnostics using typed interface
    return NextResponse.json(
      buildErrorResponse(
        uploadError.userMessage,
        uploadError.type,
        {
          correlationId: uploadError.correlationId || uuidv4(),
          retryable: uploadError.retryable,
          retryAfter: uploadError.retryAfter,
          diagnostics: {
            originalError: error?.message,
            errorCode: error?.code,
            fileName: file?.name,
            fileType: file?.type,
            fileSize: file?.size
          }
        }
      ),
      { status: 500 }
    );
  }
}

// Duplicates the ownership rule in file-uploads/get/route.ts; unified in a follow-up PR.
const STAFF_ROLES = ["ADMIN", "SUPER_ADMIN", "HELPDESK"];

const FILE_NOT_FOUND = { error: "File not found" };

// Must match the folders the POST above writes order uploads to; unified in a
// follow-up PR. Order forms upload temporary attachments to these folders:
const TEMPORARY_ORDER_FOLDERS = ["catering_order", "catering_request", "orders/on-demand"];
// Every folder the POST writes order attachments to. Files linked to an order
// outside these folders (delivery photos, proofs of delivery, signatures) are
// staff-only.
const ORDER_ATTACHMENT_FOLDERS = ["catering_order/", "catering_request/", "orders/catering/", "orders/on-demand/"];

// Same temporary entity id pattern as the upload linking in PR #775.
const TEMP_ENTITY_ID = "temp-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const TEMPORARY_ORDER_PATH = new RegExp(
  `^(?:${TEMPORARY_ORDER_FOLDERS.join("|")})/${TEMP_ENTITY_ID}/[^/]+$`,
  "i",
);

/**
 * A file linked to an order that is not one of its attachments, or that has
 * no path. Only staff may delete it, whoever owns the order or uploaded it.
 */
function isStaffOnlyOrderFile(file: FileUpload): boolean {
  if (!file.cateringRequestId && !file.onDemandId) {
    return false;
  }
  const filePath = file.filePath;
  return !filePath || !ORDER_ATTACHMENT_FOLDERS.some((folder) => filePath.startsWith(folder));
}

async function callerOwnsFile(file: FileUpload, userId: string): Promise<boolean> {
  if (file.userId) {
    return file.userId === userId;
  }
  if (file.cateringRequestId) {
    const order = await prisma.cateringRequest.findFirst({
      where: { id: file.cateringRequestId, userId, deletedAt: null },
      select: { id: true },
    });
    return order !== null;
  }
  if (file.onDemandId) {
    const order = await prisma.onDemand.findFirst({
      where: { id: file.onDemandId, userId, deletedAt: null },
      select: { id: true },
    });
    return order !== null;
  }
  return false;
}

/**
 * Order attachments uploaded before the order exists are stored with no
 * owner. Any signed-in user may remove one until it is linked to an entity.
 */
function isUnclaimedTemporaryOrderFile(file: FileUpload): boolean {
  return (
    file.isTemporary &&
    file.userId === null &&
    file.cateringRequestId === null &&
    file.onDemandId === null &&
    file.jobApplicationId === null &&
    typeof file.filePath === "string" &&
    TEMPORARY_ORDER_PATH.test(file.filePath)
  );
}

export async function DELETE(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    let fileIdParam = searchParams.get('fileId');

    // Fallback: some clients send JSON body instead of query params
    if (!fileIdParam) {
      try {
        const contentType = request.headers.get('content-type') || '';
        // Be tolerant of different body encodings and environments
        const bodyText = await request.text();
        if (bodyText) {
          try {
            const parsed: unknown = contentType.includes('application/json')
              ? JSON.parse(bodyText)
              : Object.fromEntries(new URLSearchParams(bodyText));

            // Type-safe property access for parsed body
            if (parsed && typeof parsed === 'object') {
              const parsedObj = parsed as Record<string, unknown>;
              if (typeof parsedObj.fileId === 'string') fileIdParam = parsedObj.fileId;
            }
          } catch {
            // ignore parse errors; handled by validation below
          }
        }
      } catch (e) {
        // ignore parse errors; handled by validation below
      }
    }

    if (!fileIdParam) {
      return NextResponse.json(
        { error: "fileId is required" },
        { status: 400 },
      );
    }

    // Identify the caller before reading any file record.
    const auth = await withAuth(request, { requireAuth: false });
    if (!auth.success) {
      return auth.response ?? NextResponse.json({ error: "Authentication error" }, { status: 500 });
    }
    const caller = auth.context.user;
    const uploadToken = request.headers.get('x-upload-token');

    if (!caller && !uploadToken) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    let fileRecord: FileUpload | null = null;

    if (caller) {
      const candidate = await prisma.fileUpload.findUnique({
        where: { id: fileIdParam },
      });
      const callerIsStaff = STAFF_ROLES.includes(caller.type?.toUpperCase());
      if (
        candidate &&
        (callerIsStaff ||
          (!isStaffOnlyOrderFile(candidate) &&
            ((await callerOwnsFile(candidate, caller.id)) ||
              isUnclaimedTemporaryOrderFile(candidate))))
      ) {
        fileRecord = candidate;
      }
    }

    // Applicant uploads: same session check the application submit uses.
    if (!fileRecord && uploadToken) {
      const owned = await resolveOwnedApplicationUploads({
        uploadToken,
        fileIds: [fileIdParam],
        supabaseAdmin: await createAdminClient(),
        prisma,
      });
      if (owned.ok) {
        fileRecord = owned.files[0] ?? null;
      } else if (!caller && owned.status !== 400) {
        // Session errors are reported only to anonymous applicants; a
        // signed-in caller gets the same 404 as any not-permitted file.
        return NextResponse.json({ error: owned.error }, { status: owned.status });
      }
    }

    // Missing and not-permitted files get the same response.
    if (!fileRecord) {
      return NextResponse.json(FILE_NOT_FOUND, { status: 404 });
    }

    // Determine the bucket and path from the fileUrl
    let bucketName = STORAGE_BUCKETS.DEFAULT;
    let filePath = '';

    try {
      // Extract path from the fileUrl
      // Example URL: https://example.supabase.co/storage/v1/object/public/bucket-name/path/to/file.ext
      const url = new URL(fileRecord.fileUrl);
      const pathParts = url.pathname.split('/');
      
      // Find the index of "public" which comes before the bucket name
      const publicIndex = pathParts.findIndex(part => part === 'public');
      
      if (publicIndex !== -1 && publicIndex + 1 < pathParts.length) {
        bucketName = pathParts[publicIndex + 1] as typeof STORAGE_BUCKETS.DEFAULT;
        // The path is everything after the bucket name
        filePath = pathParts.slice(publicIndex + 2).join('/');
        
              } else {
                // Use default path construction as fallback
        filePath = fileRecord.fileUrl.split('/').pop() || '';
      }
    } catch (error) {
      logApiError(error, '/api/file-uploads', 'DELETE', { operation: 'parseFileURL', fileUrl: fileRecord.fileUrl }, request);
      // Use default path construction as fallback
      filePath = fileRecord.fileUrl.split('/').pop() || '';
    }

    // Get Supabase admin client for storage deletion
    const adminSupabase = await createAdminClient();

    // Delete from Supabase storage
    if (filePath) {

      const { error: storageError } = await adminSupabase.storage
        .from(bucketName)
        .remove([filePath]);

      if (storageError) {
        logApiError(storageError, '/api/file-uploads', 'DELETE', { operation: 'deleteFromStorage', filePath }, request);
        // Continue anyway to delete the database record
      } else {
              }
    } else {
          }

    // Delete from database
    await prisma.fileUpload.delete({
      where: { id: fileRecord.id },
    });

    
    return NextResponse.json({ success: true });
  } catch (error: any) {
    logApiError(error, '/api/file-uploads', 'DELETE', { operation: 'deleteFile' }, request);
    return NextResponse.json(
      { error: "Failed to delete file", details: error.message || String(error) },
      { status: 500 },
    );
  }
}
