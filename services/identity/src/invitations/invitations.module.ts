import { Module } from "@nestjs/common";
import { AccessModule } from "../access/access.module.ts";
import { AuthModule } from "../auth/auth.module.ts";
import { InvitationsController } from "./invitations.controller.ts";
import { InvitationsService } from "./invitations.service.ts";

@Module({
  imports: [AccessModule, AuthModule],
  controllers: [InvitationsController],
  providers: [InvitationsService],
})
export class InvitationsModule {}
