import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe";
import { resourceIdSchema, paginationSchema } from "@bridge/types";
import { Controller, Get, Param, Query, UseGuards } from "@nestjs/common";
import { AuditLogService } from "./audit.service";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { CurrentUser } from "../auth/decorators/current-user.decorator";

@Controller("servers/:serverId/audit-logs")
@UseGuards(JwtAuthGuard)
export class AuditLogController {
  constructor(private readonly auditLogService: AuditLogService) {}

  @Get()
  async list(
    @Param("serverId") serverId: string,
    @CurrentUser("id") userId: string,
    @Query("cursor", new ZodValidationPipe(resourceIdSchema.optional())) cursor?: string,
    @Query("take", new ZodValidationPipe(paginationSchema.shape.take.default(50))) take?: number,
  ) {
    return this.auditLogService.list(serverId, userId, cursor, take);
  }
}
