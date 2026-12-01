import { resourceIdSchema, paginationSchema } from "@bridge/types";
import { Controller, Get, Post, Patch, Delete, Body, Param, Query, UseGuards } from "@nestjs/common";
import { MessageService } from "./message.service";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard";
import { CurrentUser } from "../../auth/decorators/current-user.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import { sendMessageSchema, editMessageSchema } from "@bridge/types";
import type { SendMessageDto, EditMessageDto } from "@bridge/types";

@Controller("channels/:channelId/messages")
@UseGuards(JwtAuthGuard)
export class MessageController {
  constructor(private readonly messageService: MessageService) {}

  @Post()
  async send(
    @Param("channelId") channelId: string,
    @Body(new ZodValidationPipe(sendMessageSchema)) dto: SendMessageDto,
    @CurrentUser("id") userId: string,
  ) {
    return this.messageService.send(channelId, userId, dto.content, dto.replyToId);
  }

  @Get()
  async list(
    @Param("channelId") channelId: string,
    @CurrentUser("id") userId: string,
    @Query("cursor", new ZodValidationPipe(resourceIdSchema.optional())) cursor?: string,
    @Query("take", new ZodValidationPipe(paginationSchema.shape.take.default(50))) take?: number,
  ) {
    return this.messageService.list(channelId, userId, cursor, take);
  }

  @Patch(":messageId")
  async edit(
    @Param("messageId") messageId: string,
    @Body(new ZodValidationPipe(editMessageSchema)) dto: EditMessageDto,
    @CurrentUser("id") userId: string,
  ) {
    return this.messageService.edit(messageId, userId, dto.content);
  }

  @Delete(":messageId")
  async remove(@Param("messageId") messageId: string, @CurrentUser("id") userId: string) {
    await this.messageService.delete(messageId, userId);
    return { message: "Message deleted" };
  }
}
