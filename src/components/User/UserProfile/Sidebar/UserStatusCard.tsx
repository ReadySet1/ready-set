// src/components/Dashboard/UserView/Sidebar/UserStatusCard.tsx

import { Controller } from "react-hook-form";
import { UserIcon, CheckCircle2, Clock, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { UserFormValues } from "../types";
import { Control } from "react-hook-form";
import { useUser } from "@/contexts/UserContext";
import { roleLabel, roleOptionsFor } from "@/components/User/role-options";

interface UserStatusCardProps {
  watchedValues: UserFormValues;
  control: Control<UserFormValues>;
  isUpdatingStatus: boolean;
  loading: boolean;
  handleStatusChange: (status: NonNullable<UserFormValues["status"]>) => Promise<void>;
  handleRoleChange: (role: string) => Promise<boolean>;
}

export default function UserStatusCard({
  watchedValues,
  control,
  isUpdatingStatus,
  loading,
  handleStatusChange,
  handleRoleChange
}: UserStatusCardProps) {
  const { userRole, user } = useUser();
  // Only the roles the signed-in user may assign; empty means read-only.
  const roleOptions = roleOptionsFor({
    actorId: user?.id,
    actorRole: userRole,
    targetId: watchedValues.id,
    currentRole: watchedValues.type,
  });
  
  return (
    <Card className="overflow-hidden">
      <CardHeader className="bg-gradient-to-r from-slate-50 to-slate-100 pb-8">
        <CardTitle className="flex items-center">
          <UserIcon className="mr-2 h-5 w-5 text-primary" />
          User Status and Role
        </CardTitle>
        <CardDescription>
          Manage user account status and permissions
        </CardDescription>
      </CardHeader>
      <CardContent className="-mt-6 space-y-6 p-6">
        <div className="rounded-lg bg-white p-4 shadow-sm">
          <div className="mb-3 space-y-2">
            <Label>Status</Label>
            <div className="flex flex-wrap gap-2">
              {(["active", "pending", "deleted"] as const).map(
                (status) => (
                  <Button
                    key={status}
                    variant={
                      watchedValues.status === status
                        ? "default"
                        : "outline"
                    }
                    size="sm"
                    onClick={() => handleStatusChange(status)}
                    disabled={isUpdatingStatus || loading}
                    className={`capitalize ${
                      watchedValues.status === status
                        ? "text-primary-foreground bg-primary hover:bg-primary/90"
                        : ""
                    }`}
                  >
                    {status === "active" && (
                      <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                    )}
                    {status === "pending" && (
                      <Clock className="mr-1.5 h-3.5 w-3.5" />
                    )}
                    {status === "deleted" && (
                      <AlertCircle className="mr-1.5 h-3.5 w-3.5" />
                    )}
                    {status}
                  </Button>
                ),
              )}
            </div>
          </div>

          <Separator className="my-4" />

          <div className="space-y-2">
            <Label>Role</Label>
            {roleOptions.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {roleLabel(watchedValues.type) || "Unknown"}
              </p>
            ) : (
            <Controller
              name="type"
              control={control}
              render={({ field }) => (
                <Select
                  value={field.value ?? undefined}
                  onValueChange={async (value) => {
                    const previous = field.value;
                    field.onChange(value);
                    // A refused change must not stay in the form, or the next Save would send it.
                    if (!(await handleRoleChange(value))) {
                      field.onChange(previous);
                    }
                  }}
                  disabled={loading || isUpdatingStatus}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select a role" />
                  </SelectTrigger>
                  <SelectContent>
                    {roleOptions.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}